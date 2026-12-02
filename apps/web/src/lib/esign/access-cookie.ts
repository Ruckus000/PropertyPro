/**
 * The cookie that says this browser entered the emailed code.
 *
 * Its path is the one signing link's API, so it is sent nowhere else and two
 * links open in one browser do not overwrite each other. `httpOnly` keeps it
 * from the page's scripts.
 */
import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';

const ACCESS_COOKIE = 'esign_access';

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
