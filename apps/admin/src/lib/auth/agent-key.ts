/**
 * Bearer-key gate for the agent API (`/api/admin/agent/*`).
 *
 * The owner holds the key; Vercel holds only its SHA-256 (`AGENT_API_KEY_SHA256`)
 * plus the platform admin the agent acts for (`AGENT_API_ACTOR_USER_ID`).
 * Either variable unset is the kill switch: every agent route answers 503.
 *
 * Fails closed. The key is exactly 64 lowercase hex characters
 * (`openssl rand -hex 32`); any other bearer value is refused before it is
 * hashed, so a placeholder or a guessable word can never become a working key,
 * whatever hash was stored. The actor's `platform_admin_users` row is
 * re-checked on every request, so revoking that grant disables the agent
 * without a redeploy, and so is the actor's auth user: a deleted account, or
 * one banned in Supabase Auth, is refused too.
 *
 * A wrong key is reported to Sentry as a message carrying only the request
 * path, never key material, and at most once a minute per server instance:
 * the request is unauthenticated, so an unthrottled report would let anyone
 * spend the Sentry quota. Every wrong key is still a 401.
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

/** What `openssl rand -hex 32` produces. */
const KEY_FORMAT = /^[0-9a-f]{64}$/;

/** Minimum gap between two Sentry reports of a rejected key, per instance. */
const REJECTED_KEY_REPORT_INTERVAL_MS = 60_000;
let lastRejectedKeyReportAt = Number.NEGATIVE_INFINITY;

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
  const now = Date.now();
  if (now - lastRejectedKeyReportAt >= REJECTED_KEY_REPORT_INTERVAL_MS) {
    lastRejectedKeyReportAt = now;
    Sentry.captureMessage('[agent-api] rejected key', {
      level: 'warning',
      extra: { path: new URL(req.url).pathname },
    });
  }
  throw new UnauthorizedError();
}

export async function requireAgentKey(req: Request): Promise<AgentActor> {
  const expectedHash = process.env.AGENT_API_KEY_SHA256;
  const actorId = process.env.AGENT_API_ACTOR_USER_ID;
  if (!expectedHash || !actorId) {
    throw new AppError('Agent API is disabled', 503, 'AGENT_API_DISABLED');
  }

  const token = readBearerToken(req);
  if (!token || !KEY_FORMAT.test(token)) rejectKey(req);
  if (!digestMatches(expectedHash, token)) rejectKey(req);

  const adminDb = createAdminClient();
  const { data } = await adminDb
    .from('platform_admin_users')
    .select('role')
    .eq('user_id', actorId)
    .single();
  if (data?.role !== 'super_admin') {
    throw new ForbiddenError('Platform admin access required');
  }

  // The console's session path refuses a banned or deleted user at getUser();
  // this path has no session, so it asks. No user, no email, or a ban that has
  // not yet expired: refuse, so banning the owner's account stops the key too.
  const { data: userData } = await adminDb.auth.admin.getUserById(actorId);
  const user = userData?.user;
  if (!user?.email) {
    throw new ForbiddenError('Platform admin access required');
  }
  if (user.banned_until && Date.parse(user.banned_until) > Date.now()) {
    throw new ForbiddenError('Platform admin access required');
  }

  return {
    id: actorId,
    email: user.email,
    role: 'super_admin',
    via: 'agent_api',
  };
}
