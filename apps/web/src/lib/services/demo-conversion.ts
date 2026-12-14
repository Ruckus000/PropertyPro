/**
 * Demo-to-customer conversion service.
 *
 * Handles the webhook-side logic when a prospect completes Stripe checkout
 * to convert their demo community into a paid subscription. Two independently
 * idempotent operations:
 *
 * 1. Community conversion: flip is_demo, set subscription fields
 * 2. Founding user creation: create Supabase auth user + user_roles row
 *
 * Called from the Stripe webhook handler when `metadata.demoId` is present
 * on a checkout.session.completed event.
 */
import { createElement } from 'react';
import type Stripe from 'stripe';
import { and, eq, gt, inArray, isNull, lt } from '@propertypro/db/filters';
import {
  communities,
  demoInstances,
  users,
  userRoles,
} from '@propertypro/db';
// AUTHZ: Demo→paid conversion: atomic write across communities, users, user_roles, demo_instances. Operates on the root tenant table (communities) which has no community_id to scope by; runs from the Stripe webhook handler with no logged-in user context.
import { createUnscopedClient } from '@propertypro/db/unsafe';
// AUTHZ: GoTrue admin create/ban/link for demo→paid conversion, run by provisioning after payment
import { createAdminClient } from '@propertypro/db/supabase/admin';
import { allDemoTestPersonaEmails, reactivationClears, type CommunityType } from '@propertypro/shared';
import { WelcomeEmail, sendEmail } from '@propertypro/email';
import { getBaseUrl } from '@/lib/utils/url';
import { emitConversionEvent } from './conversion-events';
import { retrieveCheckoutSession } from '@/lib/services/stripe-service';

// ---------------------------------------------------------------------------
// Main entry point — called from webhook handler
// ---------------------------------------------------------------------------

export async function handleDemoConversion(
  session: Stripe.Checkout.Session,
  stripeEventId: string,
  eventCreatedEpoch: number,
): Promise<void> {
  const { demoId, communityId, planId, customerEmail, customerName } =
    extractMetadata(session);

  // Fresh from Stripe, with the subscription expanded, as the self-serve path
  // does: a checkout that completes with a bank payment still clearing leaves
  // the subscription `incomplete`, and the community must record that, not
  // `active`. Later `customer.subscription.*` events keep it current.
  const freshSession = await retrieveCheckoutSession(session.id);
  const subscription =
    freshSession.subscription && typeof freshSession.subscription !== 'string'
      ? (freshSession.subscription as Stripe.Subscription)
      : null;

  // Step 1: Convert community (idempotent — only updates rows where is_demo=true)
  const converted = await convertCommunity({
    communityId: Number(communityId),
    planId,
    subscriptionStatus: subscription?.status ?? null,
    stripeCustomerId:
      typeof freshSession.customer === 'string'
        ? freshSession.customer
        : freshSession.customer?.id ?? null,
    stripeSubscriptionId:
      typeof freshSession.subscription === 'string'
        ? freshSession.subscription
        : subscription?.id ?? null,
  });

  // Step 2: Emit checkout_completed event (awaited best-effort)
  await emitConversionEvent({
    demoId: Number(demoId),
    communityId: Number(communityId),
    eventType: 'checkout_completed',
    source: 'stripe_webhook',
    dedupeKey: `stripe:${stripeEventId}`,
    occurredAt: new Date(eventCreatedEpoch * 1000),
    stripeEventId,
    metadata: { planId },
  });

  // Step 3: If this was the first conversion, ban demo auth users
  if (converted) {
    await banDemoUsers(Number(demoId));
  }

  // Step 4: Create founding user (independently idempotent)
  await ensureFoundingUser(Number(demoId), Number(communityId), customerEmail, customerName);

  console.info(
    `[demo-conversion] completed for demo=${demoId} community=${communityId} converted=${converted}`,
  );
}

// ---------------------------------------------------------------------------
// Metadata extraction
// ---------------------------------------------------------------------------

interface DemoConversionMetadata {
  demoId: string;
  communityId: string;
  planId: string;
  customerEmail: string;
  customerName: string;
}

function extractMetadata(session: Stripe.Checkout.Session): DemoConversionMetadata {
  const meta = session.metadata ?? {};
  const demoId = meta.demoId;
  const communityId = meta.communityId;
  const planId = meta.planId;
  const customerEmail = meta.customerEmail ?? session.customer_email ?? '';
  const customerName = meta.customerName ?? '';

  if (!demoId || !communityId || !planId || !customerEmail) {
    throw new Error(
      `[demo-conversion] missing required metadata: demoId=${demoId} communityId=${communityId} planId=${planId} email=${customerEmail}`,
    );
  }

  return { demoId, communityId, planId, customerEmail, customerName };
}

// ---------------------------------------------------------------------------
// Community conversion (idempotent)
// ---------------------------------------------------------------------------

interface ConvertCommunityParams {
  communityId: number;
  planId: string;
  /** The subscription's status from Stripe; null when the session carried none. */
  subscriptionStatus: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
}

/**
 * Converts a demo community to a paid subscription.
 * Returns true if the row was updated (first conversion), false if already converted.
 */
async function convertCommunity(params: ConvertCommunityParams): Promise<boolean> {
  const { communityId, planId, subscriptionStatus, stripeCustomerId, stripeSubscriptionId } = params;
  const db = createUnscopedClient();

  const rows = await db
    .update(communities)
    .set({
      isDemo: false,
      subscriptionPlan: planId,
      subscriptionStatus,
      stripeCustomerId,
      stripeSubscriptionId,
      demoExpiresAt: null,
      trialEndsAt: null,
      updatedAt: new Date(),
      // A converted demo is a live subscription — drop any cancellation state
      // once Stripe says it is active (or trialing).
      ...reactivationClears(subscriptionStatus),
    })
    .where(
      and(
        eq(communities.id, communityId),
        eq(communities.isDemo, true),
      ),
    )
    .returning({ id: communities.id });

  // ponytail: a starter request sent as a draft while this was a demo stays open
  // and signable after conversion; its PDF still says DRAFT in the footer.
  // Trigger: a demo converts with a draft starter request still pending.
  return rows.length > 0;
}

// ---------------------------------------------------------------------------
// Ban demo auth users
// ---------------------------------------------------------------------------

/**
 * Bans both demo auth users (resident + board) so they can no longer log in.
 * Uses a far-future ban duration (100 years) to effectively disable the accounts.
 */
async function banDemoUsers(demoId: number): Promise<void> {
  const db = createUnscopedClient();

  const [demo] = await db
    .select({
      slug: demoInstances.slug,
      demoResidentUserId: demoInstances.demoResidentUserId,
      demoBoardUserId: demoInstances.demoBoardUserId,
    })
    .from(demoInstances)
    .where(eq(demoInstances.id, demoId))
    .limit(1);

  if (!demo) {
    console.warn(`[demo-conversion] demo instance ${demoId} not found for banning`);
    return;
  }

  const admin = createAdminClient();
  const testPersonas = await findDemoTestPersonaUsers(demo.slug);
  const userIds = [
    demo.demoResidentUserId,
    demo.demoBoardUserId,
    ...testPersonas.map((persona) => persona.userId),
  ].filter(Boolean);

  for (const userId of userIds) {
    try {
      // GoTrue RETURNS its failures rather than throwing them, so the error
      // must be read. A user that no longer exists cannot log in: 404 is done.
      const { error } = await admin.auth.admin.updateUserById(userId!, {
        ban_duration: '876600h',
      });
      if (error && error.status !== 404) {
        console.warn(`[demo-conversion] failed to ban demo user ${userId}: ${error.message}`);
        continue;
      }
      console.info(`[demo-conversion] banned demo user ${userId}`);
    } catch (err) {
      // Non-fatal: demo user may have already been deleted or banned
      console.warn(`[demo-conversion] failed to ban demo user ${userId}:`, err);
    }
  }
}

// ---------------------------------------------------------------------------
// Founding user creation (independently idempotent)
// ---------------------------------------------------------------------------

/**
 * Welcome email whose button is a one-time recovery link to the reset-password
 * page, which signs the founding user in with it and asks them to choose a
 * password. Throws on any failure; the caller decides what that means.
 */
async function sendFoundingUserWelcome(
  db: ReturnType<typeof createUnscopedClient>,
  admin: ReturnType<typeof createAdminClient>,
  communityId: number,
  email: string,
  fullName: string,
): Promise<void> {
  const { data, error } = await admin.auth.admin.generateLink({
    type: 'recovery',
    email,
  });
  const tokenHash = data?.properties?.hashed_token;
  if (error || !tokenHash) {
    throw new Error(error?.message ?? 'generateLink returned no token');
  }

  const [community] = await db
    .select({ name: communities.name })
    .from(communities)
    .where(eq(communities.id, communityId))
    .limit(1);
  const communityName = community?.name ?? 'your community';

  const setPasswordUrl = new URL('/auth/reset-password', getBaseUrl());
  setPasswordUrl.searchParams.set('token_hash', tokenHash);
  setPasswordUrl.searchParams.set('type', 'recovery');

  await sendEmail({
    to: email,
    subject: `Welcome to PropertyPro — ${communityName} is ready`,
    category: 'transactional',
    react: createElement(WelcomeEmail, {
      branding: { communityName },
      primaryContactName: fullName,
      communityName,
      loginUrl: setPasswordUrl.toString(),
      actionLabel: 'Choose your password',
    }),
  });
}

/**
 * Creates the founding user for a converted community.
 * Assigns root_manager (board_president designation, the single community ROOT)
 * + property_manager roles (community + platform access). Exactly one
 * root_manager exists per community (partial unique index). Spec §3.5(a).
 *
 * Idempotency: checks if this community already has its root_manager before
 * creating anything (a community has at most one root — partial unique index).
 * If the auth user already exists (e.g. from a previous partial run), reuses it.
 */
async function ensureFoundingUser(
  demoId: number,
  communityId: number,
  email: string,
  name: string,
): Promise<void> {
  const db = createUnscopedClient();

  // Check if this community already has its root_manager (at most one per community
  // enforced by the partial unique index on user_roles). This is the precise
  // idempotency key: if a root exists, the founding run already completed.
  const [existingRole] = await db
    .select({ id: userRoles.id })
    .from(userRoles)
    .where(
      and(
        eq(userRoles.communityId, communityId),
        eq(userRoles.role, 'root_manager'),
      ),
    )
    .limit(1);

  if (existingRole) {
    console.info(
      `[demo-conversion] root_manager already exists for community ${communityId} — skipping founding user creation`,
    );
    return;
  }

  // Create (or find existing) Supabase auth user + users table row
  const admin = createAdminClient();
  const fullName = name || email.split('@')[0] || email;
  let userId: string;

  // Check if user already exists in our users table (from a prior partial run)
  const [existingUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (existingUser) {
    userId = existingUser.id;
  } else {
    // Create new Supabase auth user — the welcome email below lets them set a password
    const { data, error } = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });

    if (error || !data.user) {
      throw new Error(
        `[demo-conversion] failed to create auth user: ${error?.message ?? 'no user returned'}`,
      );
    }

    userId = data.user.id;

    // Insert the public users mirror row
    await db
      .insert(users)
      .values({
        id: data.user.id,
        email,
        fullName,
      })
      .onConflictDoNothing();
  }

  // Create the founding user's two memberships for this community.
  // creator-is-root (v3), Spec §3.5(a): the founding board_president is the
  // single ROOT for the community (role='root_manager'). The companion
  // PM-portfolio row stays a non-root admin (role='property_manager') so there
  // is exactly ONE root_manager per community (partial unique index).
  // - root_manager + board_president designation: community management authority
  // - property_manager: PM portfolio dashboard access (fixes PM-03 audit gap)
  await db
    .insert(userRoles)
    .values([
      {
        userId,
        communityId,
        role: 'root_manager',
        designation: 'board_president',
        displayTitle: 'Board President',
        isUnitOwner: false,
      },
      {
        userId,
        communityId,
        role: 'property_manager',
        displayTitle: 'Administrator',
        isUnitOwner: false,
      },
    ])
    .onConflictDoNothing();

  // Emit founding_user_created event (awaited best-effort)
  await emitConversionEvent({
    demoId,
    communityId,
    eventType: 'founding_user_created',
    source: 'stripe_webhook',
    dedupeKey: `demo:${demoId}:founding_user`,
    userId,
  });

  // The auth user has no password, so the founding user cannot sign in until
  // they choose one. Non-fatal: the conversion has succeeded, and "Forgot
  // password" remains the way in if this email never arrives.
  try {
    await sendFoundingUserWelcome(db, admin, communityId, email, fullName);
    console.info(`[demo-conversion] set-password email sent to founding user ${userId}`);
  } catch (err) {
    console.warn(`[demo-conversion] failed to send set-password email to founding user ${userId}:`, err);
  }

  console.info(
    `[demo-conversion] founding user created: ${userId} for community ${communityId}`,
  );
}

// ---------------------------------------------------------------------------
// Demo auto-login helpers (used by /api/v1/auth/demo-login)
// ---------------------------------------------------------------------------

export interface DemoInstanceForLogin {
  id: number;
  authTokenSecret: string | null;
  seededCommunityId: number | null;
  demoResidentEmail: string | null;
  demoBoardEmail: string | null;
}

/**
 * Fetch the demo instance row needed to authenticate a demo-login token:
 * the encrypted HMAC secret + the seeded community + the demo user emails.
 * Returns `null` when the demo id doesn't match a row.
 *
 * AUTHZ: pre-tenant token-authenticated endpoint — caller validates the
 * HMAC token signature against the returned secret BEFORE trusting the
 * row's contents.
 */
export async function getDemoInstanceForLogin(
  demoId: number,
): Promise<DemoInstanceForLogin | null> {
  const db = createUnscopedClient();
  const [row] = await db
    .select({
      id: demoInstances.id,
      authTokenSecret: demoInstances.authTokenSecret,
      seededCommunityId: demoInstances.seededCommunityId,
      demoResidentEmail: demoInstances.demoResidentEmail,
      demoBoardEmail: demoInstances.demoBoardEmail,
    })
    .from(demoInstances)
    .where(eq(demoInstances.id, demoId))
    .limit(1);
  return row ?? null;
}

/**
 * Look up `communities.demoExpiresAt` for the seeded demo community. Returns
 * the expiry timestamp, `null` when no row matches, or `undefined` when the
 * row exists but has no expiry set (treated as "never expires" by the
 * caller).
 *
 * AUTHZ: cross-tenant unscoped read — caller MUST have already validated
 * the demo HMAC token + resolved the community id from the verified demo
 * instance row.
 */
export async function getDemoCommunityExpiry(
  communityId: number,
): Promise<Date | null | undefined> {
  const db = createUnscopedClient();
  const [row] = await db
    .select({ demoExpiresAt: communities.demoExpiresAt })
    .from(communities)
    .where(eq(communities.id, communityId))
    .limit(1);
  if (!row) return null;
  return row.demoExpiresAt ?? undefined;
}

// ---------------------------------------------------------------------------
// Demo expiry cron helpers (used by /api/v1/internal/expire-demos)
// ---------------------------------------------------------------------------

export interface DemoEnteringGraceRow {
  communityId: number;
  demoInstanceId: number;
  trialEndsAt: Date | null;
}

/**
 * Find demos whose trial period has ended but whose demo grace window has
 * not yet elapsed — these need a one-shot `grace_started` conversion event.
 *
 * AUTHZ: cron-only — caller MUST validate the cron secret BEFORE invoking.
 */
export async function findDemosEnteringGrace(
  now: Date,
): Promise<DemoEnteringGraceRow[]> {
  const db = createUnscopedClient();
  return await db
    .select({
      communityId: communities.id,
      demoInstanceId: demoInstances.id,
      trialEndsAt: communities.trialEndsAt,
    })
    .from(communities)
    .innerJoin(demoInstances, eq(demoInstances.seededCommunityId, communities.id))
    .where(
      and(
        eq(communities.isDemo, true),
        lt(communities.trialEndsAt, now),
        gt(communities.demoExpiresAt, now),
        isNull(communities.deletedAt),
        isNull(demoInstances.deletedAt),
      ),
    );
}

export interface ExpiredDemoRow {
  communityId: number;
  demoInstanceId: number;
  slug: string;
  demoResidentUserId: string | null;
  demoBoardUserId: string | null;
}

/**
 * Find demos whose grace window has fully elapsed — these need to be
 * soft-deleted and their auth users banned.
 *
 * AUTHZ: cron-only — caller MUST validate the cron secret BEFORE invoking.
 */
export async function findExpiredDemos(now: Date): Promise<ExpiredDemoRow[]> {
  const db = createUnscopedClient();
  return await db
    .select({
      communityId: communities.id,
      demoInstanceId: demoInstances.id,
      slug: demoInstances.slug,
      demoResidentUserId: demoInstances.demoResidentUserId,
      demoBoardUserId: demoInstances.demoBoardUserId,
    })
    .from(communities)
    .innerJoin(demoInstances, eq(demoInstances.seededCommunityId, communities.id))
    .where(
      and(
        eq(communities.isDemo, true),
        lt(communities.demoExpiresAt, now),
        isNull(communities.deletedAt),
        isNull(demoInstances.deletedAt),
      ),
    );
}

/**
 * Soft-delete a community + its demo instance in one logical step. Both
 * updates are guarded against double-soft-delete via `isNull(deletedAt)`.
 *
 * AUTHZ: cron-only — caller MUST validate the cron secret BEFORE invoking.
 */
export async function softDeleteExpiredDemo(params: {
  communityId: number;
  demoInstanceId: number;
  now: Date;
}): Promise<boolean> {
  const { communityId, demoInstanceId, now } = params;
  const db = createUnscopedClient();
  // `isDemo` is re-checked HERE, not only when the cron found the row: a demo
  // that converted in between is now a paying customer's community, and must
  // keep both itself and its demo record (onboarding audit F9).
  const softDeleted = await db
    .update(communities)
    .set({ deletedAt: now })
    .where(
      and(eq(communities.id, communityId), isNull(communities.deletedAt), eq(communities.isDemo, true)),
    )
    .returning({ id: communities.id });
  if (softDeleted.length === 0) {
    const [current] = await db
      .select({ isDemo: communities.isDemo })
      .from(communities)
      .where(eq(communities.id, communityId))
      .limit(1);
    // Converted: the caller must not ban, announce or count it as expired.
    if (current && !current.isDemo) return false;
  }
  await db
    .update(demoInstances)
    .set({ deletedAt: now })
    .where(and(eq(demoInstances.id, demoInstanceId), isNull(demoInstances.deletedAt)));
  return true;
}

/**
 * Permanently ban a demo Supabase auth user (876600h ≈ 100 years). Returns
 * a discriminated union so the caller can count and log a failure without
 * aborting the rest of the cron loop.
 *
 * GoTrue's `updateUserById` RETURNS `{ error }` rather than throwing, so the
 * error is read explicitly: ignoring it reported `ok: true` for a ban that
 * never landed, leaving an expired demo's logins live. A 404 (the user is
 * already gone) counts as banned, the same rule as the admin demo DELETE.
 *
 * AUTHZ: cron-only — caller MUST validate the cron secret BEFORE invoking.
 */
export async function banDemoAuthUser(
  userId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const admin = createAdminClient();
    const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: '876600h' });
    if (error && error.status !== 404) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message };
  }
}

// ---------------------------------------------------------------------------
// Demo entry helpers (used by /api/v1/demo/[slug]/enter)
// ---------------------------------------------------------------------------

export interface DemoInstanceForEntry {
  id: number;
  seededCommunityId: number | null;
  demoResidentEmail: string | null;
  demoBoardEmail: string | null;
  demoResidentUserId: string | null;
  demoBoardUserId: string | null;
  isDemo: boolean | null;
  demoExpiresAt: Date | null;
}

/**
 * Look up the demo instance + its seeded community by slug, projecting only
 * the columns the entry route consumes (auth emails, target user ids,
 * is-demo flag, expiry timestamp). Soft-deleted demos and soft-deleted
 * communities are excluded. Returns `null` if no row matches.
 *
 * AUTHZ: pre-tenant token-authenticated endpoint — slug knowledge is the
 * auth credential. Caller is responsible for rate-limiting (handled by
 * middleware in production).
 */
export async function getDemoInstanceForEntry(
  slug: string,
): Promise<DemoInstanceForEntry | null> {
  const db = createUnscopedClient();
  const rows = await db
    .select({
      id: demoInstances.id,
      seededCommunityId: demoInstances.seededCommunityId,
      demoResidentEmail: demoInstances.demoResidentEmail,
      demoBoardEmail: demoInstances.demoBoardEmail,
      demoResidentUserId: demoInstances.demoResidentUserId,
      demoBoardUserId: demoInstances.demoBoardUserId,
      isDemo: communities.isDemo,
      demoExpiresAt: communities.demoExpiresAt,
    })
    .from(demoInstances)
    .innerJoin(communities, eq(communities.id, demoInstances.seededCommunityId))
    .where(
      and(
        eq(demoInstances.slug, slug),
        isNull(demoInstances.deletedAt),
        isNull(communities.deletedAt),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

/**
 * The internal-testing logins (`DEMO_TEST_PERSONAS`) that exist for a demo.
 * Their emails are derived from the demo's own slug, so this returns only that
 * demo's logins: none for a prospect demo, one per role for a testing demo.
 * Used to offer them on the demo landing page, to sign in as one, and to ban
 * them wherever a demo is retired, alongside the board and resident logins.
 */
export async function findDemoTestPersonaUsers(
  slug: string,
): Promise<Array<{ userId: string; email: string }>> {
  const db = createUnscopedClient();
  return await db
    .select({ userId: users.id, email: users.email })
    .from(users)
    .where(and(inArray(users.email, allDemoTestPersonaEmails(slug)), isNull(users.deletedAt)));
}

export interface DemoInstanceForUpgrade {
  id: number;
  communityId: number | null;
  communityName: string | null;
  communityType: CommunityType;
  isDemo: boolean | null;
  trialEndsAt: Date | null;
  demoExpiresAt: Date | null;
  deletedAt: Date | null;
  demoResidentUserId: string | null;
  demoBoardUserId: string | null;
}

/**
 * Look up the demo instance + community for the self-service-upgrade flow.
 * Excludes soft-deleted demos but NOT soft-deleted communities — the route
 * uses the `deletedAt` field as a status input to `computeDemoStatus`.
 *
 * AUTHZ: caller MUST validate the requesting user is one of the demo's
 * board/resident user ids before exposing the row's downstream fields.
 */
export async function getDemoInstanceForUpgrade(
  slug: string,
): Promise<DemoInstanceForUpgrade | null> {
  const db = createUnscopedClient();
  const rows = await db
    .select({
      id: demoInstances.id,
      communityId: demoInstances.seededCommunityId,
      communityName: communities.name,
      communityType: communities.communityType,
      isDemo: communities.isDemo,
      trialEndsAt: communities.trialEndsAt,
      demoExpiresAt: communities.demoExpiresAt,
      deletedAt: communities.deletedAt,
      demoResidentUserId: demoInstances.demoResidentUserId,
      demoBoardUserId: demoInstances.demoBoardUserId,
    })
    .from(demoInstances)
    .innerJoin(communities, eq(demoInstances.seededCommunityId, communities.id))
    .where(
      and(
        eq(demoInstances.slug, slug),
        isNull(demoInstances.deletedAt),
      ),
    )
    .limit(1);
  return (rows[0] as DemoInstanceForUpgrade | undefined) ?? null;
}
