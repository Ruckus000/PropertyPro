/**
 * The plan-change preview token — the server's proof that an agent confirm was
 * preceded by a preview of the SAME change.
 *
 * Format: `base64url(JSON payload)` + `.` + `base64url(HMAC-SHA256(key, payload part))`.
 * The key is `AGENT_API_KEY_SHA256`, so no new secret exists and rotating the
 * agent key voids every outstanding token.
 *
 * A token binds the community, the subscription and the target price, and
 * carries the previewed amount and currency so the confirm's audit entry
 * records what the owner was shown. It also carries `prorationDate`, the
 * instant (Unix seconds) the preview prorated at: the confirm re-previews and
 * charges at that same instant, so the amount charged is the amount approved.
 * It is signed with the rest, so it cannot be moved. It expires 15 minutes after the preview
 * (the route sets `expiresAt`). It is not single-use: a replay inside the
 * window is harmless because `changePlan`'s idempotency key returns the first
 * result, and the confirm refuses a subscription already on the target price.
 *
 * Never log or audit the token itself.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppError } from '@propertypro/shared/http';

export interface PlanChangeTokenPayload {
  communityId: number;
  subscriptionId: string;
  priceId: string;
  /** Minor units, as Stripe's preview invoice returned it. */
  amountDue: number;
  currency: string;
  /** Unix SECONDS: the proration instant the preview used, and the charge will use. */
  prorationDate: number;
  /** Epoch milliseconds. */
  expiresAt: number;
}

/** How long a preview may be confirmed for. */
export const PLAN_CHANGE_TOKEN_TTL_MS = 15 * 60_000;

/**
 * The signing key. `requireAgentKey` has already refused when it is unset, so
 * this throw is the same kill switch restated, never a reachable path.
 */
export function planChangeTokenKey(): string {
  const key = process.env.AGENT_API_KEY_SHA256;
  if (!key) throw new AppError('Agent API is disabled', 503, 'AGENT_API_DISABLED');
  return key;
}

function invalid(): never {
  throw new AppError(
    'The preview token is not valid for this plan change. Preview the change again.',
    400,
    'PREVIEW_TOKEN_INVALID',
  );
}

function hmac(payloadPart: string, key: string): Buffer {
  return createHmac('sha256', key).update(payloadPart).digest();
}

function isPayload(value: unknown): value is PlanChangeTokenPayload {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.communityId === 'number' &&
    typeof v.subscriptionId === 'string' &&
    typeof v.priceId === 'string' &&
    typeof v.amountDue === 'number' &&
    typeof v.currency === 'string' &&
    Number.isInteger(v.prorationDate) &&
    typeof v.expiresAt === 'number'
  );
}

export function signPlanChangeToken(p: PlanChangeTokenPayload, key: string): string {
  const payloadPart = Buffer.from(JSON.stringify(p)).toString('base64url');
  return `${payloadPart}.${hmac(payloadPart, key).toString('base64url')}`;
}

/**
 * Return the payload, or throw `PREVIEW_TOKEN_INVALID` (bad signature, bad
 * shape, or a token for a different community / subscription / price) or
 * `PREVIEW_TOKEN_EXPIRED`. Pure: no Stripe call and no database read.
 */
export function verifyPlanChangeToken(
  token: string,
  expected: { communityId: number; subscriptionId: string; priceId: string },
  key: string,
  now: number = Date.now(),
): PlanChangeTokenPayload {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) invalid();
  const [payloadPart, sigPart] = parts as [string, string];

  const given = Buffer.from(sigPart, 'base64url');
  const wanted = hmac(payloadPart, key);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) invalid();

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
  } catch {
    invalid();
  }
  if (!isPayload(payload)) invalid();

  if (payload.communityId !== expected.communityId) invalid();
  if (payload.subscriptionId !== expected.subscriptionId) invalid();
  if (payload.priceId !== expected.priceId) invalid();

  if (now > payload.expiresAt) {
    throw new AppError(
      'The preview token has expired. Preview the change again.',
      400,
      'PREVIEW_TOKEN_EXPIRED',
    );
  }

  return payload;
}
