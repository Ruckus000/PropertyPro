/**
 * Demo create / retire, shared by the console routes and the agent API.
 *
 * Both return `{ status, body }` so each caller keeps the exact response the
 * console always produced; callers wrap it in `NextResponse.json`.
 * `audit` is merged into the audit entry's metadata (the agent passes
 * `{ via: 'agent_api' }`).
 */
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { captureException, captureMessage } from '@sentry/nextjs';
import type { PlatformAdminUser } from '@/lib/auth/platform-admin';
import { BOARD_DESIGNATIONS, demoTestPersonaEmail, demoTestPersonasFor, type CommunityBranding, isDemoTemplateId, getStrategyById, getTemplateById } from '@propertypro/shared';
import { generateDemoToken, encryptDemoTokenSecret } from '@propertypro/shared/server';
import { createAdminClient } from '@propertypro/db/supabase/admin';
import {
  findDemoTestPersonaUserIds,
  getDemoByIdWithConversionState,
  insertDemo,
  softDeleteDemo,
} from '@/lib/db/demo-queries';
import { assertNoDbError } from '@/lib/api/assert-no-db-error';
import { logAdminAction } from '@/lib/audit/log-admin-action';
// Shared refinements — the fields are REQUIRED here, so HEX_COLOR/THEME_FONT
// are composed rather than brandingSchema (whose fields are optional).
import { HEX_COLOR, THEME_FONT } from '@/lib/validation/branding';

type Actor = Pick<PlatformAdminUser, 'id' | 'email'>;
export type DemoResult = { status: number; body: unknown };

const DAY_MS = 24 * 60 * 60 * 1000;
const DEMO_TRIAL_DURATION_MS = 14 * DAY_MS;
const DEMO_GRACE_DURATION_MS = 7 * DAY_MS;
// An internal testing demo stays open for a year, so it is not rebuilt monthly.
const TESTING_DEMO_TRIAL_DURATION_MS = 365 * DAY_MS;

export const createDemoSchema = z.object({
  templateType: z.enum(['condo_718', 'hoa_720', 'apartment']),
  prospectName: z.string().min(1).max(100),
  branding: z.object({
    primaryColor: HEX_COLOR,
    secondaryColor: HEX_COLOR,
    accentColor: HEX_COLOR,
    fontHeading: THEME_FONT,
    fontBody: THEME_FONT,
    logoPath: z.string().optional(),
  }),
  externalCrmUrl: z.string().url().optional().or(z.literal('')),
  prospectNotes: z.string().max(2000).optional(),
  publicTemplateId: z.string().refine(isDemoTemplateId, 'Invalid public template ID').optional(),
  mobileTemplateId: z.string().refine(isDemoTemplateId, 'Invalid mobile template ID').optional(),
  contentStrategy: z.string().refine(
    (id) => getStrategyById(id) !== undefined,
    'Invalid content strategy',
  ).optional(),
  /** Internal testing: one password-free login per role, open for a year. */
  forTesting: z.boolean().optional(),
});

export type CreateDemoInput = z.infer<typeof createDemoSchema>;

export async function createDemo(
  actor: Actor,
  input: CreateDemoInput,
  audit: Record<string, unknown> = {},
): Promise<DemoResult> {
  const { templateType, prospectName, branding, externalCrmUrl, prospectNotes, publicTemplateId, mobileTemplateId, contentStrategy, forTesting } = input;

  // Validate that template IDs match the selected community type (when provided)
  if (publicTemplateId !== undefined) {
    const publicTemplate = getTemplateById(publicTemplateId);
    if (!publicTemplate || publicTemplate.communityType !== templateType) {
      return { status: 400, body: { error: { code: 'VALIDATION_ERROR', message: 'Public template ID does not match the selected community type' } } };
    }
  }
  if (mobileTemplateId !== undefined) {
    const mobileTemplate = getTemplateById(mobileTemplateId);
    if (!mobileTemplate || mobileTemplate.communityType !== templateType) {
      return { status: 400, body: { error: { code: 'VALIDATION_ERROR', message: 'Mobile template ID does not match the selected community type' } } };
    }
  }

  // Generate unique slug
  const sanitized = prospectName
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  const slug = `demo-${sanitized}-${randomBytes(3).toString('hex')}`;

  // Synthetic email addresses used only as Supabase Auth identifiers.
  // No wildcard MX exists for *.getpropertypro.com — these addresses
  // cannot receive mail, which is intentional. No flow sends to them.
  const residentEmail = `demo-resident@${slug}.getpropertypro.com`;
  const boardEmail = `demo-board@${slug}.getpropertypro.com`;

  const brandingPayload: CommunityBranding = {
    primaryColor: branding.primaryColor,
    secondaryColor: branding.secondaryColor,
    accentColor: branding.accentColor,
    fontHeading: branding.fontHeading,
    fontBody: branding.fontBody,
    logoPath: branding.logoPath,
  };

  const strategy = contentStrategy !== undefined ? getStrategyById(contentStrategy) : undefined;
  const now = Date.now();
  const trialDurationMs = forTesting ? TESTING_DEMO_TRIAL_DURATION_MS : DEMO_TRIAL_DURATION_MS;
  const trialEndsAt = new Date(now + trialDurationMs);
  const demoExpiresAt = new Date(now + trialDurationMs + DEMO_GRACE_DURATION_MS);
  const testPersonaUsers = forTesting
    ? demoTestPersonasFor(templateType).map((persona) => ({
        email: demoTestPersonaEmail(slug, persona.key),
        fullName: `Test ${persona.label}`,
        role: persona.seedRole,
        ...(persona.designation ? { designation: persona.designation } : {}),
      }))
    : [];

  // Loaded on use: seeding pulls in the unscoped DB client, which throws at import
  // without DATABASE_URL — retiring a demo (and its tests) must not need that.
  const { seedCommunity } = await import('@propertypro/db/seed/seed-community');
  let seedResult;
  try {
    const seedConfig: Parameters<typeof seedCommunity>[0] = {
      name: prospectName,
      slug,
      communityType: templateType,
      branding: brandingPayload,
      isDemo: true,
      city: 'Demo City',
      state: 'FL',
      zipCode: '00000',
      trialEndsAt,
      demoExpiresAt,
    };
    if (strategy?.seedHints) {
      seedConfig.seedHints = strategy.seedHints;
    }
    seedResult = await seedCommunity(
      seedConfig,
      [
        { email: residentEmail, fullName: 'Demo Resident', role: 'owner' },
        { email: boardEmail, fullName: 'Demo Board Member', role: 'property_manager', designation: BOARD_DESIGNATIONS[1] },
        ...testPersonaUsers,
      ],
    );
  } catch (err) {
    // Keep the SEED_ERROR code (the create dialog distinguishes it) but not
    // the message — seeding failures surface raw Postgres constraint text.
    captureException(err, { extra: { context: '[demos/POST] seedCommunity failed' } });
    return { status: 500, body: { error: { code: 'SEED_ERROR', message: 'Failed to seed the demo community.' } } };
  }

  // Generate and encrypt HMAC secret — encryption key is mandatory (DB CHECK constraint
  // requires the 'enc:v1:' prefix produced by encryptDemoTokenSecret).
  const authTokenSecret = randomBytes(32).toString('hex');
  const encryptionKey = process.env.DEMO_TOKEN_ENCRYPTION_KEY_HEX;
  if (!encryptionKey) {
    captureMessage('[demos/POST] DEMO_TOKEN_ENCRYPTION_KEY_HEX is not configured. Generate one with: openssl rand -hex 32', { level: 'error' });
    return { status: 500, body: {
        error: {
          code: 'CONFIGURATION_ERROR',
          message: 'Demo token encryption key is not configured. Contact the platform administrator.',
        },
      } };
  }
  const storedSecret = encryptDemoTokenSecret(authTokenSecret, encryptionKey);

  const residentUser = seedResult.users.find((u) => u.email === residentEmail);
  const boardUser = seedResult.users.find((u) => u.email === boardEmail);

  if (!residentUser || !boardUser) {
    return { status: 500, body: { error: { code: 'SEED_ERROR', message: 'Demo users not found in seed result' } } };
  }

  const { data: demoInstance, error: insertError } = await insertDemo({
    template_type: templateType,
    prospect_name: prospectName,
    slug,
    theme: { ...brandingPayload, ...(contentStrategy !== undefined ? { contentStrategy } : {}) } as Record<string, unknown>,
    seeded_community_id: seedResult.communityId,
    demo_resident_user_id: residentUser.userId,
    demo_board_user_id: boardUser.userId,
    demo_resident_email: residentEmail,
    demo_board_email: boardEmail,
    auth_token_secret: storedSecret,
    external_crm_url: externalCrmUrl || undefined,
    prospect_notes: prospectNotes || undefined,
  });

  assertNoDbError(insertError, 'Failed to create demo instance');
  if (!demoInstance) {
    return { status: 500, body: { error: { code: 'INTERNAL_ERROR', message: 'Failed to create demo instance' } } };
  }

  // Emit demo_created conversion event (awaited best-effort)
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (createAdminClient() as any).from('conversion_events').insert({
      demo_id: demoInstance.id,
      community_id: seedResult.communityId,
      event_type: 'demo_created',
      source: 'admin_app',
      dedupe_key: `demo:${demoInstance.id}:created`,
      occurred_at: new Date().toISOString(),
      metadata: {},
    });
  } catch (err) {
    captureException(err, { level: 'warning', extra: { context: '[demos/POST] Failed to emit demo_created event' } });
  }

  // Best effort: the demo is already seeded and live. A thrown audit failure
  // would surface as a generic 500, and a retry (by the console or the agent)
  // would seed a second demo, a year-long one with live logins for a testing
  // demo. Losing the row is the smaller harm; Sentry keeps the actor and ids.
  await logAdminAction({
    admin: actor,
    action: 'demo_created',
    resourceType: 'demo_instance',
    resourceId: demoInstance.id,
    communityId: seedResult.communityId,
    newValues: { slug, template_type: templateType, for_testing: Boolean(forTesting) },
    metadata: { ...audit },
    bestEffort: true,
  });

  // PR #9e — JSX template site_blocks rows are no longer rendered by the
  // public site (PR #9d retired the render path) and the block_type +
  // template_variant columns that powered them are dropped in migration
  // 0008. The demo creation flow accepted publicTemplateId /
  // mobileTemplateId for backward-compatible callers but the rows it
  // produced are unreadable from any current surface; the insertion is
  // removed here. The accepted parameters remain (silently ignored) so
  // existing API consumers don't break — they'll be cleaned up in a
  // later admin-side slice.

  // Generate preview tokens (1-hour TTL)
  const residentToken = generateDemoToken({
    demoId: demoInstance.id,
    userId: residentUser.userId,
    role: 'resident',
    secret: authTokenSecret,
    ttlSeconds: 3600,
  });
  const boardToken = generateDemoToken({
    demoId: demoInstance.id,
    userId: boardUser.userId,
    role: 'board',
    secret: authTokenSecret,
    ttlSeconds: 3600,
  });

  return { status: 201, body: {
      data: {
        demoId: demoInstance.id,
        slug,
        previewUrl: `/demo/${demoInstance.id}/preview`,
        mobilePreviewUrl: `/demo/${demoInstance.id}/mobile`,
        residentToken,
        boardToken,
      },
    } };
}

export async function retireDemo(
  actor: Actor,
  demoId: number,
  audit: Record<string, unknown> = {},
): Promise<DemoResult> {
  // 1. Look up the demo instance with conversion state
  const { data: demo, error: fetchError } = await getDemoByIdWithConversionState(demoId);
  if (fetchError || !demo) {
    return { status: 404, body: { error: { code: 'NOT_FOUND', message: 'Demo not found' } } };
  }

  // 2. Refuse to delete a demo whose community has been converted to a real
  // customer. The community row still references this demo via
  // seeded_community_id, and retiring it would take a paying customer offline.
  if (demo.is_converted) {
    return { status: 409, body: {
        error: {
          code: 'DEMO_ALREADY_CONVERTED',
          message:
            'This demo has been converted to a customer community. Delete the demo_instances row directly without cascading the community.',
        },
      } };
  }

  // 3. Retire it the way the expire-demos cron does. This used to hard-delete
  // the auth users first (errors swallowed), then the community and demo row
  // (errors discarded) — and conversion_events' NO ACTION FKs block both
  // deletes, so every attempt left a live demo whose logins were gone.
  const { error: softDeleteError } = await softDeleteDemo(
    demoId,
    demo.seeded_community_id,
    new Date().toISOString(),
  );
  assertNoDbError(softDeleteError, 'Failed to delete demo instance');

  // 4. Ban the demo logins (876600h, the cron's value). updateUserById reports
  // failure in its return value rather than throwing, so it is read, not
  // caught. A user that no longer exists cannot sign in, so 404 is fine.
  // An internal testing demo also has one login per role; ban those too. A
  // failed lookup is reported as a failed ban, after the audit entry, so a
  // retry (safe, see below) reaches them.
  const { data: testPersonaUserIds, error: personaError } = await findDemoTestPersonaUserIds(demo.slug);
  const supabase = createAdminClient();
  const userIds = [
    demo.demo_resident_user_id,
    demo.demo_board_user_id,
    ...testPersonaUserIds,
  ].filter(Boolean) as string[];
  const banFailures: string[] = [];
  for (const userId of userIds) {
    const { error } = await supabase.auth.admin.updateUserById(userId, { ban_duration: '876600h' });
    if (error && error.status !== 404) banFailures.push(userId);
  }

  // The community and demo rows survive (soft-deleted), so this entry keeps a
  // live community_id. Logged even when a ban failed: the soft delete DID
  // happen, and an admin who never retries must still leave a record.
  await logAdminAction({
    admin: actor,
    action: 'demo_deleted',
    resourceType: 'demo_instance',
    resourceId: demoId,
    communityId: demo.seeded_community_id ?? null,
    oldValues: {
      slug: demo.slug,
      seeded_community_id: demo.seeded_community_id,
      demo_resident_user_id: demo.demo_resident_user_id,
      demo_board_user_id: demo.demo_board_user_id,
    },
    metadata: {
      soft_deleted: true,
      banned_auth_user_count: userIds.length - banFailures.length,
      ban_failed_user_ids: banFailures,
      ...(personaError ? { test_persona_lookup_failed: true } : {}),
      ...audit,
    },
  });

  if (banFailures.length > 0 || personaError) {
    // Retrying is safe: the soft delete is idempotent and the ban is re-applied.
    return { status: 500, body: {
        error: {
          code: 'DEMO_USER_BAN_FAILED',
          message: 'The demo was removed, but its logins could not all be disabled. Try again.',
        },
      } };
  }

  return { status: 200, body: { success: true } };
}
