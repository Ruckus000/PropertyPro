/**
 * The plan-change preview token: the server-side proof that a confirm was
 * preceded by a preview of the same change. Every refusal is asserted by code,
 * because a token that verifies when it should not is a charge nobody saw.
 */
import { describe, expect, it } from 'vitest';
import { AppError } from '@propertypro/shared/http';

import {
  signPlanChangeToken,
  verifyPlanChangeToken,
  type PlanChangeTokenPayload,
} from '@/lib/auth/plan-change-token';

const KEY = 'a'.repeat(64);
const PAYLOAD: PlanChangeTokenPayload = {
  communityId: 7,
  subscriptionId: 'sub_1',
  priceId: 'price_pro_m',
  amountDue: 4200,
  currency: 'usd',
  prorationDate: 1_799_999_100,
  expiresAt: 1_800_000_000_000,
};
const EXPECTED = { communityId: 7, subscriptionId: 'sub_1', priceId: 'price_pro_m' };
const NOW = PAYLOAD.expiresAt - 60_000;

function refusalCode(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).statusCode).toBe(400);
    return (error as AppError).code;
  }
  throw new Error('expected the token to be refused, and it verified');
}

describe('plan-change token', () => {
  it('round-trips: a token verifies against the change it was signed for', () => {
    const token = signPlanChangeToken(PAYLOAD, KEY);
    expect(token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(verifyPlanChangeToken(token, EXPECTED, KEY, NOW)).toEqual(PAYLOAD);
  });

  it('refuses a tampered payload (a lowered amount re-encoded under the old signature)', () => {
    const [, sig] = signPlanChangeToken(PAYLOAD, KEY).split('.');
    const forged = Buffer.from(JSON.stringify({ ...PAYLOAD, amountDue: 1 })).toString('base64url');
    expect(refusalCode(() => verifyPlanChangeToken(`${forged}.${sig}`, EXPECTED, KEY, NOW))).toBe(
      'PREVIEW_TOKEN_INVALID',
    );
  });

  it('refuses a tampered prorationDate re-encoded under the old signature', () => {
    const [, sig] = signPlanChangeToken(PAYLOAD, KEY).split('.');
    const forged = Buffer.from(JSON.stringify({ ...PAYLOAD, prorationDate: 1 })).toString('base64url');
    expect(refusalCode(() => verifyPlanChangeToken(`${forged}.${sig}`, EXPECTED, KEY, NOW))).toBe(
      'PREVIEW_TOKEN_INVALID',
    );
  });

  it.each([
    ['no prorationDate (a token signed before the field existed)', undefined],
    ['a fractional prorationDate', 1_799_999_100.5],
    ['a string prorationDate', '1799999100'],
  ])('refuses a correctly signed token with %s', (_name, prorationDate) => {
    const token = signPlanChangeToken(
      { ...PAYLOAD, prorationDate } as unknown as PlanChangeTokenPayload,
      KEY,
    );
    expect(refusalCode(() => verifyPlanChangeToken(token, EXPECTED, KEY, NOW))).toBe(
      'PREVIEW_TOKEN_INVALID',
    );
  });

  it('refuses a token for another community', () => {
    const token = signPlanChangeToken({ ...PAYLOAD, communityId: 8 }, KEY);
    expect(refusalCode(() => verifyPlanChangeToken(token, EXPECTED, KEY, NOW))).toBe(
      'PREVIEW_TOKEN_INVALID',
    );
  });

  it('refuses a token for another subscription', () => {
    const token = signPlanChangeToken({ ...PAYLOAD, subscriptionId: 'sub_2' }, KEY);
    expect(refusalCode(() => verifyPlanChangeToken(token, EXPECTED, KEY, NOW))).toBe(
      'PREVIEW_TOKEN_INVALID',
    );
  });

  it('refuses a token for another price', () => {
    const token = signPlanChangeToken({ ...PAYLOAD, priceId: 'price_ess_m' }, KEY);
    expect(refusalCode(() => verifyPlanChangeToken(token, EXPECTED, KEY, NOW))).toBe(
      'PREVIEW_TOKEN_INVALID',
    );
  });

  it('refuses a token signed with another key (a rotated agent key voids old tokens)', () => {
    const token = signPlanChangeToken(PAYLOAD, 'b'.repeat(64));
    expect(refusalCode(() => verifyPlanChangeToken(token, EXPECTED, KEY, NOW))).toBe(
      'PREVIEW_TOKEN_INVALID',
    );
  });

  it.each([['garbage'], [''], ['a.b.c'], ['.'], ['bm90LWpzb24.c2ln']])(
    'refuses a malformed token %j',
    (token) => {
      expect(refusalCode(() => verifyPlanChangeToken(token, EXPECTED, KEY, NOW))).toBe(
        'PREVIEW_TOKEN_INVALID',
      );
    },
  );

  it('is still valid at its expiry instant', () => {
    const token = signPlanChangeToken(PAYLOAD, KEY);
    expect(verifyPlanChangeToken(token, EXPECTED, KEY, PAYLOAD.expiresAt)).toEqual(PAYLOAD);
  });

  it('refuses one millisecond after its expiry with PREVIEW_TOKEN_EXPIRED', () => {
    const token = signPlanChangeToken(PAYLOAD, KEY);
    expect(
      refusalCode(() => verifyPlanChangeToken(token, EXPECTED, KEY, PAYLOAD.expiresAt + 1)),
    ).toBe('PREVIEW_TOKEN_EXPIRED');
  });
});
