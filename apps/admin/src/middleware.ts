/**
 * Next.js middleware for apps/admin — runs on every matched request.
 *
 * Responsibilities (in order):
 * 0. Refuse /api/ writes whose Sec-Fetch-Site is present and not same-origin
 * 1. Strip spoofed tenant/user headers from incoming requests
 * 2. Refresh Supabase auth session
 * 3. Rate-limit API routes (100 req/min per IP)
 * 4. Allow /auth/login and /api/health without admin check, and
 *    /api/admin/internal/* without a SESSION (those routes authenticate with
 *    the cron bearer instead — see `isInternalCronPath`)
 * 5. Require valid platform_admin_users row for all other routes
 * 6. Redirect to /auth/login on 401/403
 * 7. Attach X-Request-ID for request tracing
 */
import { NextRequest, NextResponse } from 'next/server';
import { createMiddlewareClient } from '@propertypro/db/supabase/middleware';
import { createAdminClient } from '@propertypro/db/supabase/admin';
import { ADMIN_COOKIE_OPTIONS } from '@/lib/auth/cookie-config';
import { MFA_PATH, MFA_REQUIRED_CODE, sessionIsAal2 } from '@/lib/auth/mfa';
import { applySecurityHeaders } from '@/lib/middleware/security-headers';
import {
  ADMIN_FORWARDED_HEADERS,
  ADMIN_ROLE_HEADER,
  ADMIN_USER_EMAIL_HEADER,
  ADMIN_USER_ID_HEADER,
  normalizeAdminHeaderValue,
} from '@/lib/request/forwarded-headers';

// ---------------------------------------------------------------------------
// Fixed-window rate limiter (edge-compatible, in-memory)
//
// ## What this does and does not cover
//
// Two buckets. `/auth/*` and `/dev/agent-login` get a tight one; everything
// else gets the general API allowance. Both are keyed on client IP.
//
// **It cannot throttle admin sign-in.** `app/auth/login/page.tsx` calls
// `supabase.auth.signInWithPassword` from a BROWSER client, so the credential
// attempt goes straight to Supabase GoTrue and never reaches this middleware.
// GoTrue's own per-IP limits are the real control there. What the auth bucket
// below does buy is a cap on hammering the login PAGE and `/dev/agent-login`.
// Throttling credentials app-side needs a server-side sign-in route — tracked
// separately, deliberately not folded into a hardening pass.
//
// **It is per-instance and resets on cold start.** Vercel runs many concurrent
// instances, each with its own Map, so the effective limit is (limit ×
// instances) and a burst that lands on fresh instances is not counted at all.
// This is best-effort by design; a real limit needs a centralized store
// (Upstash Redis — `UPSTASH_REDIS_REST_URL` is already reserved in
// .env.example). apps/web has the same property.
// ---------------------------------------------------------------------------

interface RateBucket {
  count: number;
  windowStart: number;
}

const RATE_STORE = new Map<string, RateBucket>();
const RATE_WINDOW_MS = 60_000;

/**
 * Hard ceiling on distinct keys held at once.
 *
 * `maybeEvict()` only runs every 5 minutes and only drops entries older than
 * two windows, so between sweeps nothing bounded the Map at all — a client
 * varying its forwarded IP inserted one entry per request for up to five
 * minutes. Widening the limiter to cover the auth surface increased the key
 * volume, so the ceiling matters more than it did.
 *
 * At the cap the store is cleared outright rather than LRU-evicted: this is a
 * best-effort limiter (see the note above), and a full reset is the same
 * failure mode as a cold start, which it already tolerates by design.
 */
const RATE_STORE_MAX_KEYS = 10_000;

/** General allowance, per IP per minute. */
const RATE_LIMIT = 100;

/**
 * Auth-surface allowance, per IP per minute. Much tighter: a human signing in
 * loads the page a handful of times, so anything above this is automation.
 */
const AUTH_RATE_LIMIT = 20;

interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Unix seconds when the current window expires. */
  resetAt: number;
}

function checkRateLimit(key: string, limit: number): RateLimitResult {
  const now = Date.now();
  const bucket = RATE_STORE.get(key);

  if (!bucket || now - bucket.windowStart > RATE_WINDOW_MS) {
    if (!bucket && RATE_STORE.size >= RATE_STORE_MAX_KEYS) {
      RATE_STORE.clear();
    }
    RATE_STORE.set(key, { count: 1, windowStart: now });
    return {
      allowed: true,
      limit,
      remaining: limit - 1,
      resetAt: Math.ceil((now + RATE_WINDOW_MS) / 1000),
    };
  }

  const resetAt = Math.ceil((bucket.windowStart + RATE_WINDOW_MS) / 1000);

  if (bucket.count >= limit) {
    return { allowed: false, limit, remaining: 0, resetAt };
  }

  bucket.count++;
  return { allowed: true, limit, remaining: limit - bucket.count, resetAt };
}

/**
 * Client IP for rate-limit keying.
 *
 * Returns `null` rather than the string 'unknown' when no IP can be
 * determined. A shared 'unknown' key put every such client into ONE bucket, so
 * a single unattributable request stream could exhaust the allowance for all of
 * them — a self-inflicted denial of service. Unkeyable requests are simply not
 * counted; that is the safer failure direction for a console whose real gate is
 * the platform_admin_users check below.
 */
function resolveClientIp(request: NextRequest): string | null {
  // `NextRequest.ip` was removed in Next 15 — reading it here was dead code
  // inherited from the original implementation, which made `x-forwarded-for`
  // the real source while looking like a fallback.
  //
  // Only `x-forwarded-for` is consulted. Vercel overwrites it at the edge with
  // the true client address, so on the deployed console it is trustworthy and
  // the first entry is the client. `x-real-ip` was also read before; it is
  // redundant there and strictly more forgeable anywhere else, so it is gone
  // rather than left as a second way in.
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || null;
}

/** The auth surface, which is public and therefore reachable unauthenticated. */
function isAuthSurface(pathname: string): boolean {
  return pathname.startsWith('/auth/') || pathname === '/dev/agent-login';
}

// Evict old entries to avoid unbounded memory growth
let lastEviction = Date.now();
function maybeEvict() {
  const now = Date.now();
  if (now - lastEviction < 5 * 60_000) return;
  lastEviction = now;
  for (const [key, bucket] of RATE_STORE) {
    if (now - bucket.windowStart > RATE_WINDOW_MS * 2) {
      RATE_STORE.delete(key);
    }
  }
}

// ---------------------------------------------------------------------------
// Header constants — strip inbound spoofed headers
// ---------------------------------------------------------------------------
// Routes that bypass admin auth check.
//
// `/api/health` is an EXACT path, not a prefix. As a prefix it would silently
// make any future `/api/healthz` or `/api/health-internal` route
// unauthenticated on a console that holds the service-role key.
//
// `/icons/` is the PWA icon set (`public/icons/`, committed build output). Same
// argument as `/icon.svg` below, plus one that is specific to installing: the
// browser fetches the manifest's icons to decide the site is installable, and a
// 307 to an HTML login page is not a PNG, so the install offer never appears.
const PUBLIC_PATH_PREFIXES = ['/auth/', '/icons/'];
// `/icon.svg` is the App Router favicon. Without it here every request for
// the tab icon 307s to the login page — so the LOGIN page, the one screen
// guaranteed to be unauthenticated, has no favicon — and every
// authenticated request for it costs a platform_admin_users lookup.
//
// The three PWA entries are here for a sharper version of the same reason.
// None of them carries a secret — the worker is a static script, the manifest
// is public metadata, and `/offline` is a fixed sentence — while each of them
// BREAKS if it is answered with a redirect:
//
// - `/sw.js` must be served as JavaScript. The browser re-fetches it on its own
//   schedule to check for updates, including after the session has expired, and
//   an HTML login page at that URL fails the update with a MIME-type error.
// - `/manifest.webmanifest` is fetched on the login page, which is exactly
//   where the operator is when they have no session to authenticate with.
// - `/offline` is what the worker precaches. Registration runs on the login
//   page too, so behind the auth gate the precache would store the login
//   redirect under the offline URL — the fallback would then show a sign-in
//   form that cannot reach the network.
const PUBLIC_EXACT_PATHS = [
  '/auth/login',
  '/dev/agent-login',
  '/api/health',
  '/icon.svg',
  '/sw.js',
  '/manifest.webmanifest',
  '/offline',
];

function isPublicPath(pathname: string): boolean {
  return (
    PUBLIC_EXACT_PATHS.includes(pathname) ||
    PUBLIC_PATH_PREFIXES.some((p) => pathname.startsWith(p))
  );
}

/**
 * The scheduled-job prefix: past the SESSION gate, never past authentication.
 *
 * This is the one prefix rule on this console, and the trailing slash is the
 * whole of its tightness. `/api/admin/internal/` cannot match
 * `/api/admin/internal-tools` or `/api/admin/internalreports` — the same
 * argument the `/api/health` note above makes for staying an exact path, and
 * the reason that note gives (this deployment holds the service-role key)
 * applies here with more force, not less.
 *
 * What makes the rule safe is not this function. It is that EVERY route.ts
 * under `apps/admin/src/app/api/admin/internal/` calls `requireCronSecret`,
 * which fails closed, and that `pnpm guard:internal-cron-auth` scans this root
 * and fails the build if one stops. The guard was extended to cover this app in
 * the same commit that added this rule; the exemption is not defensible without
 * it.
 *
 * No method filter, deliberately. Web's equivalent enumerates GET/HEAD/POST and
 * its own comment records what enumeration cost: nine crons dead behind a
 * POST-only entry, then HEAD 401ing for uptime monitors after the rule written
 * to fix that. Every method reaching a route here still has to present the
 * bearer token, so a method this list forgot fails closed rather than silently
 * answering 307-to-login for a request that was correctly authenticated.
 */
const INTERNAL_CRON_PREFIX = '/api/admin/internal/';

function isInternalCronPath(pathname: string): boolean {
  return pathname.startsWith(INTERNAL_CRON_PREFIX);
}

/**
 * The agent API prefix: key-authenticated routes with no browser session.
 *
 * Same argument as `INTERNAL_CRON_PREFIX`. The trailing slash is the whole of
 * the tightness: `/api/admin/agent` and `/api/admin/agentx` do not match and
 * keep requiring a session. Safety comes from the guard, not from this function:
 * every route handler under `apps/admin/src/app/api/admin/agent/` must call
 * `requireAgentKey`, which fails closed, and `pnpm guard:internal-cron-auth`
 * scans that root (with `requiredCall: 'requireAgentKey'`) and fails the build
 * if one stops. No method filter, for the reason given above.
 */
const AGENT_API_PREFIX = '/api/admin/agent/';

function isAgentApiPath(pathname: string): boolean {
  return pathname.startsWith(AGENT_API_PREFIX);
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function isApiRoute(pathname: string): boolean {
  return pathname.startsWith('/api/');
}

function attachResponseCookies(source: NextResponse, target: NextResponse): void {
  if (typeof source.cookies?.getAll !== 'function') {
    return;
  }
  for (const { name, value, ...options } of source.cookies.getAll()) {
    target.cookies.set(name, value, options);
  }
}

function buildForwardedResponse(
  source: NextResponse,
  requestHeaders: Headers,
  requestId: string,
): NextResponse {
  const target = NextResponse.next({
    request: { headers: requestHeaders },
  });
  attachResponseCookies(source, target);
  target.headers.set('x-request-id', requestId);
  return target;
}

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------

/**
 * The middleware proper. Every `return` here flows through the
 * `applySecurityHeaders` wrapper in the exported `middleware` below — do NOT
 * add security headers to individual returns.
 *
 * This split exists deliberately. The handler has five exit points (public
 * path, rate-limit 429, two auth redirects, and the authorized response), and
 * stamping headers at each of them is the shape where one gets missed and the
 * console silently serves an unprotected response.
 */
async function handleRequest(request: NextRequest): Promise<Response> {
  maybeEvict();

  const pathname = request.nextUrl.pathname;

  // 0. Refuse API writes a browser marks as not same-origin. SameSite=Lax is
  //    site-scoped, so every *.getpropertypro.com host would otherwise send the
  //    admin cookie. No header (server-to-server, old browsers) passes.
  const fetchSite = request.headers.get('sec-fetch-site');
  if (
    fetchSite &&
    fetchSite !== 'same-origin' &&
    isApiRoute(pathname) &&
    !SAFE_METHODS.has(request.method)
  ) {
    return NextResponse.json(
      { error: { code: 'FORBIDDEN', message: 'Cross-site request refused' } },
      { status: 403 },
    );
  }

  // 1. Strip spoofed headers — clone the request with clean headers
  const cleanHeaders = new Headers(request.headers);
  for (const header of ADMIN_FORWARDED_HEADERS) {
    cleanHeaders.delete(header);
  }

  // 2. Attach X-Request-ID
  const requestId = crypto.randomUUID();
  cleanHeaders.set('x-request-id', requestId);

  // Build a modified NextRequest with clean headers for downstream
  const modifiedRequest = new NextRequest(request.url, {
    method: request.method,
    headers: cleanHeaders,
    body: request.body,
  });

  // 3. Refresh Supabase session
  const {
    supabase,
    response,
    user: middlewareUser,
  } = await createMiddlewareClient(modifiedRequest, ADMIN_COOKIE_OPTIONS);

  // A refresh writes the new session cookie onto `modifiedRequest`, whose
  // headers are a copy of `cleanHeaders`, not the same object. Forward the
  // refreshed cookie, or pages and route handlers that verify the session
  // themselves see the stale token and try to refresh it a second time.
  const refreshedCookie = modifiedRequest.headers.get('cookie');
  if (refreshedCookie !== null) {
    cleanHeaders.set('cookie', refreshedCookie);
  }

  // 4. Rate-limit BEFORE the public-path short-circuit.
  //
  // This used to sit after it, and was additionally gated on `isApiRoute`, so
  // the only throttled surface was `/api/admin/*` — endpoints that already
  // require a platform_admin_users row. Every unauthenticated surface, which is
  // the part an attacker can actually reach, was exempt twice over.
  const authSurface = isAuthSurface(pathname);
  if (authSurface || isApiRoute(pathname)) {
    const ip = resolveClientIp(request);
    if (ip) {
      const limit = authSurface ? AUTH_RATE_LIMIT : RATE_LIMIT;
      // Separate keyspaces: a burst of API calls must not consume the login
      // allowance, and vice versa.
      const rl = checkRateLimit(`${authSurface ? 'auth' : 'api'}:${ip}`, limit);
      if (!rl.allowed) {
        return new NextResponse('Too Many Requests', {
          status: 429,
          headers: {
            'Retry-After': String(Math.max(1, rl.resetAt - Math.ceil(Date.now() / 1000))),
            'X-RateLimit-Limit': String(rl.limit),
            'X-RateLimit-Remaining': '0',
            'X-RateLimit-Reset': String(rl.resetAt),
          },
        });
      }
    }
  }

  // 5. Allow public paths, and the scheduled-job prefix, through (no admin
  //    session check). The internal routes authenticate themselves with the
  //    cron bearer — see `isInternalCronPath`. The agent API authenticates with
  //    its key — see `isAgentApiPath`.
  //
  //    It sits AFTER the rate limiter on purpose: an unauthenticated,
  //    session-less POST is exactly the surface that should stay throttled.
  if (isPublicPath(pathname) || isInternalCronPath(pathname) || isAgentApiPath(pathname)) {
    return buildForwardedResponse(response, cleanHeaders, requestId);
  }

  // 6. Verify Supabase user (JWT verified in createMiddlewareClient)
  const user = middlewareUser;

  if (!user) {
    const loginUrl = new URL('/auth/login', request.url);
    loginUrl.searchParams.set('returnTo', pathname);
    return NextResponse.redirect(loginUrl);
  }

  // 7. Verify platform_admin_users row (service role query)
  const adminDb = createAdminClient();
  const { data: adminRow } = await adminDb
    .from('platform_admin_users')
    .select('user_id')
    .eq('user_id', user.id)
    .single();

  if (!adminRow) {
    const loginUrl = new URL('/auth/login', request.url);
    loginUrl.searchParams.set('error', 'access_denied');
    return NextResponse.redirect(loginUrl);
  }

  // 8. Require a second factor (aal2). A password alone (aal1) reaches only
  //    `/auth/mfa`, which is public under `/auth/` so this cannot loop. API
  //    calls get a 401 instead of an HTML redirect. `requirePlatformAdmin`
  //    repeats this check, because the middleware is not the only gate a
  //    route handler should trust.
  if (!(await sessionIsAal2(supabase))) {
    if (isApiRoute(pathname)) {
      return NextResponse.json(
        { error: { code: MFA_REQUIRED_CODE, message: 'Two-factor verification required' } },
        { status: 401 },
      );
    }
    const mfaUrl = new URL(MFA_PATH, request.url);
    mfaUrl.searchParams.set('returnTo', pathname);
    return NextResponse.redirect(mfaUrl);
  }

  cleanHeaders.set(ADMIN_USER_ID_HEADER, user.id);
  const email = normalizeAdminHeaderValue(user.email);
  if (email) {
    cleanHeaders.set(ADMIN_USER_EMAIL_HEADER, email);
  }
  cleanHeaders.set(ADMIN_ROLE_HEADER, 'super_admin');

  return buildForwardedResponse(response, cleanHeaders, requestId);
}

/**
 * Middleware entry point.
 *
 * The only job here is to guarantee that EVERY response leaving the admin app
 * — including error paths, redirects and the 429 — carries the security header
 * set. Keeping this as a wrapper rather than N call sites is what makes that
 * structurally true instead of a convention someone has to remember.
 */
export async function middleware(request: NextRequest): Promise<Response> {
  const isApi = isApiRoute(request.nextUrl.pathname);

  let response: Response;
  try {
    response = await handleRequest(request);
  } catch {
    // handleRequest CAN throw — createAdminClient() throws on a missing
    // SUPABASE_SERVICE_ROLE_KEY, createMiddlewareClient can throw on a
    // malformed cookie, and reconstructing the NextRequest can throw on a
    // stream body. Without this, Next's built-in middleware-error response is
    // returned with no CSP and no X-Frame-Options — the one exit path the
    // "every response" guarantee above would otherwise still miss.
    //
    // Deliberately opaque: the reason is already going to Sentry via the app's
    // instrumentation, and this is the unauthenticated edge.
    response = new NextResponse('Internal Server Error', { status: 500 });
  }

  return applySecurityHeaders(response, { isApi }) as Response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
