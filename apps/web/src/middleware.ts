/**
 * Next.js middleware — runs on every matched request.
 *
 * Responsibilities:
 * 1. Refresh Supabase auth session without blocking rendering
 * 2. Resolve tenant context for protected routes; unknown tenant slugs on pages
 *    redirect to canonical /select-community (APIs return 404 JSON)
 * 3. Redirect unauthenticated users away from protected routes to /auth/login?returnTo=<original>
 * 4. Redirect authenticated but unverified users to /auth/verify-email
 * 5. Attach X-Request-ID (UUID) header for request tracing [AGENTS #45]
 * 6. Forward server-controlled tenant/user headers and strip spoofed inbound values
 * 7. Rate limit API requests to prevent abuse [P2-42]
 * 8. Apply CORS validation and security response headers [P4-56]
 */
import { type NextRequest, NextResponse } from 'next/server';
import { captureMessage } from '@sentry/nextjs';
import { createMiddlewareClient } from '@propertypro/db/supabase/middleware';
import {
  getWebAppOriginFromEnv,
  resolveCommunityContext,
  SUPPORT_SESSION_COOKIE,
} from '@propertypro/shared';
import {
  AppError,
  buildSupportSessionClearCookie,
  ForbiddenError,
  NotFoundError,
  resolveSupportCookieHostname,
  UnauthorizedError,
} from '@propertypro/shared/http';
import { UNKNOWN_SUBDOMAIN_REASON } from './lib/middleware/unknown-subdomain-reason';
import {
  resolveActiveSupportSession,
  isReadOnlyBlocked,
  isSupportWritableApiRoute,
} from './lib/support/impersonation';
import {
  checkRateLimit,
  rateLimitedResponse,
  classifyRoute,
} from './lib/middleware/rate-limit-config';
import {
  isAllowedOrigin,
  isAllowedReferer,
  buildCorsHeaders,
  buildSecurityHeaders,
  buildCspHeader,
} from './lib/middleware/security-headers';
import {
  COMMUNITY_ID_HEADER,
  FORWARDED_AUTH_HEADERS,
  normalizeForwardedHeaderValue,
  SUPPORT_ADMIN_ID_HEADER,
  SUPPORT_COMMUNITY_ID_HEADER,
  SUPPORT_SESSION_HEADER,
  SUPPORT_SESSION_ID_HEADER,
  TENANT_SLUG_HEADER,
  TENANT_SOURCE_HEADER,
  USER_EMAIL_HEADER,
  USER_FULL_NAME_HEADER,
  USER_ID_HEADER,
  USER_PHONE_HEADER,
} from './lib/request/forwarded-headers';
import { buildCommunityUrl } from './lib/utils/community-url';
import { isSafeReturnPath } from './lib/utils/return-to';
import {
  classifySubdomainPath,
  HOST_NATIVE_PUBLIC_SUFFIX_ROUTES,
  isApexHost,
  shouldCanonicaliseSignupHost,
  isPublicSitePath,
  METADATA_FIRST_SEGMENTS,
  parsePathBasedPublicRoute,
  PROTECTED_PATH_PREFIXES,
  shouldRewriteHostTransparency,
} from './lib/middleware/public-host-routes';
import { isTokenAuthenticatedApiRoute } from './lib/middleware/token-auth-routes';

const API_PATH_PREFIX = '/api/v1';

/** Public auth routes that should never trigger a redirect loop. */
const AUTH_PATH_PREFIX = '/auth';
const VERIFY_EMAIL_PATH = '/auth/verify-email';
const RESET_PASSWORD_PATH = '/auth/reset-password';

const TENANT_CACHE_MAX_ENTRIES = 256;
const TENANT_CACHE_TTL_MS = 5 * 60 * 1000;

type TenantCacheEntry = {
  communityId: number | null;
  expiresAt: number;
};

const tenantCache = new Map<string, TenantCacheEntry>();

function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/**
 * Authenticated pages that are cross-tenant by nature: they read no
 * x-community-id, and resolving one for them is actively harmful.
 *
 * Two consumers must agree on this set — `shouldResolveTenant` (don't STAMP a
 * tenant) and the missing-tenant redirect below (don't BOUNCE for the absence
 * of one). Adding a path to only one of them is not a partial fix, it is a
 * loop: `/account/join-community` shipped in the bounce list alone, so on a
 * community subdomain a tenant was still stamped, the authenticated layout saw
 * `community === null` with a tenant header and redirected to
 * /select-community — whose empty state links straight back here. Hence one
 * shared set rather than two literals that drift.
 *
 * Why each is here:
 *   - /select-community — lists every community the user belongs to. A stamped
 *     tenant makes the authenticated layout detect a wrong-community condition
 *     and redirect back here, forever.
 *   - /account/join-community — a cross-community search, and the ONLY escape
 *     route for a user with zero live communities (every membership
 *     soft-deleted). It must render on any host, including a subdomain the user
 *     does not belong to.
 *
 * Cost, accepted deliberately: a user who DOES have a community and reaches one
 * of these pages from their subdomain gets the null-community shell (sidebar
 * links fall back to /select-community, no branding) instead of their normal
 * chrome. Nothing in the app links to /account/join-community — no nav-config
 * entry, no profile-menu item — and the callers that exist have no community by
 * definition, so the trade buys a working escape hatch for a shell that would
 * have been empty anyway.
 */
const TENANT_OPTIONAL_PATHS: ReadonlySet<string> = new Set([
  '/select-community',
  '/account/join-community',
]);

/**
 * Paths served from `public/` by extension (see the matcher at the bottom).
 * Matched against `nextUrl.pathname`; the fast path in middleware() strips
 * forwarded auth headers and does no session work for these.
 */
// mp4/webm: help clips (public/help/**/hero.mp4). Without them a clip went the
// main path, which redirects an asset request with no community to
// /select-community, so no clip could ever load.
const STATIC_ASSET_PATH = /\.(?:svg|png|jpg|jpeg|gif|webp|ico|mjs|mp4|webm)$/i;

/**
 * The non-id siblings of `[id]` directly under `app/api/v1/communities/`
 * (measured 2026-09-29). The support-session path check ignores exactly these
 * and fails closed on any other segment that is not a community id; pinned by
 * `ordering-invariants.test.ts`, which compares this set to the directory.
 */
export const COMMUNITIES_API_NON_ID_SEGMENTS: ReadonlySet<string> = new Set([
  'claim-root',
  'delete',
  'designations',
  'dispute-root-claim',
  'my-rootless',
  'role-assignments',
  'transfer-root',
]);

/**
 * Query parameters through which a page or route selects a community on its
 * own, independently of `x-community-id` (measured 2026-09-29 by grepping
 * `apps/web/src` for every `searchParams` key read):
 *
 *   - `communityId` — ~20 pages (`app/mobile/**`, `(site-editor)/pm/website-editor`,
 *     `(site-preview)/pm/site-preview`, `pm/website`, …) read
 *     `Number(searchParams.communityId)` and call `requireCommunityMembership`
 *     with it. On a tenant SUBDOMAIN `resolveCommunityContext` takes the host
 *     and ignores this param, so the header says A while the page renders B.
 *   - `communityIds` — comma-separated list read by `/api/v1/pm/reports/*`
 *     (split on `,`, each `Number()`).
 *
 * Under a support session every value must be the session's community. The
 * parse is STRICTER than any consumer (digits only, then a positive safe
 * integer), so there is no spelling a consumer reads as another community that
 * this reads as the session's; anything else fails closed. `tenant` (a slug) is
 * deliberately absent: only `resolveCommunityContext` reads it, and whatever it
 * resolves to is the resolved tenant, which is already compared.
 */
export const SUPPORT_PINNED_COMMUNITY_QUERY_PARAMS: ReadonlyArray<{
  name: string;
  list: boolean;
}> = [
  { name: 'communityId', list: false },
  { name: 'communityIds', list: true },
];

function parseStrictCommunityId(raw: string): number | null {
  if (!/^[0-9]+$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Every community id the request's query names, or `unreadable` when any
 * occurrence of a pinned param (repeated keys included) does not parse.
 */
function readQueryCommunityIds(searchParams: URLSearchParams): {
  ids: number[];
  unreadable: boolean;
} {
  const ids: number[] = [];
  for (const { name, list } of SUPPORT_PINNED_COMMUNITY_QUERY_PARAMS) {
    for (const value of searchParams.getAll(name)) {
      for (const piece of list ? value.split(',') : [value]) {
        const parsed = parseStrictCommunityId(piece);
        if (parsed === null) return { ids: [], unreadable: true };
        ids.push(parsed);
      }
    }
  }
  return { ids, unreadable: false };
}

function shouldResolveTenant(pathname: string): boolean {
  if (TENANT_OPTIONAL_PATHS.has(pathname)) return false;
  return isProtectedPath(pathname);
}

function isApiPath(pathname: string): boolean {
  return pathname.startsWith(API_PATH_PREFIX);
}

export function shouldHideDevSurfaceInProduction(
  pathname: string,
  nodeEnv: string | undefined = process.env.NODE_ENV,
  pdfjsTestEnabled: string | undefined = process.env.PDFJS_TEST_ENABLED,
): boolean {
  if (nodeEnv !== 'production') {
    return false;
  }

  if (pathname === '/pdfjs-test' || pathname.startsWith('/pdfjs-test/')) {
    return pdfjsTestEnabled !== '1';
  }

  return (
    pathname === '/dev/site-preview' ||
    pathname === '/dev/login' ||
    pathname.startsWith('/dev/login/')
  );
}

function buildReturnTo(request: NextRequest): string {
  return `${request.nextUrl.pathname}${request.nextUrl.search}`;
}

/**
 * Parse a returnTo into the pathname + search to redirect to, or null when it
 * is unsafe. `isSafeReturnPath` (lib/utils/return-to.ts, shared with the login
 * and verify-email pages and /select-community) is the screen: one leading `/` not
 * followed by `/` or `\`, no control characters, and a parse whose normalised
 * pathname is not protocol-relative — `/.//evil.com` normalises to the PATH
 * `//evil.com`. Resolving against the request origin and requiring the SAME
 * origin back is kept as a second check, so a spelling the screen misses but
 * the URL parser reads as another host still cannot leave the site.
 */
function resolveSameOriginReturnTo(
  value: string | null,
  origin: string,
): { pathname: string; search: string } | null {
  if (!value || !isSafeReturnPath(value)) return null;
  let parsed: URL;
  try {
    parsed = new URL(value, origin);
  } catch {
    return null;
  }
  if (parsed.origin !== origin) return null;
  return { pathname: parsed.pathname, search: parsed.search };
}

function attachResponseCookies(source: NextResponse, target: NextResponse): void {
  for (const { name, value, ...options } of source.cookies.getAll()) {
    target.cookies.set(name, value, options);
  }
}

/**
 * Finalise a response: copy cookies from the Supabase session response,
 * stamp X-Request-ID, and apply security/CORS headers. [P4-56]
 */
function finaliseResponse(
  source: NextResponse,
  target: NextResponse,
  requestId: string,
  origin: string | null,
  isApi: boolean,
  isPreview: boolean = false,
): NextResponse {
  attachResponseCookies(source, target);
  target.headers.set('X-Request-ID', requestId);

  // CORS headers — only set when origin is in the allowlist
  const corsHeaders = buildCorsHeaders(origin);
  for (const [name, value] of Object.entries(corsHeaders)) {
    target.headers.set(name, value);
  }

  // Universal security headers (relaxed for admin preview iframes)
  const secHeaders = buildSecurityHeaders({ isPreview });
  for (const [name, value] of Object.entries(secHeaders)) {
    target.headers.set(name, value);
  }

  // CSP for page responses only (not JSON API responses)
  if (!isApi) {
    target.headers.set('Content-Security-Policy', buildCspHeader({ isPreview }));
  }

  return target;
}

// One message for both CSRF refusals; the code tells origin from referer.
const CSRF_REJECTED_MESSAGE =
  "We blocked this request because it didn't come from a PropertyPro page. Reload the page and try again.";

function notFoundResponse(
  request: NextRequest,
  source: NextResponse,
  requestId: string,
  origin: string | null,
  isPreview: boolean = false,
): NextResponse {
  const isApi = isApiPath(request.nextUrl.pathname);
  if (isApi) {
    const target = NextResponse.json(
      new NotFoundError(
        "We couldn't find this community. Check the web address, or open it again from your list of communities.",
      ).toJSON(),
      { status: 404 },
    );
    return finaliseResponse(source, target, requestId, origin, isApi, isPreview);
  }
  const redirectUrl = new URL('/select-community', getWebAppOriginFromEnv());
  redirectUrl.searchParams.set('reason', UNKNOWN_SUBDOMAIN_REASON);
  const target = NextResponse.redirect(redirectUrl, 307);
  return finaliseResponse(source, target, requestId, origin, false, isPreview);
}

function internalErrorResponse(
  request: NextRequest,
  source: NextResponse,
  requestId: string,
  origin: string | null,
  isPreview: boolean = false,
): NextResponse {
  const isApi = isApiPath(request.nextUrl.pathname);
  const target = isApi
    ? NextResponse.json(
        // Same code as withErrorHandler's unknown-error 500, so clients see one shape.
        new AppError(
          'Something went wrong on our end. Please try again in a moment.',
          500,
          'INTERNAL_ERROR',
        ).toJSON(),
        { status: 500 },
      )
    : new NextResponse('Internal Server Error', { status: 500 });
  return finaliseResponse(source, target, requestId, origin, isApi, isPreview);
}

function readTenantCache(slug: string): number | null | undefined {
  const entry = tenantCache.get(slug);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    tenantCache.delete(slug);
    return undefined;
  }
  return entry.communityId;
}

function writeTenantCache(slug: string, communityId: number | null): void {
  if (tenantCache.size >= TENANT_CACHE_MAX_ENTRIES) {
    const oldestKey = tenantCache.keys().next().value;
    if (oldestKey) {
      tenantCache.delete(oldestKey);
    }
  }

  tenantCache.set(slug, {
    communityId,
    expiresAt:
      Date.now() + TENANT_CACHE_TTL_MS,
  });
}

/**
 * Report a tenant-resolution failure that the caller then swallows.
 *
 * The public-site paths deliberately fall through on error rather than 500, so
 * a visitor gets a page instead of a stack trace. That is the right call for
 * availability and the wrong one for observability: with no community headers
 * the renderer falls back to "Community not found." behind an HTTP 200, which
 * is indistinguishable from a healthy site to `deploy.yml`'s `/auth/login`
 * smoke test and to every uptime monitor. That combination is precisely why
 * the original outage went unnoticed.
 *
 * Resolution now depends on the migration-0045 RPCs, which adds two new ways
 * to throw that did not exist when it read the table directly: the function
 * missing (a database restored without 0045), or `EXECUTE` revoked from `anon`
 * — and 0045's own header records that Supabase advisor lints 0028/0029 flag
 * these functions and recommend exactly that revoke. If someone acts on the
 * lint, this is the signal that says so.
 *
 * Cardinality: fixed event name, variable parts in `extra`.
 */
function reportTenantResolutionFailure(
  source: 'host_subdomain' | 'custom_domain',
  host: string | null,
  error: unknown,
): void {
  captureMessage('tenant_resolution_failed', {
    level: 'error',
    extra: {
      source,
      host,
      reason: error instanceof Error ? error.message : String(error),
    },
  });
}

/**
 * Resolve a tenant host to a community id.
 *
 * Goes through the `pp_public_community_id_by_slug` RPC (migration 0045), NOT
 * a direct read of `communities`.
 *
 * This client is built with the ANON key, so an unauthenticated visitor runs as
 * `anon`. `communities.pp_communities_select` requires
 * `pp_rls_has_community_membership(id)`, whose body begins
 * `WHEN auth.uid() IS NULL THEN false` — so the direct read this replaced
 * matched zero rows for every anonymous request. `x-community-id` was never
 * set and every community's public site rendered "Community not found." behind
 * an HTTP 200.
 *
 * It looked fine to anyone testing because an authenticated member DOES pass
 * the membership check; the only visitor who saw the failure was the anonymous
 * public, which is the entire audience of a §718.111(12)(g) transparency page.
 *
 * The RPC is SECURITY DEFINER and returns only a bigint, so RLS on
 * `communities` stays exactly as it was — see 0045 for why an anon SELECT
 * policy would have been the wrong fix.
 */
async function findCommunityIdBySlug(
  supabase: Awaited<ReturnType<typeof createMiddlewareClient>>['supabase'],
  slug: string,
): Promise<number | null> {
  const cached = readTenantCache(slug);
  if (cached !== undefined) {
    return cached;
  }

  const { data, error } = await supabase.rpc('pp_public_community_id_by_slug', {
    p_slug: slug,
  });

  if (error) {
    throw new Error(error.message);
  }

  const communityId = typeof data === 'number' && Number.isInteger(data) ? data : null;

  writeTenantCache(slug, communityId);
  return communityId;
}

async function findCommunityIdByCustomDomain(
  supabase: Awaited<ReturnType<typeof createMiddlewareClient>>['supabase'],
  host: string,
): Promise<number | null> {
  const key = `cd:${host}`;
  const cached = readTenantCache(key);
  if (cached !== undefined && cached !== null) return cached; // positive-only
  // Same anon/RLS problem as findCommunityIdBySlug — a custom-domain visitor is
  // no more authenticated than a subdomain one. See migration 0045.
  const { data, error } = await supabase.rpc('pp_public_community_id_by_domain', {
    p_host: host,
  });
  if (error) throw new Error(error.message);
  const id = typeof data === 'number' && Number.isInteger(data) ? data : null;
  if (id !== null) writeTenantCache(key, id);
  return id;
}

function sanitizeForwardedHeaders(request: NextRequest, requestId: string): Headers {
  const headers = new Headers(request.headers);
  for (const header of FORWARDED_AUTH_HEADERS) {
    headers.delete(header);
  }
  headers.set('x-request-id', requestId);
  return headers;
}

function stampForwardedUserHeaders(
  forwardedHeaders: Headers,
  user: {
    id: string;
    email?: string | null;
    phone?: string | null;
    user_metadata?: { full_name?: unknown } | null;
  } | null,
): void {
  if (!user) {
    return;
  }

  forwardedHeaders.set(USER_ID_HEADER, user.id);

  const email = normalizeForwardedHeaderValue(user.email);
  if (email) {
    forwardedHeaders.set(USER_EMAIL_HEADER, email);
  }

  const phone = normalizeForwardedHeaderValue(user.phone);
  if (phone) {
    forwardedHeaders.set(USER_PHONE_HEADER, phone);
  }

  const fullName = normalizeForwardedHeaderValue(
    typeof user.user_metadata?.full_name === 'string'
      ? user.user_metadata.full_name
      : null,
  );
  if (fullName) {
    forwardedHeaders.set(USER_FULL_NAME_HEADER, fullName);
  }
}

/**
 * NOTE: pnpm may resolve separate `next` virtual packages for the web app
 * and the db package (due to differing optional peers from @sentry/nextjs).
 * The NextRequest/NextResponse types are structurally identical at runtime,
 * but TypeScript sees them as distinct nominal types because of private
 * symbols like [INTERNALS]. We cast through `unknown` at the boundary.
 */
export async function middleware(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;

  if (shouldHideDevSurfaceInProduction(pathname)) {
    return NextResponse.rewrite(new URL('/404', request.url));
  }

  // Static-asset fast path. The matcher below used to EXCLUDE every path ending
  // in an image/.mjs extension, so middleware never ran for them — including
  // page URLs such as `/help/<category>/<slug>.png`, which Next still routes to
  // a dynamic page. Middleware is the only place inbound x-user-* /
  // x-community-id / x-support-* headers are stripped, and the page helpers
  // (lib/request/page-auth-context.ts) trust them, so a cookie-less request with
  // a forged `x-user-id` rendered authenticated pages as that user. Now those
  // paths reach middleware, and this exit strips the forwarded auth headers and
  // passes through with no session work — real assets are served unchanged, and
  // a page reached this way renders unauthenticated, still carrying the
  // security headers (X-Frame-Options, CSP) that finaliseResponse applies on
  // the main path. `/api/` is excluded — deliberately the whole prefix, not
  // isApiPath()'s `/api/v1` — because no API route is a static asset and the
  // fast path would skip rate limiting. Placement is load-bearing: below the
  // custom-domain rewrite, `/marketing/*.webp` on a custom domain would be
  // rewritten into `/public-site/...` and break. X-Frame-Options is always
  // DENY here (no isPreview): no admin-preview URL ends in an image extension.
  if (!pathname.startsWith('/api/') && STATIC_ASSET_PATH.test(pathname)) {
    const requestId = request.headers.get('x-request-id') || crypto.randomUUID();
    const response = NextResponse.next({
      request: { headers: sanitizeForwardedHeaders(request, requestId) },
    });
    response.headers.set('X-Request-ID', requestId);
    for (const [name, value] of Object.entries(buildSecurityHeaders())) {
      response.headers.set(name, value);
    }
    response.headers.set('Content-Security-Policy', buildCspHeader());
    return response;
  }

  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? 'getpropertypro.com';
  const pathPublic = parsePathBasedPublicRoute(pathname);
  if (pathPublic && isApexHost(request.headers.get('host'), rootDomain)) {
    return NextResponse.redirect(buildCommunityUrl(pathPublic.slug, pathPublic.path), 308);
  }

  // Collapse the signup funnel onto one hostname. 307 rather than 308: browsers
  // cache a permanent redirect hard, and which host is canonical is a decision
  // we may revisit. `search` must be carried — `signupRequestId` lives there,
  // and losing it drops the user onto the missing-session screen.
  if (shouldCanonicaliseSignupHost(pathname, request.headers.get('host'), rootDomain)) {
    const canonical = new URL(
      `${pathname}${request.nextUrl.search}`,
      getWebAppOriginFromEnv(),
    );
    return NextResponse.redirect(canonical, 307);
  }

  const origin = request.headers.get('origin');
  const isApi = isApiPath(pathname);
  const isPreviewRequest = request.nextUrl.searchParams.get('preview') === 'true';

  // --- CORS preflight — handle before heavier processing [P4-56] ---
  // OPTIONS requests from browsers trigger preflight checks. Allowed origins
  // receive CORS headers; all others receive 403 so browsers block the request.
  if (request.method === 'OPTIONS' && isApi) {
    if (origin && isAllowedOrigin(origin)) {
      const preflightHeaders = buildCorsHeaders(origin);
      const preflightResponse = new NextResponse(null, { status: 204 });
      for (const [name, value] of Object.entries(preflightHeaders)) {
        preflightResponse.headers.set(name, value);
      }
      return preflightResponse;
    }
    return new NextResponse(null, { status: 403 });
  }

  // ── CSRF Origin/Referer enforcement for state-changing API routes ──
  const method = request.method.toUpperCase();
  if (
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) &&
    pathname.startsWith('/api/v1/') &&
    !isTokenAuthenticatedApiRoute(request)
  ) {
    const origin = request.headers.get('origin');
    const referer = request.headers.get('referer');
    if (origin && !isAllowedOrigin(origin)) {
      return NextResponse.json(
        new ForbiddenError(CSRF_REJECTED_MESSAGE, 'INVALID_ORIGIN').toJSON(),
        { status: 403 },
      );
    }
    if (!origin && referer && !isAllowedReferer(referer)) {
      return NextResponse.json(
        new ForbiddenError(CSRF_REJECTED_MESSAGE, 'INVALID_REFERER').toJSON(),
        { status: 403 },
      );
    }
  }

  // Refresh Supabase session (reads + writes cookies)
  const authStartedAt = performance.now();
  const {
    supabase,
    response,
    user: middlewareUser,
    authChecked,
  } = await createMiddlewareClient(
    request as unknown as Parameters<typeof createMiddlewareClient>[0],
  );
  if (process.env.MIDDLEWARE_TIMING === '1') {
    console.log(
      `[mw-auth] ${(performance.now() - authStartedAt).toFixed(1)}ms authChecked=${authChecked} ${pathname}`,
    );
  }
  const requestId = request.headers.get('x-request-id') || crypto.randomUUID();
  const forwardedHeaders = sanitizeForwardedHeaders(request, requestId);

  /**
   * Whether this request may see UNPUBLISHED site content [11b-2].
   *
   * `?preview=true` is visitor-controlled — it is a query string, nothing more.
   * `x-preview` records that a signed-in visitor ASKED for drafts; it is not
   * permission to see them. This stamp only keeps anonymous requests out
   * cheaply. Whether this user may see this community's drafts needs a
   * membership read, which middleware must not do on every request, so the
   * public-site renderer decides it in `canPreviewDrafts`
   * (`lib/site/can-preview-drafts.ts`): the community's managers only. A
   * signed preview token is the right long-term fix and belongs with the
   * editor's share-a-preview feature, not here.
   */
  const draftPreviewRequested = isPreviewRequest && middlewareUser != null;

  // --- Rate limiting (Phase 1: unauthenticated routes) [P2-42] ---
  // IP-keyed tiers, checked before doing heavier work.
  //
  // `esign-sign` is included deliberately: it was in the category table and the
  // key builder but in NEITHER call site, so the unauthenticated signing
  // endpoint — the one its own tier comment calls "a high-value abuse target" —
  // was not throttled at all.
  //
  // `page` is deliberately ABSENT: authenticated HTML navigations are no longer
  // IP-throttled (see the `page` tier in rate-limit-config.ts).
  const routeCategory = classifyRoute(pathname, request.method);
  if (
    routeCategory === 'auth' ||
    routeCategory === 'public' ||
    routeCategory === 'esign-sign' ||
    routeCategory === 'esign-sign-read'
  ) {
    const rateLimitResult = await checkRateLimit(request, null);
    if (rateLimitResult && !rateLimitResult.allowed) {
      // The signing path carries the link's credential, so only the category
      // is logged for those routes.
      console.warn(
        routeCategory === 'esign-sign' || routeCategory === 'esign-sign-read'
          ? `[rate-limit] 429 for ${routeCategory} route from IP (key omitted)`
          : `[rate-limit] 429 for ${routeCategory} route ${pathname} from IP (key omitted)`,
      );
      return finaliseResponse(
        response as unknown as NextResponse,
        rateLimitedResponse(rateLimitResult, requestId, request) as unknown as NextResponse,
        requestId,
        origin,
        isApi,
        isPreviewRequest,
      );
    }
  }

  // Tenant resolution for protected routes occurs before auth checks.
  // This prevents exposing auth state on invalid tenant requests.
  if (shouldResolveTenant(pathname)) {
    const tenantContext = resolveCommunityContext({
      searchParams: request.nextUrl.searchParams,
      host: request.headers.get('host'),
      // `foreignHost()` needs this to classify a non-root host as
      // 'custom_domain'. Without it a foreign host fell through to the
      // subdomain path and its FIRST LABEL was read as a PropertyPro slug —
      // so `sunset-condos.example.com/dashboard` resolved the real
      // `sunset-condos` community and forwarded its x-community-id from a host
      // we do not control. Membership checks downstream still gated the data,
      // but tenant context must not be resolvable off a foreign host at all.
      //
      // Per design decision D4 a custom domain serves the public `/` site
      // ONLY — residents authenticate on the subdomain — so there is
      // deliberately no custom-domain resolution here. 'custom_domain' carries
      // null communityId AND null tenantSlug, so every branch below is skipped
      // and the request falls through to the missing-tenant redirect. See
      // docs/superpowers/specs/2026-06-03-custom-domain-support-design.md
      // (D4, and "Out of scope: Custom domain on /auth/* and /dashboard").
      rootDomain,
    });

    if (tenantContext.isReservedSubdomain) {
      // Reserved subdomains (www, admin, pm, etc.) are NOT tenant slugs.
      // Skip tenant resolution — proceed without community context.
      // Routes that need tenant context will handle the missing header themselves.
    } else if (tenantContext.communityId) {
      // Forward community ID from query param so layouts can read it from headers
      forwardedHeaders.set(COMMUNITY_ID_HEADER, String(tenantContext.communityId));
      forwardedHeaders.set(TENANT_SOURCE_HEADER, tenantContext.source);
    } else if (tenantContext.tenantSlug) {
      try {
        const communityId = await findCommunityIdBySlug(supabase, tenantContext.tenantSlug);
        if (communityId == null) {
          return notFoundResponse(request, response as unknown as NextResponse, requestId, origin, isPreviewRequest);
        }
        forwardedHeaders.set(COMMUNITY_ID_HEADER, String(communityId));
        forwardedHeaders.set(TENANT_SLUG_HEADER, tenantContext.tenantSlug);
        forwardedHeaders.set(TENANT_SOURCE_HEADER, tenantContext.source);
      } catch {
        return internalErrorResponse(request, response as unknown as NextResponse, requestId, origin, isPreviewRequest);
      }
    }

    // Fallback: extract community ID from /communities/[id]/... URL path.
    // Pages under this route receive the ID via params, but the shell layout
    // reads it from the x-community-id header. Without this, the notification
    // bell and other shell features show as disabled on these pages.
    if (!forwardedHeaders.has(COMMUNITY_ID_HEADER)) {
      const pathCommunityMatch = /^\/communities\/(\d+)/.exec(pathname);
      if (pathCommunityMatch?.[1]) {
        forwardedHeaders.set(COMMUNITY_ID_HEADER, pathCommunityMatch[1]);
        forwardedHeaders.set(TENANT_SOURCE_HEADER, 'path_segment');
      }
    }
  }

  // --- Mobile preview bypass (demo iframe) ---
  // Skip auth for the /mobile root in preview mode so the admin-app iframe
  // (different origin) can render the published template without cookies.
  // Sub-routes (/mobile/announcements, etc.) remain fully protected.
  if (pathname === '/mobile' && isPreviewRequest) {
    forwardedHeaders.set('x-preview', 'true');
    const previewResp = NextResponse.next({ request: { headers: forwardedHeaders } });
    return finaliseResponse(
      response as unknown as NextResponse,
      previewResp,
      requestId,
      origin,
      isApi,
      true,
    );
  }

  // --- Host precedence: verified custom domains are public end to end [11b-0] ---
  //
  // This sits ABOVE the protected-path check on purpose, and it is the only
  // place host resolution is allowed to outrank it.
  //
  // A verified custom domain serves the community's public website and nothing
  // else (design decision D4 — residents authenticate on the subdomain). So a
  // request there for `/documents` is a request for a PAGE named Documents, not
  // for the app's document library. Without this, `isProtectedPath` catches it
  // first and redirects to login, and the public site can never own more than
  // one URL.
  //
  // Deliberately NOT extended to community subdomains. A subdomain serves the
  // authenticated app as well as the public root — `community-tenant-host-
  // precedence.spec.ts` loads `/dashboard` on one and expects the dashboard —
  // so granting host precedence there would route every resident's app to the
  // public renderer. On a subdomain the app route wins and public page slugs are
  // reserved against it (`isReservedPublicSlug`).
  //
  // The safety property this must never break: on the APP host, nothing here
  // applies, because `custom_domain` is only ever the source for a host that is
  // neither the root domain nor one of its subdomains.
  if (isPublicSitePath(pathname)) {
    const hostContext = resolveCommunityContext({
      searchParams: request.nextUrl.searchParams,
      host: request.headers.get('host'),
      rootDomain,
    });

    if (hostContext.source === 'custom_domain' && hostContext.customDomainHost) {
      try {
        const communityId = await findCommunityIdByCustomDomain(
          supabase,
          hostContext.customDomainHost,
        );
        if (communityId != null) {
          forwardedHeaders.set(COMMUNITY_ID_HEADER, String(communityId));
          forwardedHeaders.set(TENANT_SOURCE_HEADER, 'custom_domain');
          // Gated on a session, not on the query param alone — see
          // `draftPreviewRequested`. An anonymous `?preview=true` gets the
          // published site, which is what D7 promises.
          if (draftPreviewRequested) {
            forwardedHeaders.set('x-preview', 'true');
          }

          const firstSegment = pathname.split('/').filter(Boolean)[0];

          // Metadata routes own themselves [11b-2 / D12+D14]. `isPublicSitePath`
          // says yes to `/sitemap.xml`, so before this the custom domain
          // rewrote both metadata routes into the public-site renderer and
          // served a 404 for each — on the one host where a per-page sitemap
          // actually matters. They need the tenant headers, though, which is
          // why they fall THROUGH (carrying `forwardedHeaders` to the final
          // `NextResponse.next`) rather than being excluded outright.
          if (firstSegment !== undefined && METADATA_FIRST_SEGMENTS.has(firstSegment)) {
            // fall through — no rewrite, headers already stamped
          } else {
            // A path-public suffix with a host-native renderer goes to that
            // renderer, not to the public-site one [11b-2 / D13]. Previously
            // this block pre-empted the `/transparency` → `/public-transparency`
            // branch further down, which itself refuses `custom_domain`, so
            // `/transparency` 404'd on every custom domain.
            const hostNative =
              firstSegment !== undefined
                ? HOST_NATIVE_PUBLIC_SUFFIX_ROUTES[firstSegment]
                : undefined;

            // Otherwise preserve the path. The renderer is a catch-all, so `/`
            // and `/anything` both reach it and it decides what exists.
            const siteUrl = request.nextUrl.clone();
            siteUrl.pathname =
              hostNative ?? `/public-site${pathname === '/' ? '' : pathname}`;
            return finaliseResponse(
              response as unknown as NextResponse,
              NextResponse.rewrite(siteUrl, { request: { headers: forwardedHeaders } }),
              requestId,
              origin,
              isApi,
              isPreviewRequest,
            );
          }
        }
        // Unknown/unverified custom host: fall through to default handling.
      } catch (error) {
        // Non-fatal, but reported — a silent throw here is how the original
        // tenant-resolution outage stayed invisible behind an HTTP 200.
        reportTenantResolutionFailure('custom_domain', hostContext.customDomainHost, error);
      }
    }
  }

  // --- Sign-in from a verified custom domain moves to the app's host (L-4) ---
  //
  // The public site's sign-in links are relative (`/auth/login`), so on a custom
  // domain they open the login page on the association's own host, where no
  // session can be made: in production the auth cookie is written for
  // `NEXT_PUBLIC_COOKIE_DOMAIN` (`.getpropertypro.com`), and a browser drops a
  // cookie set for a domain the page is not on. Owners could not reach the
  // owners-only section from a custom-domain site (audit 2026-11-05, L-4).
  //
  // So `/auth/*` on a VERIFIED custom domain goes to the same path on the web
  // app origin, with `?communityId=` so the login page carries the community's
  // name and colours (the auth block below reads it there). GET and HEAD only:
  // a link is a GET, and a 307 would replay a POST across origins. A host that
  // is not a verified custom domain (an unknown domain, a preview deployment)
  // resolves no community and is left alone.
  if (
    (pathname === AUTH_PATH_PREFIX || pathname.startsWith(`${AUTH_PATH_PREFIX}/`)) &&
    (request.method === 'GET' || request.method === 'HEAD')
  ) {
    const authHost = resolveCommunityContext({
      searchParams: request.nextUrl.searchParams,
      host: request.headers.get('host'),
      rootDomain,
    });
    if (authHost.source === 'custom_domain' && authHost.customDomainHost) {
      try {
        const communityId = await findCommunityIdByCustomDomain(supabase, authHost.customDomainHost);
        if (communityId != null) {
          const target = new URL(`${pathname}${request.nextUrl.search}`, getWebAppOriginFromEnv());
          target.searchParams.set('communityId', String(communityId));
          return finaliseResponse(
            response as unknown as NextResponse,
            NextResponse.redirect(target, 307),
            requestId,
            origin,
            isApi,
            isPreviewRequest,
          );
        }
      } catch (error) {
        reportTenantResolutionFailure('custom_domain', authHost.customDomainHost, error);
      }
    }
  }

  // --- Community subdomain: public website vs authenticated app [11b-2] ---
  //
  // A subdomain serves BOTH surfaces, so this is the fork between them — and it
  // sits ABOVE `isProtectedPath` on purpose (D2). Below it, `isProtectedPath`'s
  // *prefix* match silently swallows any slug that merely begins with a
  // protected string (`documents-2024` → `/documents`), and the fork becomes
  // invisible to the reserved-slug validator the editor already runs at write
  // time. Above it, one function — `classifySubdomainPath` — decides, and
  // `isReservedPublicSlug` (derived from `PROTECTED_PATH_PREFIXES`) is the same
  // predicate on both sides.
  //
  // The app always wins a reserved slug: `/dashboard` on a subdomain is the
  // resident's dashboard, never a page named Dashboard.
  // `community-tenant-host-precedence.spec.ts` asserts exactly that against a
  // real subdomain.
  //
  // Custom domains are handled entirely by the host-precedence block above,
  // which runs for every path; a 'custom_domain' source that reached here is
  // unresolved or inactive and must fall through to default handling rather
  // than render a community-less public site on a foreign host.
  const publicHostContext = resolveCommunityContext({
    searchParams: request.nextUrl.searchParams,
    host: request.headers.get('host'),
    rootDomain,
  });

  const hasPublicHostCommunityContext =
    publicHostContext.source !== 'none' &&
    publicHostContext.source !== 'custom_domain' &&
    !publicHostContext.isReservedSubdomain;

  if (hasPublicHostCommunityContext) {
    // Path-preserving public routing is a HOST property, so it applies only to
    // a real community subdomain. `?communityId=`/`?tenant=` on some other host
    // still gets the historical `/` behaviour and nothing more — widening it
    // would let a query param turn an app host's URLs into public pages.
    const pathKind =
      pathname === '/'
        ? ('site-root' as const)
        : publicHostContext.source === 'host_subdomain'
          ? classifySubdomainPath(pathname)
          : ('app' as const);

    if (pathKind !== 'app') {
      if (publicHostContext.communityId) {
        forwardedHeaders.set(COMMUNITY_ID_HEADER, String(publicHostContext.communityId));
        forwardedHeaders.set(TENANT_SOURCE_HEADER, publicHostContext.source);
      } else if (publicHostContext.tenantSlug) {
        try {
          const communityId = await findCommunityIdBySlug(
            supabase,
            publicHostContext.tenantSlug,
          );
          if (communityId != null) {
            forwardedHeaders.set(COMMUNITY_ID_HEADER, String(communityId));
            forwardedHeaders.set(TENANT_SLUG_HEADER, publicHostContext.tenantSlug);
            forwardedHeaders.set(TENANT_SOURCE_HEADER, publicHostContext.source);
          }
        } catch (error) {
          // Non-fatal for the public site — continue without community headers
          // so a visitor gets a page rather than a 500. But REPORT it first:
          // swallowing this silently is exactly how the original outage lasted
          // as long as it did. Without the community headers the renderer
          // falls back to "Community not found." behind an HTTP 200, which
          // deploy.yml's /auth/login smoke test and every uptime monitor read
          // as healthy. The protected path does not need this — it returns a
          // loud internalErrorResponse for the same throw.
          reportTenantResolutionFailure('host_subdomain', publicHostContext.tenantSlug, error);
        }
      }

      // `sitemap.xml` / `robots.txt` need the tenant headers but must reach
      // their own handlers, so they fall through with the headers stamped
      // (D14). Before this, `x-community-id` was never set for them on a
      // subdomain, which made sitemap.ts's search-indexing opt-out and its
      // per-document URLs dead code in production.
      if (pathKind !== 'metadata') {
        // The public site is served to EVERYONE, signed in or not [11b-0].
        //
        // This used to redirect an authenticated visitor to /dashboard, which
        // was tolerable while the public site was a single page but is not once
        // it has real URLs: a resident following a link to their community's
        // own website would land on the app dashboard instead of the page they
        // were sent, and every shared public link would be broken for exactly
        // the people most likely to share it. Managers also had to append
        // `?preview=true` to look at their own live site.
        //
        // Reaching the app from here is one click on the site's own header;
        // being unable to see a public page you are logged in to is not
        // recoverable.

        // Forward x-preview=true so the renderer can switch to draft reads
        // (PR #8c). NOT the /mobile pattern above: that one is deliberately
        // cookie-less because it renders a published demo template, whereas
        // this one exposes unpublished pages and blocks, so it is gated on a
        // session — see `draftPreviewRequested`. The user rides along because
        // the renderer, not middleware, decides whether they may see drafts.
        if (draftPreviewRequested) {
          forwardedHeaders.set('x-preview', 'true');
          stampForwardedUserHeaders(forwardedHeaders, middlewareUser);
        }
        const siteUrl = request.nextUrl.clone();
        siteUrl.pathname = pathKind === 'site-root' ? '/public-site' : `/public-site${pathname}`;
        return finaliseResponse(
          response as unknown as NextResponse,
          NextResponse.rewrite(siteUrl, { request: { headers: forwardedHeaders } }),
          requestId,
          origin,
          isApi,
          isPreviewRequest,
        );
      }
    }
  }

  // Only enforce auth checks on protected paths
  if (isProtectedPath(pathname)) {
    const isTokenAuthRoute = isTokenAuthenticatedApiRoute(request);
    const user = middlewareUser;

    stampForwardedUserHeaders(forwardedHeaders, user);

    // --- Rate limiting (Phase 2: authenticated API routes) [P2-42] ---
    // For read/write API routes, check rate limit by user ID (or IP fallback).
    if (
      isApiPath(pathname) &&
      (routeCategory === 'read' || routeCategory === 'write')
    ) {
      const rateLimitResult = await checkRateLimit(request, user?.id ?? null);
      if (rateLimitResult && !rateLimitResult.allowed) {
        // Token-authenticated routes carry their credential in the path.
        console.warn(
          isTokenAuthRoute
            ? `[rate-limit] 429 for ${routeCategory} token route (user: ${user?.id ?? 'anonymous'})`
            : `[rate-limit] 429 for ${routeCategory} route ${pathname} (user: ${user?.id ?? 'anonymous'})`,
        );
        return finaliseResponse(
          response as unknown as NextResponse,
          rateLimitedResponse(rateLimitResult, requestId, request) as unknown as NextResponse,
          requestId,
          origin,
          isApi,
          isPreviewRequest,
        );
      }
    }

    if (!user && !isTokenAuthRoute) {
      if (isApiPath(pathname)) {
        return finaliseResponse(
          response as unknown as NextResponse,
          // The route envelope, so requestJson callers show this message, not "Request failed".
          NextResponse.json(
            new UnauthorizedError('Your session has ended. Sign in again to continue.').toJSON(),
            { status: 401 },
          ),
          requestId,
          origin,
          isApi,
          isPreviewRequest,
        );
      }

      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = '/auth/login';
      loginUrl.searchParams.set('returnTo', buildReturnTo(request));
      return finaliseResponse(
        response as unknown as NextResponse,
        NextResponse.redirect(loginUrl),
        requestId,
        origin,
        isApi,
        isPreviewRequest,
      );
    }

    if (user && !isTokenAuthRoute && !user.emailVerified && pathname !== VERIFY_EMAIL_PATH) {
      if (isApiPath(pathname)) {
        return finaliseResponse(
          response as unknown as NextResponse,
          NextResponse.json(
            new ForbiddenError(
              'Verify your email address to continue. Check your inbox for the link we sent.',
              'EMAIL_VERIFICATION_REQUIRED',
            ).toJSON(),
            { status: 403 },
          ),
          requestId,
          origin,
          isApi,
          isPreviewRequest,
        );
      }

      const verifyUrl = request.nextUrl.clone();
      verifyUrl.pathname = VERIFY_EMAIL_PATH;
      verifyUrl.searchParams.set('returnTo', buildReturnTo(request));
      return finaliseResponse(
        response as unknown as NextResponse,
        NextResponse.redirect(verifyUrl),
        requestId,
        origin,
        isApi,
        isPreviewRequest,
      );
    }

    if (user && !isApiPath(pathname) && pathname === '/pm/dashboard/communities/new') {
      const communitiesUrl = request.nextUrl.clone();
      communitiesUrl.pathname = '/pm/dashboard/communities';
      communitiesUrl.search = '';
      return finaliseResponse(
        response as unknown as NextResponse,
        NextResponse.redirect(communitiesUrl),
        requestId,
        origin,
        isApi,
        isPreviewRequest,
      );
    }

    // Missing-tenant redirect: an authenticated user landed on a protected
    // page without any community context (e.g. www.getpropertypro.com/settings,
    // or apex/dashboard with no ?communityId=). Without a forwarded
    // x-community-id header, the app shell renders with community=null and
    // every sidebar tab is unclickable. Bounce to /select-community, which
    // auto-redirects single-community users back to their dashboard.
    //
    // Carve-outs:
    //   - TENANT_OPTIONAL_PATHS — the cross-tenant pages, which by definition
    //     have no tenant to be missing. Shared with shouldResolveTenant so the
    //     two layers cannot disagree; see that declaration for why each is
    //     listed and what a one-sided entry costs.
    //   - /pm/* — the PM portfolio is a cross-community view that doesn't
    //     need a single tenant in scope
    //   - API routes — clients shouldn't follow redirects; existing handlers
    //     already throw ValidationError("communityId query parameter is required")
    if (
      user &&
      !isApiPath(pathname) &&
      !forwardedHeaders.has(COMMUNITY_ID_HEADER) &&
      !TENANT_OPTIONAL_PATHS.has(pathname) &&
      !pathname.startsWith('/pm/')
    ) {
      const selectUrl = request.nextUrl.clone();
      selectUrl.pathname = '/select-community';
      selectUrl.search = '';
      selectUrl.searchParams.set('returnTo', buildReturnTo(request));
      return finaliseResponse(
        response as unknown as NextResponse,
        NextResponse.redirect(selectUrl),
        requestId,
        origin,
        isApi,
        isPreviewRequest,
      );
    }
  }

  // --- Host-native public transparency [Wave 2] ---
  // When a community subdomain requests '/transparency', rewrite to the
  // internal public-transparency renderer with tenant headers injected.
  if (shouldRewriteHostTransparency(pathname)) {
    const tenantContext = resolveCommunityContext({
      searchParams: request.nextUrl.searchParams,
      host: request.headers.get('host'),
      rootDomain,
    });

    const hasCommunityContext =
      tenantContext.source !== 'none' &&
      tenantContext.source !== 'custom_domain' &&
      !tenantContext.isReservedSubdomain;

    if (hasCommunityContext) {
      if (tenantContext.communityId) {
        forwardedHeaders.set(COMMUNITY_ID_HEADER, String(tenantContext.communityId));
        forwardedHeaders.set(TENANT_SOURCE_HEADER, tenantContext.source);
      } else if (tenantContext.tenantSlug) {
        forwardedHeaders.set(TENANT_SLUG_HEADER, tenantContext.tenantSlug);
        try {
          const communityId = await findCommunityIdBySlug(supabase, tenantContext.tenantSlug);
          if (communityId != null) {
            forwardedHeaders.set(COMMUNITY_ID_HEADER, String(communityId));
            forwardedHeaders.set(TENANT_SOURCE_HEADER, tenantContext.source);
          }
        } catch {
          // Non-fatal — public-transparency resolves slug server-side when RLS blocks anon lookup
        }
      }

      const transparencyUrl = request.nextUrl.clone();
      transparencyUrl.pathname = '/public-transparency';
      const transparencyResponse = NextResponse.rewrite(transparencyUrl, {
        request: { headers: forwardedHeaders },
      });
      return finaliseResponse(
        response as unknown as NextResponse,
        transparencyResponse,
        requestId,
        origin,
        isApi,
        isPreviewRequest,
      );
    }
  }

  // --- Tenant resolution for auth pages (branded login) ---
  // When a community subdomain serves an auth page (e.g. sunset-condos.getpropertypro.com/auth/login),
  // inject x-community-id so the page can display community branding.
  // Non-blocking: unknown subdomains silently fall through to generic login.
  if (pathname.startsWith(AUTH_PATH_PREFIX)) {
    const authTenantContext = resolveCommunityContext({
      searchParams: request.nextUrl.searchParams,
      host: request.headers.get('host'),
      // Same reason as the protected-route call site: without this, a foreign
      // host's first label is read as a PropertyPro slug, so
      // `sunset-condos.example.com/auth/login` would render the real
      // `sunset-condos` community's branding on a host we do not control.
      // Branded auth on a custom domain is an explicit non-goal (D4), and a
      // foreign host never carries a PropertyPro session, so 'custom_domain'
      // is intentionally left to fall through to generic login.
      rootDomain,
    });

    if (!authTenantContext.isReservedSubdomain && authTenantContext.source !== 'none') {
      if (authTenantContext.communityId) {
        forwardedHeaders.set(COMMUNITY_ID_HEADER, String(authTenantContext.communityId));
        forwardedHeaders.set(TENANT_SOURCE_HEADER, authTenantContext.source);
      } else if (authTenantContext.tenantSlug) {
        try {
          const communityId = await findCommunityIdBySlug(supabase, authTenantContext.tenantSlug);
          if (communityId != null) {
            forwardedHeaders.set(COMMUNITY_ID_HEADER, String(communityId));
            forwardedHeaders.set(TENANT_SLUG_HEADER, authTenantContext.tenantSlug);
            forwardedHeaders.set(TENANT_SOURCE_HEADER, authTenantContext.source);
          }
          // If communityId is null (unknown slug): silently continue — no 404
        } catch {
          // Non-fatal for auth pages — continue without community headers
        }
      }
    }
  }

  // Redirect already-authenticated users away from auth pages. Exclusions:
  // - verify-email: users arrive here precisely because they have an
  //   unconfirmed session.
  // - reset-password: users arrive here with a live Supabase recovery
  //   session (PKCE code exchange on page load). Redirecting would intercept
  //   the password-update Server Action POST before `supabase.auth.updateUser()`
  //   can run, silently failing the reset.
  if (
    pathname.startsWith(AUTH_PATH_PREFIX) &&
    pathname !== VERIFY_EMAIL_PATH &&
    pathname !== RESET_PASSWORD_PATH
  ) {
    const user = middlewareUser;

    if (user) {
      if (!user.emailVerified) {
        const verifyUrl = request.nextUrl.clone();
        verifyUrl.pathname = VERIFY_EMAIL_PATH;
        // Forward only a returnTo that passes the same screen as the verified
        // branch below. The old `startsWith('/') && !startsWith('//')` check
        // let `/\evil.com` and `/.//evil.com` through to the verify page.
        const returnTo = request.nextUrl.searchParams.get('returnTo');
        if (returnTo && resolveSameOriginReturnTo(returnTo, request.nextUrl.origin)) {
          verifyUrl.searchParams.set('returnTo', returnTo);
        } else {
          verifyUrl.searchParams.delete('returnTo');
        }
        return finaliseResponse(
          response as unknown as NextResponse,
          NextResponse.redirect(verifyUrl),
          requestId,
          origin,
          isApi,
          isPreviewRequest,
        );
      }

      const destination = request.nextUrl.clone();
      const hasTenantContext = forwardedHeaders.has(COMMUNITY_ID_HEADER);
      const fallback = hasTenantContext ? '/dashboard' : '/select-community';
      const returnTarget = resolveSameOriginReturnTo(
        request.nextUrl.searchParams.get('returnTo'),
        request.nextUrl.origin,
      );
      if (returnTarget) {
        // The returnTo's own query (`/documents?communityId=5`) is part of the
        // destination. Assigning the whole string to `pathname` encoded its `?`
        // as `%3F`, so the query was lost and the path 404'd.
        destination.pathname = returnTarget.pathname;
        destination.search = returnTarget.search;
      } else {
        destination.pathname = fallback;
        destination.searchParams.delete('returnTo');
      }
      return finaliseResponse(
        response as unknown as NextResponse,
        NextResponse.redirect(destination),
        requestId,
        origin,
        isApi,
        isPreviewRequest,
      );
    }
  }

  // --- Support impersonation detection [Task 9] ---
  // If a support session cookie is present, validate it and enforce read-only mode.
  // Invalid/expired cookies are cleared. Valid sessions inject headers for downstream use.
  const supportCookieValue = request.cookies.get(SUPPORT_SESSION_COOKIE)?.value;
  if (supportCookieValue) {
    const currentCommunityId = Number(forwardedHeaders.get(COMMUNITY_ID_HEADER));
    // Routes and pages under /api/v1/communities/<id>/ and /communities/<id>/
    // read the community from params.id without reconciling x-community-id,
    // so neither the resolved tenant nor the stamp below can pin them. The
    // path's id is the community the route will act on, so EVERY community in
    // play must be the session's:
    //   - resolved tenant and path id both present but different → reject
    //     (B's path on A's subdomain, or with ?communityId=A);
    //   - otherwise compare the token against whichever one is present.
    // The segment is parsed EXACTLY as the routes parse `params.id`: Next
    // decodes it once (`/communities/%32/…` reaches the route as id=2, while
    // `nextUrl.pathname` stays encoded), and pages use `Number(id)` / routes
    // `z.coerce.number()`, which both accept `+2`, ` 2`, `2.`, `2.0`, `2e0`,
    // `0x2`. So: decode, then `Number()`. A safe positive integer is the
    // community id; the named non-id siblings of `[id]` under
    // /api/v1/communities/ are ignored; ANYTHING else fails closed (a
    // support session is rejected rather than risk a parser disagreement).
    // A new sibling route added later therefore fails closed for support
    // sessions until listed here, which is the safe direction.
    // A rejection takes the same path as a resolved-tenant mismatch.
    const resolvedTenantId =
      Number.isInteger(currentCommunityId) && currentCommunityId > 0 ? currentCommunityId : null;
    const pathCommunityMatch = /^(\/api\/v1)?\/communities\/([^/]+)(?:\/|$)/.exec(pathname);
    let pathTenantId: number | null = null;
    let pathCommunityUnreadable = false;
    if (pathCommunityMatch) {
      const isApiPath = pathCommunityMatch[1] !== undefined;
      let decodedSegment: string | null = null;
      try {
        decodedSegment = decodeURIComponent(pathCommunityMatch[2]!);
      } catch {
        pathCommunityUnreadable = true;
      }
      if (decodedSegment !== null) {
        const parsed = Number(decodedSegment);
        if (Number.isSafeInteger(parsed) && parsed > 0) {
          pathTenantId = parsed;
        } else if (!(isApiPath && COMMUNITIES_API_NON_ID_SEGMENTS.has(decodedSegment))) {
          pathCommunityUnreadable = true;
        }
      }
    }
    // The query is a third source, for pages that read `?communityId=`
    // themselves (see SUPPORT_PINNED_COMMUNITY_QUERY_PARAMS): on a tenant
    // subdomain the resolver ignores it, so without this `a.<root>/mobile/
    // maintenance?communityId=B` rendered B under a session consented for A.
    const queryCommunities = readQueryCommunityIds(request.nextUrl.searchParams);
    const namedCommunityIds = new Set<number>(queryCommunities.ids);
    if (resolvedTenantId !== null) namedCommunityIds.add(resolvedTenantId);
    if (pathTenantId !== null) namedCommunityIds.add(pathTenantId);
    const conflictingCommunities =
      pathCommunityUnreadable || queryCommunities.unreadable || namedCommunityIds.size > 1;
    const supportSession = conflictingCommunities
      ? null
      : await resolveActiveSupportSession(supportCookieValue, {
          // At most one id is named (size <= 1 above); when one is, the token
          // must carry it.
          expectedCommunityId: namedCommunityIds.values().next().value ?? null,
        });

    if (!supportSession) {
      // Cookie is invalid or expired — clear it
      const clearResponse = NextResponse.next({ request: { headers: forwardedHeaders } });
      const finalClear = finaliseResponse(
        response as unknown as NextResponse,
        clearResponse,
        requestId,
        origin,
        isApi,
        isPreviewRequest,
      );
      // Must carry the SAME name/domain/path the admin console set, or this
      // writes a second host-only cookie instead of removing the domain-scoped
      // one — leaving the invalid cookie in place on every tenant subdomain.
      finalClear.cookies.set(
        buildSupportSessionClearCookie(resolveSupportCookieHostname(request)),
      );
      return finalClear;
    }

    // Block mutations for read_only sessions on API routes, except session
    // management routes (/api/v1/support/*) and the four audited account
    // writes in SUPPORT_WRITABLE_API_ROUTES (exact method + path; each route
    // records the change in support_access_log before making it).
    //
    // KNOWN GAP: gated on `isApi`, so it does not cover Server Actions, which
    // POST to the *page* path. Each `'use server'` module must therefore refuse
    // support sessions itself. The two today: `lib/auth/actions.ts` (password
    // reset — reachable in-app from the mobile Security page, so both actions
    // call `refuseUnderSupportSession`) and `lib/actions/checkout.ts` (a
    // pre-tenant signup flow, unreachable inside an impersonated session). A
    // new server action is silently writable under a `read_only` session
    // unless it does the same.
    if (
      supportSession.scope === 'read_only' &&
      isApi &&
      isReadOnlyBlocked(request.method) &&
      !pathname.startsWith('/api/v1/support/') &&
      !isSupportWritableApiRoute(request.method, pathname)
    ) {
      return finaliseResponse(
        response as unknown as NextResponse,
        NextResponse.json(
          new ForbiddenError(
            "This support session is read-only, so changes are turned off. Ask a manager of this community to make this change.",
            'SUPPORT_SESSION_READ_ONLY',
          ).toJSON(),
          { status: 403 },
        ),
        requestId,
        origin,
        isApi,
        isPreviewRequest,
      );
    }

    // Stamp support session headers for downstream route handlers.
    //
    // The identity headers must ALL move together. This block used to override
    // only the id, leaving USER_EMAIL_HEADER / USER_FULL_NAME_HEADER set to the
    // authenticating admin's values from earlier in this function. The page
    // shell builds its user entirely from these three headers
    // (lib/request/page-auth-context.ts), so the chrome showed the *admin's*
    // name and email above the *impersonated user's* data — an operator could
    // not tell from the account menu whose account they were in.
    //
    // Name and email come from the signed token (resolved once when the session
    // was created), so correcting this costs no per-request lookup.
    forwardedHeaders.set(USER_ID_HEADER, supportSession.sub);

    // Absent claim → CLEAR, never inherit. A token signed before these claims
    // existed is still valid, and falling back to the admin's identity is the
    // exact bug being fixed. An anonymous account menu is the safe degradation.
    //
    // These MUST go through `normalizeForwardedHeaderValue`, exactly as the
    // non-impersonated path above does. The values originate in `users.full_name`
    // / `users.email`, which are free text: a CR/LF (reachable via the CSV
    // resident import) makes `Headers.set` THROW, and the throw is uncaught here,
    // so every request carrying the support cookie would 500 until the session
    // expired — the operator could not even navigate away to end it. The helper
    // also maps whitespace-only to null, so a blank name clears rather than
    // setting an empty header.
    const impersonatedName = normalizeForwardedHeaderValue(supportSession.target_name);
    if (impersonatedName) {
      forwardedHeaders.set(USER_FULL_NAME_HEADER, impersonatedName);
    } else {
      forwardedHeaders.delete(USER_FULL_NAME_HEADER);
    }

    const impersonatedEmail = normalizeForwardedHeaderValue(supportSession.target_email);
    if (impersonatedEmail) {
      forwardedHeaders.set(USER_EMAIL_HEADER, impersonatedEmail);
    } else {
      forwardedHeaders.delete(USER_EMAIL_HEADER);
    }

    // Phone is forwarded too (line ~426) and has no counterpart claim: it is not
    // shown in the chrome, and adding a phone number to a signed token that
    // rides in a cookie is a worse trade than dropping it. Always cleared, so
    // the admin's phone never reaches an impersonated request.
    forwardedHeaders.delete(USER_PHONE_HEADER);

    // Pin the request to the session's consented community when no tenant was
    // resolved (apex / reserved hosts, community-less API paths). Without this,
    // `expectedCommunityId` above was null, the community comparison was
    // skipped, and the impersonated identity ran with NO community pin — so a
    // session consented to by community A could read community B through any
    // route that takes the community from somewhere other than this header.
    // With it, `resolveEffectiveCommunityId` 404s a disagreeing query/body id.
    //
    // Fill-only, never overwrite: when a tenant WAS resolved it already equals
    // `community_id` (the comparison above rejects anything else). The value is
    // the verified token claim, which `matchesActiveSupportSession` has just
    // checked against the `support_sessions` row, and inbound x-community-id was
    // stripped by sanitisation, so a spoof cannot reach this line.
    //
    // x-tenant-slug is deliberately NOT stamped: deriving it needs a DB read,
    // and its only consumer (public-transparency/page.tsx) reads x-community-id
    // first and falls back to the slug only when the id is absent. The
    // query-param branch above likewise forwards id + source with no slug.
    //
    // TENANT_OPTIONAL_PATHS are skipped for the reason that set exists: a
    // stamped tenant there makes the authenticated layout redirect back to
    // /select-community forever whenever the impersonated user has no live
    // membership in the stamped community. Those pages read no x-community-id,
    // so a pin there would constrain nothing; they are unchanged from before.
    if (!forwardedHeaders.has(COMMUNITY_ID_HEADER) && !TENANT_OPTIONAL_PATHS.has(pathname)) {
      forwardedHeaders.set(COMMUNITY_ID_HEADER, String(supportSession.community_id));
      forwardedHeaders.set(TENANT_SOURCE_HEADER, 'support_session');
    }

    forwardedHeaders.set(SUPPORT_SESSION_HEADER, '1');
    forwardedHeaders.set(SUPPORT_ADMIN_ID_HEADER, supportSession.act.sub);
    forwardedHeaders.set(SUPPORT_SESSION_ID_HEADER, String(supportSession.session_id));
    // Unlike x-community-id, stamped on EVERY path, TENANT_OPTIONAL_PATHS
    // included: the user-keyed listing surfaces (/select-community above all)
    // narrow to this community via `getSupportScope`, and on those paths there
    // is no x-community-id to narrow to. It pins nothing by itself — no tenant
    // resolution reads it — so it cannot reintroduce the redirect loop above.
    forwardedHeaders.set(SUPPORT_COMMUNITY_ID_HEADER, String(supportSession.community_id));
  }

  const nextResponse = NextResponse.next({
    request: {
      headers: forwardedHeaders,
    },
  });
  return finaliseResponse(
    response as unknown as NextResponse,
    nextResponse,
    requestId,
    origin,
    isApi,
    isPreviewRequest,
  );
}

export const config = {
  matcher: [
    /*
     * Match all request paths EXCEPT:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon)
     * - PDF.js browser assets served from /public/pdfjs
     *
     * Paths ending in an image/.mjs extension are NOT excluded here: Next routes
     * `/help/<category>/<slug>.png` to a dynamic PAGE, and a page must never
     * skip the header sanitisation below. They take the STATIC_ASSET_PATH fast
     * path at the top of middleware() instead (strip forwarded auth headers,
     * pass through).
     *
     * The excluded prefixes are NOT page-free: the top-level dynamic segment
     * `app/(public)/[subdomain]` makes `/pdfjs/transparency` or
     * `/favicon.ico/x` resolve to a page with no middleware. That is safe only
     * because every page under `[subdomain]` validates the slug and redirects
     * to the canonical host without reading request headers. Pinned by
     * __tests__/middleware/static-asset-bypass.test.ts: it fails on a second
     * top-level dynamic segment (at any route-group depth), on a static
     * segment sitting on an excluded prefix, and on a header read anywhere in
     * the [subdomain] files, the ancestor layouts, or anything they import.
     */
    '/((?!_next/static|_next/image|favicon\\.ico|pdfjs/).*)',
  ],
};
