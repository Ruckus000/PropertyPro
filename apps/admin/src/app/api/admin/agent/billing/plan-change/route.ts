/**
 * POST /api/admin/agent/billing/plan-change — confirm a previewed plan change.
 *
 * AUTHZ: requireAgentKey() — the agent API's Bearer-key gate, first line.
 *
 * Charges the customer's card now (`changePlan` invoices the proration
 * immediately). Order, every refusal before the one Stripe write:
 *   1. key gate, body shape;
 *   2. `resolvePlanTarget` — community, subscription, Stripe mode (before any
 *      Stripe call), then the live subscription and target price;
 *   3. the preview token must verify against THAT community, subscription and
 *      price, unexpired (pure, no Stripe call);
 *   4. 409 `ALREADY_ON_PLAN` when the subscription is already on the target
 *      price, which also turns a replayed token into a refusal;
 *   5. the same Stripe preview the owner approved, run again at the token's
 *      `prorationDate` (the instant the preview prorated at, signed into the
 *      token): 409 `PREVIEW_AMOUNT_CHANGED` unless `amount_due` and currency
 *      match the token EXACTLY. With the instant pinned, time alone cannot move
 *      the figure; a renewal, a coupon change or a balance change inside the
 *      15 minutes still can, and then the owner previews again and sees the new
 *      figure. Cents are real money, so there is no tolerance;
 *   6. `changePlan` with that same `prorationDate`, so Stripe charges at the
 *      instant that was previewed, under the unchanged 24-hour idempotency key.
 *      The key leaves the date out, so a second agent change to the same price
 *      inside 24 hours sends different params under the same key: Stripe
 *      refuses it with an `idempotency_error` and charges nothing, answered
 *      here as 409 `PLAN_CHANGE_RECENTLY_REQUESTED`, never a 500;
 *   7. a fresh read of the subscription's price. If it is not the target,
 *      Stripe replayed an earlier identical change (§2 of `billing-actions`)
 *      and changed nothing: 409 `PLAN_CHANGE_NOT_APPLIED`, and no audit entry,
 *      because nothing happened to record. If the read itself FAILS, the card
 *      may already be charged, so the route does not throw: it audits the
 *      change with `priceVerified: false` and the error's code, and answers
 *      200 with `priceVerified: false` and a message saying so;
 *   8. one `subscription_plan_changed` audit entry, written here rather than
 *      through `billingActionRoute` (which holds the console session check).
 *
 * The response's `previewAmountDue` is the amount the owner approved, which
 * step 5 proved equal to Stripe's figure at the instant the charge uses. It is
 * not read back from the invoice Stripe raised.
 *
 * The token is never logged or audited.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { AppError } from '@propertypro/shared/http';

import { parseAdminBody } from '@/lib/api/parse-body';
import { withAdminErrorHandler } from '@/lib/api/with-error-handler';
import { logAdminAction } from '@/lib/audit/log-admin-action';
import { AGENT_AUDIT_METADATA, requireAgentKey } from '@/lib/auth/agent-key';
import { planChangeTokenKey, verifyPlanChangeToken } from '@/lib/auth/plan-change-token';
import {
  changePlan,
  previewProrationInvoice,
  readSubscriptionPriceId,
  resolvePlanTarget,
} from '@/lib/server/billing-actions';

export const dynamic = 'force-dynamic';

/**
 * stripe-node throws `StripeIdempotencyError` for an API error of type
 * `idempotency_error`; its `rawType` is that API type (stripe@20 `Error.js`).
 */
function isStripeIdempotencyError(err: unknown): boolean {
  return (err as { rawType?: unknown } | null)?.rawType === 'idempotency_error';
}

/** A short, secret-free name for why the post-charge read failed. */
function errorCodeOf(err: unknown): string {
  if (err instanceof AppError) return err.code;
  const e = err as { code?: unknown; type?: unknown } | null;
  if (typeof e?.code === 'string') return e.code;
  if (typeof e?.type === 'string') return e.type;
  return 'UNKNOWN';
}

const schema = z
  .object({
    communityId: z.number().int().positive(),
    planId: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[a-z0-9_]+$/, 'planId must be a lowercase plan identifier.'),
    previewToken: z.string().min(1).max(2048),
  })
  .strict();

export const POST = withAdminErrorHandler(async (request: NextRequest) => {
  const actor = await requireAgentKey(request);

  const parsed = await parseAdminBody(request, schema);
  if (parsed instanceof NextResponse) return parsed;
  const { communityId, planId } = parsed;

  const target = await resolvePlanTarget(communityId, planId);

  const preview = verifyPlanChangeToken(
    parsed.previewToken,
    { communityId, subscriptionId: target.subscriptionId, priceId: target.targetPriceId },
    planChangeTokenKey(),
  );

  if (target.currentPriceId === target.targetPriceId) {
    throw new AppError('The subscription is already on this plan.', 409, 'ALREADY_ON_PLAN');
  }

  const now = await previewProrationInvoice(target, preview.prorationDate);
  if (now.amountDue !== preview.amountDue || now.currency !== preview.currency) {
    throw new AppError(
      'Stripe now computes a different amount for this change than the one previewed. Preview it again and approve the new amount.',
      409,
      'PREVIEW_AMOUNT_CHANGED',
    );
  }

  let result: Awaited<ReturnType<typeof changePlan>>;
  try {
    result = await changePlan(communityId, { planId, prorationDate: preview.prorationDate });
  } catch (err) {
    if (isStripeIdempotencyError(err)) {
      throw new AppError(
        'A change to this plan was requested in the last 24 hours; nothing was charged.',
        409,
        'PLAN_CHANGE_RECENTLY_REQUESTED',
      );
    }
    throw err;
  }

  // From here the card may have been charged, so nothing below may end in an
  // unaudited error.
  let priceCheck:
    | { priceVerified: true; livePriceId: string | null }
    | { priceVerified: false; priceCheckError: string };
  try {
    priceCheck = { priceVerified: true, livePriceId: await readSubscriptionPriceId(result.subscriptionId) };
  } catch (err) {
    priceCheck = { priceVerified: false, priceCheckError: errorCodeOf(err) };
  }
  if (priceCheck.priceVerified && priceCheck.livePriceId !== target.targetPriceId) {
    throw new AppError(
      'Stripe treated this as a repeat of a change made in the last 24 hours; nothing changed.',
      409,
      'PLAN_CHANGE_NOT_APPLIED',
    );
  }

  await logAdminAction({
    admin: actor,
    action: 'subscription_plan_changed',
    resourceType: 'subscription',
    resourceId: result.subscriptionId,
    communityId,
    oldValues: result.before,
    newValues: result.after,
    metadata: {
      ...AGENT_AUDIT_METADATA,
      previewAmountDue: preview.amountDue,
      currency: preview.currency,
      prorationDate: preview.prorationDate,
      ...(priceCheck.priceVerified
        ? { priceVerified: true }
        : { priceVerified: false, priceCheckError: priceCheck.priceCheckError }),
    },
  });

  return NextResponse.json({
    data: {
      after: result.after,
      previewAmountDue: preview.amountDue,
      currency: preview.currency,
      priceVerified: priceCheck.priceVerified,
      ...(priceCheck.priceVerified
        ? {}
        : { message: 'Charged; could not confirm the new price in Stripe.' }),
    },
  });
});
