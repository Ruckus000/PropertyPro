/**
 * The agent API's plan change: preview, then a token-bound confirm.
 *
 * The only agent tool that moves money. The real `billing-actions` module runs
 * against a mocked Stripe client and a mocked Supabase admin client, and
 * `changePlan` is wrapped in a spy that still runs the real function, so every
 * refusal is asserted twice: `changePlan` was not called AND no Stripe write
 * happened. Both are checked before the status, because a refusal that already
 * charged a card is not a refusal.
 */
import { NextRequest } from 'next/server';
import Stripe from 'stripe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const fixtures: Record<string, { data: unknown; error: unknown }> = {};
  /** Target price by plan id; the `stripe_prices` stub answers from this. */
  const pricesByPlan: Record<string, string> = {
    essentials: 'price_ess_m',
    professional: 'price_pro_m',
  };

  const createAdminClient = vi.fn(() => ({
    from(table: string) {
      const filters: Record<string, unknown> = {};
      const builder = {
        select: () => builder,
        eq: (column: string, value: unknown) => {
          filters[column] = value;
          return builder;
        },
        single: async () => {
          if (table === 'stripe_prices') {
            const id = pricesByPlan[String(filters.plan_id)];
            return id
              ? { data: { stripe_price_id: id }, error: null }
              : { data: null, error: { message: 'no row' } };
          }
          return fixtures[table] ?? { data: null, error: { message: 'no fixture' } };
        },
      };
      return builder;
    },
  }));

  /**
   * The subscription's live price, as Stripe holds it. `update` moves it unless
   * `replayUpdate` is set, which models Stripe answering a repeated idempotency
   * key with the stored response and changing nothing.
   */
  const stripeState = {
    priceId: 'price_ess_m',
    replayUpdate: false,
    /** Set once `update` has run; the post-charge price read follows it. */
    updated: false,
    /** When set, every retrieve after the update throws it (the post-charge read fails). */
    retrieveErrorAfterUpdate: null as Error | null,
    /** When set, `update` throws it and changes nothing. */
    updateError: null as Error | null,
  };
  const subscriptionsRetrieve = vi.fn(async (_id: string, _params?: unknown) => {
    if (stripeState.updated && stripeState.retrieveErrorAfterUpdate) {
      throw stripeState.retrieveErrorAfterUpdate;
    }
    return {
    id: 'sub_1',
    status: 'active',
    trial_end: null,
    cancel_at_period_end: false,
    pause_collection: null,
    discounts: [],
    items: {
      data: [{ id: 'si_1', price: { id: stripeState.priceId, recurring: { interval: 'month' } } }],
    },
    };
  });
  const subscriptionsUpdate = vi.fn(
    async (
      _id: string,
      params: { items?: Array<{ price?: string }>; proration_date?: number },
      _options?: { idempotencyKey: string },
    ) => {
      if (stripeState.updateError) throw stripeState.updateError;
      stripeState.updated = true;
      const next = params.items?.[0]?.price;
      if (!stripeState.replayUpdate && next) stripeState.priceId = next;
      return { id: 'sub_1' };
    },
  );
  /** What Stripe's preview invoice answers; a test moves it to model drift. */
  const previewInvoice = { amount_due: 4200, currency: 'usd' };
  const invoicesCreatePreview = vi.fn(async (_params: unknown) => ({ ...previewInvoice }));
  const pricesRetrieve = vi.fn(async (id: string) => ({ id, unit_amount: 19900 }));

  const getStripeClient = vi.fn(() => ({
    subscriptions: { retrieve: subscriptionsRetrieve, update: subscriptionsUpdate },
    invoices: { createPreview: invoicesCreatePreview },
    prices: { retrieve: pricesRetrieve },
  }));

  return {
    fixtures,
    stripeState,
    previewInvoice,
    createAdminClient,
    getStripeClient,
    subscriptionsRetrieve,
    subscriptionsUpdate,
    invoicesCreatePreview,
    pricesRetrieve,
    requireAgentKey: vi.fn(),
    logAdminAction: vi.fn(),
  };
});

vi.mock('@propertypro/db/supabase/admin', () => ({ createAdminClient: h.createAdminClient }));
vi.mock('@/lib/stripe', () => ({ getStripeClient: h.getStripeClient }));
vi.mock('@/lib/auth/agent-key', () => ({
  requireAgentKey: h.requireAgentKey,
  AGENT_AUDIT_METADATA: { via: 'agent_api' },
}));
vi.mock('@/lib/audit/log-admin-action', () => ({ logAdminAction: h.logAdminAction }));
vi.mock('@/lib/server/billing-actions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/server/billing-actions')>();
  return { ...actual, changePlan: vi.fn(actual.changePlan) };
});

import { POST as previewPOST } from '@/app/api/admin/agent/billing/plan-change/preview/route';
import { POST as confirmPOST } from '@/app/api/admin/agent/billing/plan-change/route';
import { signPlanChangeToken } from '@/lib/auth/plan-change-token';
import { changePlan } from '@/lib/server/billing-actions';

const KEY = 'c'.repeat(64);
const actor = { id: 'actor-1', email: 'agent@x.test', role: 'super_admin', via: 'agent_api' };
const NOW = new Date('2026-12-11T12:00:00Z').getTime();
const FIFTEEN_MIN = 15 * 60_000;
/**
 * The proration instant a token carries: five minutes BEFORE the confirm, so a
 * confirm that used its own clock instead of the token's would be caught.
 */
const PRORATION = Math.floor(NOW / 1000) - 300;

const COMMUNITY = {
  id: 1,
  name: 'Bayview',
  community_type: 'condo_718',
  subscription_plan: 'essentials',
  stripe_subscription_id: 'sub_1',
};

const base = 'https://admin.example.com/api/admin/agent/billing/plan-change';
function post(url: string, body: unknown): NextRequest {
  return new NextRequest(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}
const preview = (body: unknown) => previewPOST(post(`${base}/preview`, body));
const confirm = (body: unknown) => confirmPOST(post(base, body));

/** A token exactly as the preview would sign it for community 1 → professional. */
function token(overrides: Partial<Parameters<typeof signPlanChangeToken>[0]> = {}): string {
  return signPlanChangeToken(
    {
      communityId: 1,
      subscriptionId: 'sub_1',
      priceId: 'price_pro_m',
      amountDue: 4200,
      currency: 'usd',
      prorationDate: PRORATION,
      expiresAt: NOW + FIFTEEN_MIN,
      ...overrides,
    },
    KEY,
  );
}

function stripeCallCount(): number {
  return (
    h.subscriptionsRetrieve.mock.calls.length +
    h.subscriptionsUpdate.mock.calls.length +
    h.invoicesCreatePreview.mock.calls.length +
    h.pricesRetrieve.mock.calls.length
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  h.fixtures.communities = { data: { ...COMMUNITY }, error: null };
  h.stripeState.priceId = 'price_ess_m';
  h.stripeState.replayUpdate = false;
  h.stripeState.updated = false;
  h.stripeState.retrieveErrorAfterUpdate = null;
  h.stripeState.updateError = null;
  h.previewInvoice.amount_due = 4200;
  h.previewInvoice.currency = 'usd';
  h.requireAgentKey.mockResolvedValue(actor);
  h.logAdminAction.mockResolvedValue(undefined);
  process.env.AGENT_API_KEY_SHA256 = KEY;
  process.env.STRIPE_SECRET_KEY = 'sk_test_x';
  process.env.STRIPE_EXPECTED_LIVEMODE = 'false';
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  delete process.env.AGENT_API_KEY_SHA256;
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_EXPECTED_LIVEMODE;
});

describe('POST plan-change/preview', () => {
  it('previews the proration with Stripe and returns a token that expires 15 minutes later', async () => {
    const res = await preview({ communityId: 1, planId: 'professional' });

    expect(h.invoicesCreatePreview).toHaveBeenCalledTimes(1);
    expect(h.invoicesCreatePreview).toHaveBeenCalledWith({
      subscription: 'sub_1',
      subscription_details: {
        items: [{ id: 'si_1', price: 'price_pro_m' }],
        proration_behavior: 'always_invoice',
        proration_date: Math.floor(NOW / 1000),
      },
    });
    expect(h.subscriptionsUpdate).not.toHaveBeenCalled();
    expect(res.status).toBe(200);

    const { data } = await res.json();
    expect(data).toMatchObject({
      communityName: 'Bayview',
      currentPlan: 'essentials',
      newPlan: 'professional',
      interval: 'month',
      amountDueNow: 4200,
      currency: 'usd',
      newRecurringAmount: 19900,
      subscriptionId: 'sub_1',
      targetPriceId: 'price_pro_m',
      expiresAt: new Date(NOW + FIFTEEN_MIN).toISOString(),
    });
    expect(typeof data.previewToken).toBe('string');
    expect(h.logAdminAction).not.toHaveBeenCalled();
  });

  it('signs the proration instant it previewed at into the token', async () => {
    const res = await preview({ communityId: 1, planId: 'professional' });
    const { data } = await res.json();
    const payload = JSON.parse(
      Buffer.from(String(data.previewToken).split('.')[0]!, 'base64url').toString('utf8'),
    );
    expect(payload.prorationDate).toBe(Math.floor(NOW / 1000));
    expect(payload.prorationDate).toBe(
      (h.invoicesCreatePreview.mock.calls[0]![0] as { subscription_details: { proration_date: number } })
        .subscription_details.proration_date,
    );
  });

  it('asserts the Stripe mode before any Stripe call', async () => {
    process.env.STRIPE_EXPECTED_LIVEMODE = 'true';
    const res = await preview({ communityId: 1, planId: 'professional' });

    expect(stripeCallCount()).toBe(0);
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe('STRIPE_MODE_MISMATCH');
  });

  it('answers the existing no-subscription error, unchanged, for a community with none', async () => {
    h.fixtures.communities = { data: { ...COMMUNITY, stripe_subscription_id: null }, error: null };
    const res = await preview({ communityId: 1, planId: 'professional' });

    expect(stripeCallCount()).toBe(0);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'This community has no Stripe subscription.',
    });
  });

  it('rejects a bad body with 400 before touching Stripe', async () => {
    const res = await preview({ communityId: 1, planId: 'Pro Plan!' });
    expect(stripeCallCount()).toBe(0);
    expect(res.status).toBe(400);
  });
});

/** Stripe's answer to a proration_date outside the subscription's current period. */
function stale(): Error {
  return new Stripe.errors.StripeInvalidRequestError({
    type: 'invalid_request_error',
    message: 'proration_date must be within the current subscription period.',
    param: 'proration_date',
    statusCode: 400,
  });
}

describe('POST plan-change (confirm)', () => {
  it('with a valid token, changes the plan once and writes one agent audit entry', async () => {
    const res = await confirm({ communityId: 1, planId: 'professional', previewToken: token() });

    expect(res.status).toBe(200);
    expect(changePlan).toHaveBeenCalledTimes(1);
    expect(changePlan).toHaveBeenCalledWith(1, { planId: 'professional', prorationDate: PRORATION });
    expect(h.subscriptionsUpdate).toHaveBeenCalledTimes(1);
    // Charged at the token's instant, so the amount billed is the amount previewed.
    expect(h.subscriptionsUpdate.mock.calls[0]![1]).toStrictEqual({
      items: [{ id: 'si_1', price: 'price_pro_m' }],
      proration_behavior: 'always_invoice',
      proration_date: PRORATION,
    });
    // The key string is unchanged by the proration date.
    expect(h.subscriptionsUpdate.mock.calls[0]![2]).toEqual({
      idempotencyKey: 'admin:change-plan:sub_1:price_pro_m',
    });

    expect(h.logAdminAction).toHaveBeenCalledTimes(1);
    expect(h.logAdminAction).toHaveBeenCalledWith({
      admin: actor,
      action: 'subscription_plan_changed',
      resourceType: 'subscription',
      resourceId: 'sub_1',
      communityId: 1,
      oldValues: { plan: 'essentials', priceId: 'price_ess_m' },
      newValues: { plan: 'professional', priceId: 'price_pro_m', interval: 'month' },
      metadata: {
        via: 'agent_api',
        previewAmountDue: 4200,
        currency: 'usd',
        prorationDate: PRORATION,
        priceVerified: true,
      },
    });
  });

  it('re-previews with Stripe before charging and reports the figure as the PREVIEWED amount', async () => {
    const res = await confirm({ communityId: 1, planId: 'professional', previewToken: token() });

    expect(h.invoicesCreatePreview).toHaveBeenCalledTimes(1);
    // The token's instant, not the confirm's clock: the same request the owner approved.
    expect(h.invoicesCreatePreview).toHaveBeenCalledWith({
      subscription: 'sub_1',
      subscription_details: {
        items: [{ id: 'si_1', price: 'price_pro_m' }],
        proration_behavior: 'always_invoice',
        proration_date: PRORATION,
      },
    });
    // The re-preview runs before the one Stripe write.
    expect(h.invoicesCreatePreview.mock.invocationCallOrder[0]!).toBeLessThan(
      h.subscriptionsUpdate.mock.invocationCallOrder[0]!,
    );
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data).toEqual({
      after: { plan: 'professional', priceId: 'price_pro_m', interval: 'month' },
      previewAmountDue: 4200,
      currency: 'usd',
      priceVerified: true,
    });
    expect(data).not.toHaveProperty('amountDue');
  });

  it.each([
    ['one cent more', { amount_due: 4201, currency: 'usd' }],
    ['one cent less', { amount_due: 4199, currency: 'usd' }],
    ['a different currency', { amount_due: 4200, currency: 'eur' }],
  ])(
    'refuses with 409 PREVIEW_AMOUNT_CHANGED when Stripe now computes %s, and never charges',
    async (_name, now) => {
      h.previewInvoice.amount_due = now.amount_due;
      h.previewInvoice.currency = now.currency;
      const res = await confirm({ communityId: 1, planId: 'professional', previewToken: token() });

      expect(changePlan).not.toHaveBeenCalled();
      expect(h.subscriptionsUpdate).not.toHaveBeenCalled();
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe('PREVIEW_AMOUNT_CHANGED');
      expect(h.logAdminAction).not.toHaveBeenCalled();
    },
  );

  it('answers 409 PLAN_CHANGE_NOT_APPLIED and audits nothing when Stripe replays an earlier change', async () => {
    h.stripeState.replayUpdate = true;
    const res = await confirm({ communityId: 1, planId: 'professional', previewToken: token() });

    expect(changePlan).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(409);
    const { error } = await res.json();
    expect(error.code).toBe('PLAN_CHANGE_NOT_APPLIED');
    expect(error.message).toBe(
      'Stripe treated this as a repeat of a change made in the last 24 hours; nothing changed.',
    );
    expect(h.logAdminAction).not.toHaveBeenCalled();
  });

  it('answers 409 PLAN_CHANGE_RECENTLY_REQUESTED, never 500, when Stripe refuses a reused idempotency key', async () => {
    // A second agent change to the same price inside 24 hours carries a different
    // proration_date under the same key; Stripe refuses it without applying it.
    h.stripeState.updateError = new Stripe.errors.StripeIdempotencyError({
      type: 'idempotency_error',
      message: 'Keys for idempotent requests can only be used with the same parameters they were first used with.',
      statusCode: 400,
    });
    const res = await confirm({ communityId: 1, planId: 'professional', previewToken: token() });

    expect(h.subscriptionsUpdate).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(409);
    const { error } = await res.json();
    expect(error.code).toBe('PLAN_CHANGE_RECENTLY_REQUESTED');
    expect(error.message).toBe(
      'A change to this plan was requested in the last 24 hours; nothing was charged.',
    );
    expect(h.logAdminAction).not.toHaveBeenCalled();
  });

  // A renewal between preview and confirm puts the signed proration_date outside
  // the current period; Stripe rejects the request, so nothing is charged.
  it.each([
    ['the re-preview', () => { h.invoicesCreatePreview.mockRejectedValueOnce(stale()); }],
    ['the charge', () => { h.stripeState.updateError = stale(); }],
  ])('answers 409 PREVIEW_STALE, never 500, when Stripe rejects the pinned instant at %s', async (_where, arrange) => {
    arrange();
    const res = await confirm({ communityId: 1, planId: 'professional', previewToken: token() });

    expect(h.stripeState.updated).toBe(false);
    expect(res.status).toBe(409);
    const { error } = await res.json();
    expect(error.code).toBe('PREVIEW_STALE');
    expect(error.message).toBe(
      'The subscription changed since this preview (for example, it renewed), so Stripe refused it. Nothing was charged. Preview it again.',
    );
    expect(h.logAdminAction).not.toHaveBeenCalled();
  });

  it('leaves a 409 on the charge (another attempt with this key still running) a 500 that claims nothing, unaudited', async () => {
    h.stripeState.updateError = new Stripe.errors.StripeInvalidRequestError({
      type: 'invalid_request_error',
      code: 'idempotency_key_in_use',
      message: 'There is currently another in-progress request using this Idempotent Key.',
      statusCode: 409,
    });
    const res = await confirm({ communityId: 1, planId: 'professional', previewToken: token() });

    expect(res.status).toBe(500);
    expect((await res.json()).error.code).not.toMatch(/PREVIEW_STALE|PLAN_CHANGE_RECENTLY_REQUESTED/);
  });

  it('leaves a Stripe outage on the re-preview a 500 (control for the stale-preview mapping)', async () => {
    h.invoicesCreatePreview.mockRejectedValueOnce(
      new Stripe.errors.StripeAPIError({ type: 'api_error', message: "Something went wrong on Stripe's end." }),
    );
    const res = await confirm({ communityId: 1, planId: 'professional', previewToken: token() });

    expect(h.subscriptionsUpdate).not.toHaveBeenCalled();
    expect(res.status).toBe(500);
    expect(h.logAdminAction).not.toHaveBeenCalled();
  });

  it('leaves any other Stripe error on the write a 500 (control for the idempotency mapping)', async () => {
    h.stripeState.updateError = new Stripe.errors.StripeCardError({
      type: 'card_error',
      message: 'Your card was declined.',
    });
    const res = await confirm({ communityId: 1, planId: 'professional', previewToken: token() });

    expect(res.status).toBe(500);
    expect(h.logAdminAction).not.toHaveBeenCalled();
  });

  it('still audits a charge whose post-charge price read fails, flagged priceVerified: false', async () => {
    h.stripeState.retrieveErrorAfterUpdate = new Stripe.errors.StripeAPIError({
      type: 'api_error',
      message: 'Something went wrong on Stripe\'s end.',
    });
    const res = await confirm({ communityId: 1, planId: 'professional', previewToken: token() });

    expect(h.subscriptionsUpdate).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      after: { plan: 'professional', priceId: 'price_pro_m', interval: 'month' },
      previewAmountDue: 4200,
      currency: 'usd',
      priceVerified: false,
      message: 'Charged; could not confirm the new price in Stripe.',
    });
    expect(h.logAdminAction).toHaveBeenCalledTimes(1);
    expect(h.logAdminAction).toHaveBeenCalledWith({
      admin: actor,
      action: 'subscription_plan_changed',
      resourceType: 'subscription',
      resourceId: 'sub_1',
      communityId: 1,
      oldValues: { plan: 'essentials', priceId: 'price_ess_m' },
      newValues: { plan: 'professional', priceId: 'price_pro_m', interval: 'month' },
      metadata: {
        via: 'agent_api',
        previewAmountDue: 4200,
        currency: 'usd',
        prorationDate: PRORATION,
        priceVerified: false,
        priceCheckError: 'StripeAPIError',
      },
    });
  });

  it('never records the token in the audit entry', async () => {
    const previewToken = token();
    await confirm({ communityId: 1, planId: 'professional', previewToken });
    expect(JSON.stringify(h.logAdminAction.mock.calls)).not.toContain(previewToken);
  });

  it('refuses a token for another community and never changes the plan', async () => {
    const res = await confirm({
      communityId: 1,
      planId: 'professional',
      previewToken: token({ communityId: 2 }),
    });

    expect(changePlan).not.toHaveBeenCalled();
    expect(h.subscriptionsUpdate).not.toHaveBeenCalled();
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('PREVIEW_TOKEN_INVALID');
    expect(h.logAdminAction).not.toHaveBeenCalled();
  });

  it('refuses a token previewed for another plan and never changes the plan', async () => {
    const res = await confirm({
      communityId: 1,
      planId: 'professional',
      previewToken: token({ priceId: 'price_other_m' }),
    });

    expect(changePlan).not.toHaveBeenCalled();
    expect(h.subscriptionsUpdate).not.toHaveBeenCalled();
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('PREVIEW_TOKEN_INVALID');
  });

  it('refuses an expired token and never changes the plan', async () => {
    const res = await confirm({
      communityId: 1,
      planId: 'professional',
      previewToken: token({ expiresAt: NOW - 1 }),
    });

    expect(changePlan).not.toHaveBeenCalled();
    expect(h.subscriptionsUpdate).not.toHaveBeenCalled();
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('PREVIEW_TOKEN_EXPIRED');
  });

  it('answers 409 ALREADY_ON_PLAN when the subscription is already on the target price', async () => {
    const res = await confirm({
      communityId: 1,
      planId: 'essentials',
      previewToken: token({ priceId: 'price_ess_m' }),
    });

    expect(changePlan).not.toHaveBeenCalled();
    expect(h.subscriptionsUpdate).not.toHaveBeenCalled();
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('ALREADY_ON_PLAN');
  });

  it('asserts the Stripe mode before any Stripe call', async () => {
    process.env.STRIPE_EXPECTED_LIVEMODE = 'true';
    const res = await confirm({ communityId: 1, planId: 'professional', previewToken: token() });

    expect(stripeCallCount()).toBe(0);
    expect(changePlan).not.toHaveBeenCalled();
    expect(res.status).toBe(503);
  });

  it('answers the existing no-subscription error, unchanged, for a community with none', async () => {
    h.fixtures.communities = { data: { ...COMMUNITY, stripe_subscription_id: null }, error: null };
    const res = await confirm({ communityId: 1, planId: 'professional', previewToken: token() });

    expect(stripeCallCount()).toBe(0);
    expect(changePlan).not.toHaveBeenCalled();
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'This community has no Stripe subscription.',
    });
  });

  it('rejects a body with no token with 400 before touching Stripe', async () => {
    const res = await confirm({ communityId: 1, planId: 'professional' });
    expect(stripeCallCount()).toBe(0);
    expect(changePlan).not.toHaveBeenCalled();
    expect(res.status).toBe(400);
  });
});

describe('agent plan change: key gate', () => {
  it.each([
    ['preview', () => preview({ communityId: 1, planId: 'professional' })],
    ['confirm', () => confirm({ communityId: 1, planId: 'professional', previewToken: token() })],
  ])('%s answers 401 and touches nothing when the key is refused', async (_name, call) => {
    const { UnauthorizedError } = await import('@propertypro/shared/http');
    h.requireAgentKey.mockRejectedValue(new UnauthorizedError());
    const res = await call();
    expect(stripeCallCount()).toBe(0);
    expect(changePlan).not.toHaveBeenCalled();
    expect(res.status).toBe(401);
  });
});
