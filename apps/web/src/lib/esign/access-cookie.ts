/**
 * The cookie that says this browser entered the emailed code.
 *
 * Its path is the one signing link's API, so it is sent nowhere else and two
 * links open in one browser do not overwrite each other. `httpOnly` keeps it
 * from the page's scripts.
 */
import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';
import { ForbiddenError } from '@/lib/api/errors';

const ACCESS_COOKIE = 'esign_access';

const CROSS_ORIGIN_MESSAGE = 'This request did not come from the signing page.';

/**
 * Refuse a signing POST sent from any page but this host's own.
 *
 * The middleware's Origin check skips signing routes, and SameSite=Lax still
 * sends the cookie from a sibling subdomain, which is the same site. Without
 * this, a page on another association's subdomain could post a signature or a
 * decline with the browser's verified cookie. A request with neither header
 * comes from no browser, so it carries no one's cookie.
 */
export function refuseCrossOrigin(req: Pick<NextRequest, 'headers' | 'url'>): void {
  const fetchSite = req.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    throw new ForbiddenError(CROSS_ORIGIN_MESSAGE);
  }
  const origin = req.headers.get('origin');
  if (!origin) return;
  let originHost: string | null = null;
  try {
    originHost = new URL(origin).host;
  } catch {
    originHost = null;
  }
  // The host the browser asked for; a proxy in front may pass it on as x-forwarded-host.
  const hosts = [
    req.headers.get('host'),
    req.headers.get('x-forwarded-host'),
    new URL(req.url).host,
  ].filter((value): value is string => Boolean(value));
  if (!originHost || !hosts.includes(originHost)) throw new ForbiddenError(CROSS_ORIGIN_MESSAGE);
}

export function readAccessToken(req: Pick<NextRequest, 'cookies'>): string | null {
  return req.cookies.get(ACCESS_COOKIE)?.value ?? null;
}

export async function storeAccessToken(
  access: { token: string; expiresAt: Date; externalId: string; slug: string },
  req: Pick<NextRequest, 'url'>,
): Promise<void> {
  const { hostname } = new URL(req.url);
  (await cookies()).set(ACCESS_COOKIE, access.token, {
    httpOnly: true,
    sameSite: 'lax',
    // Safari drops a Secure cookie on plain-http localhost, where there is nothing to protect.
    secure: hostname !== 'localhost' && hostname !== '127.0.0.1',
    path: `/api/v1/esign/sign/${access.externalId}/${access.slug}`,
    expires: access.expiresAt,
  });
}
