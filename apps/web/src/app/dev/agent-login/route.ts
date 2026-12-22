/**
 * Agent-friendly dev login — development only.
 *
 * Usage: GET /dev/agent-login?as=owner
 *        GET /dev/agent-login?email=fixture@agent.local
 *
 * Authenticates via admin-generated magic link verified server-side.
 * No env vars or passwords needed by the caller — the agent only provides
 * the role name. Sets session cookies on the response so preview-tool
 * browsers are immediately authenticated.
 *
 * Content negotiation:
 *   Accept: text/html  → redirect to portal (default)
 *   Accept: application/json → JSON response with session info
 *
 * Returns 404 in production.
 */
import { NextResponse } from 'next/server';
import { nonLocalBackendReason } from '@propertypro/shared';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
// AUTHZ: GoTrue admin generateLink for local demo personas; the route 404s outside development
import { createAdminClient } from '@propertypro/db/supabase/admin';
import { getCookieOptions } from '@propertypro/db/supabase/cookie-config';
// AUTHZ: Dev agent-login — password-based login for agents (dev-only, 404 in production)
import { findUserCommunitiesUnscoped } from '@propertypro/db/unsafe';

/** Hard-coded demo emails — deterministic seed data, not secrets. */
const ROLE_EMAIL_MAP: Record<string, string> = {
  owner: 'owner.one@sunset.local',
  tenant: 'tenant.one@sunset.local',
  board_president: 'board.president@sunset.local',
  board_member: 'board.member@sunset.local',
  cam: 'cam.one@sunset.local',
  pm_admin: 'pm.admin@sunset.local',
  founding_admin: 'founding.admin@palm.local',
  site_manager: 'site.manager@sunsetridge.local',
  // Root managers for the two communities that previously had none. Needed to
  // exercise root-exclusive surfaces (billing, community deletion, role
  // assignment) in Sunset Condos and Sunset Ridge — `founding_admin` only
  // covers Palm Shores.
  root_sunset: 'root.manager@sunset.local',
  root_sunsetridge: 'root.manager@sunsetridge.local',
  // An apartment tenant with a lease and unit (Sunset Ridge 101). `tenant` is a
  // condo tenant with no unit, so apartment resident screens had no persona.
  apt_tenant: 'tenant.apt101@sunsetridge.local',
};

// board_member is a resident owner with a board seat (seed-demo.ts), so it
// lands in the resident portal like `owner`.
const ADMIN_ROLES = new Set([
  'board_president',
  'cam',
  'site_manager',
  'pm_admin',
]);

/**
 * Personas that hold `root_manager` in exactly ONE community. They land on the
 * community dashboard rather than the PM portfolio.
 */
const COMMUNITY_ROOT_PERSONAS = new Set([
  'founding_admin',
  'root_sunset',
  'root_sunsetridge',
]);

function fixtureEmail(raw: string | null): string | null {
  if (!raw) return null;
  const email = raw.trim().toLowerCase();
  return /^[^\s@]+@agent\.local$/.test(email) ? email : null;
}

export async function GET(request: Request) {
  if (process.env.NODE_ENV !== 'development') {
    return new NextResponse('Not Found', { status: 404 });
  }

  // `NODE_ENV` says how this process was started, NOT which project it talks
  // to. A worktree whose `.env.local` names production runs `pnpm dev` as
  // `development` and writes to prod — which is how a real `super_admin` row
  // was created in the production project on 2026-09-10. Refuse unless BOTH
  // backends are demonstrably local. `nonLocalBackendReason` carries the reason
  // the rule is uniform across all four routes rather than per-route: the
  // half-redirected env is the dangerous state, and a reader should not have to
  // audit this file's imports to know which backend it writes to.
  const remote = nonLocalBackendReason(process.env);
  if (remote) return new NextResponse(remote, { status: 403 });

  const url = new URL(request.url);
  const role = url.searchParams.get('as');
  const requestedEmail = url.searchParams.get('email');
  const validRoles = Object.keys(ROLE_EMAIL_MAP).join(', ');

  if ((role && requestedEmail) || (!role && !requestedEmail)) {
    return NextResponse.json(
      { error: `Provide exactly one of "as" (${validRoles}) or a fixture "email".` },
      { status: 400 },
    );
  }

  if (role && !(role in ROLE_EMAIL_MAP)) {
    return NextResponse.json(
      { error: `Missing or invalid "as" parameter. Valid roles: ${validRoles}` },
      { status: 400 },
    );
  }

  const email = role ? ROLE_EMAIL_MAP[role]! : fixtureEmail(requestedEmail);
  if (!email) {
    return NextResponse.json(
      { error: 'Fixture email must use the @agent.local namespace.' },
      { status: 400 },
    );
  }

  // Step 1: Generate a magic link via admin client (service role, server-side only)
  const admin = createAdminClient();
  const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email,
  });

  if (linkError || !linkData?.properties?.hashed_token) {
    // Dev-only route (404s outside development), so this logging is bounded.
    // Without it the failure is invisible: the E2E helper is the only caller
    // that ever sees the body, and until 2026-08-05 it discarded it.
    console.error(
      `[agent-login] generateLink failed for role=${role} (${email}):`,
      linkError?.message ?? 'no hashed_token in response',
    );
    return NextResponse.json(
      {
        error: 'Failed to generate login link',
        details: linkError?.message,
        hint: `Ensure "${email}" exists in Supabase Auth (run: pnpm seed:demo)`,
      },
      { status: 500 },
    );
  }

  // Step 2: Verify the OTP server-side to establish a session with cookies
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.json(
      { error: 'Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY' },
      { status: 500 },
    );
  }

  const cookieStore = await cookies();
  const pendingCookies: Array<{ name: string; value: string; options: Record<string, unknown> }> =
    [];

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookieOptions: getCookieOptions(),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        for (const cookie of cookiesToSet) {
          pendingCookies.push(cookie);
          try {
            cookieStore.set(cookie.name, cookie.value, cookie.options);
          } catch {
            // May fail in some contexts; we replay onto response below
          }
        }
      },
    },
  });

  const { data: authData, error: authError } = await supabase.auth.verifyOtp({
    token_hash: linkData.properties.hashed_token,
    type: 'magiclink',
  });

  if (authError || !authData.user) {
    console.error(
      `[agent-login] verifyOtp failed for role=${role} (${email}):`,
      authError?.message ?? 'no user in response',
    );
    return NextResponse.json(
      {
        error: 'OTP verification failed',
        details: authError?.message,
      },
      { status: 500 },
    );
  }

  // Step 3: Resolve communities for this user
  const communities = await findUserCommunitiesUnscoped(authData.user.id);

  // Allow explicit community selection via ?communityId=X
  const rawCommunityId = url.searchParams.get('communityId');
  const parsedCommunityId = rawCommunityId === null ? null : Number(rawCommunityId);
  if (parsedCommunityId !== null && (!Number.isInteger(parsedCommunityId) || parsedCommunityId <= 0)) {
    return NextResponse.json(
      { error: 'communityId must be a positive integer.' },
      { status: 400 },
    );
  }

  const requestedCommunity = parsedCommunityId === null
    ? undefined
    : communities.find((c) => c.communityId === parsedCommunityId);
  if (parsedCommunityId !== null && !requestedCommunity) {
    return NextResponse.json(
      { error: 'Requested community is not a membership of this user.' },
      { status: 400 },
    );
  }
  const primary = requestedCommunity ?? communities[0] ?? null;

  const isAdmin = role ? ADMIN_ROLES.has(role) : primary?.role === 'property_manager';
  // PM-tier users (property_manager / root_manager) land on the PM portfolio
  // dashboard. The `?as=pm_admin` alias resolves to a property_manager demo row.
  // legacy-roles:exempt — dev-login alias, 404 in production.
  // The single-community root personas stay on the community dashboard — a
  // portfolio view is meaningless for them, and the root-exclusive surfaces
  // they exist to exercise (billing, deletion, role assignment) all live there.
  const isCommunityRootPersona = role ? COMMUNITY_ROOT_PERSONAS.has(role) : primary?.role === 'root_manager';
  const isPmTier =
    !isCommunityRootPersona
    && (
      role === 'pm_admin'
      || primary?.role === 'property_manager'
      || primary?.role === 'root_manager'
    );
  let portal = isPmTier
    ? '/pm/dashboard/communities'
    : (isAdmin || isCommunityRootPersona) ? '/dashboard' : '/mobile';
  if (primary && !isPmTier) {
    portal += `?communityId=${primary.communityId}`;
  }
  const reportedRole = role ?? primary?.role ?? 'fixture';

  // Step 4: Respond based on Accept header
  const accept = request.headers.get('accept') ?? '';
  const wantsJson = accept.includes('application/json');

  if (wantsJson) {
    const response = NextResponse.json({
      ok: true,
      user: {
        id: authData.user.id,
        email: authData.user.email,
        role: reportedRole,
      },
      community: primary
        ? {
            id: primary.communityId,
            name: primary.communityName,
            slug: primary.slug,
            type: primary.communityType,
            role: primary.role,
          }
        : null,
      allCommunities: communities.map((c) => ({
        id: c.communityId,
        name: c.communityName,
        slug: c.slug,
        type: c.communityType,
        role: c.role,
      })),
      portal,
      hint: `Session cookies are set. Navigate to ${portal} to use the app as ${reportedRole}.`,
    });

    response.headers.set('Cache-Control', 'no-store');
    for (const cookie of pendingCookies) {
      response.cookies.set(cookie.name, cookie.value, cookie.options);
    }
    return response;
  }

  // HTML mode: redirect to portal
  const isDevelopment = process.env.NODE_ENV === 'development';
  const baseUrl = isDevelopment ? url.origin : process.env.NEXT_PUBLIC_APP_URL || url.origin;
  const response = NextResponse.redirect(new URL(portal, baseUrl).toString());
  response.headers.set('Cache-Control', 'no-store');
  for (const cookie of pendingCookies) {
    response.cookies.set(cookie.name, cookie.value, cookie.options);
  }
  return response;
}
