/**
 * Bearer-key gate for the agent API (`/api/admin/agent/*`).
 *
 * The owner holds the key; Vercel holds only its SHA-256 (`AGENT_API_KEY_SHA256`)
 * plus the platform admin the agent acts for (`AGENT_API_ACTOR_USER_ID`).
 * Either variable unset is the kill switch: every agent route answers 503.
 *
 * Fails closed. The actor's `platform_admin_users` row is re-checked on every
 * request, so revoking that grant disables the agent without a redeploy.
 * A wrong key is reported to Sentry as a message carrying only the request
 * path, never key material.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import * as Sentry from '@sentry/nextjs';
import { createAdminClient } from '@propertypro/db/supabase/admin';
import { AppError, ForbiddenError, UnauthorizedError } from '@propertypro/shared/http';
import type { PlatformAdminUser } from './platform-admin';

export interface AgentActor extends PlatformAdminUser {
  via: 'agent_api';
}

/** Merge into an audit entry's metadata so agent writes are distinguishable. */
export const AGENT_AUDIT_METADATA = { via: 'agent_api' } as const;

function readBearerToken(req: Request): string | null {
  const raw = req.headers.get('authorization');
  if (!raw || !raw.toLowerCase().startsWith('bearer ')) return null;
  return raw.slice('bearer '.length).trim() || null;
}

/** Equal-length hex digests, compared in constant time. */
function digestMatches(expectedHex: string, token: string): boolean {
  const a = Buffer.from(expectedHex.toLowerCase());
  const b = Buffer.from(createHash('sha256').update(token).digest('hex'));
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function rejectKey(req: Request): never {
  Sentry.captureMessage('[agent-api] rejected key', {
    level: 'warning',
    extra: { path: new URL(req.url).pathname },
  });
  throw new UnauthorizedError();
}

export async function requireAgentKey(req: Request): Promise<AgentActor> {
  const expectedHash = process.env.AGENT_API_KEY_SHA256;
  const actorId = process.env.AGENT_API_ACTOR_USER_ID;
  if (!expectedHash || !actorId) {
    throw new AppError('Agent API is disabled', 503, 'AGENT_API_DISABLED');
  }

  const token = readBearerToken(req);
  if (!token || !digestMatches(expectedHash, token)) rejectKey(req);

  const adminDb = createAdminClient();
  const { data } = await adminDb
    .from('platform_admin_users')
    .select('role')
    .eq('user_id', actorId)
    .single();
  if (data?.role !== 'super_admin') {
    throw new ForbiddenError('Platform admin access required');
  }

  const { data: userData } = await adminDb.auth.admin.getUserById(actorId);
  return {
    id: actorId,
    email: userData?.user?.email ?? '',
    role: 'super_admin',
    via: 'agent_api',
  };
}
