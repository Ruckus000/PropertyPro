/**
 * POST /api/admin/agent/billing/plan-change/preview — what a plan change would cost.
 *
 * AUTHZ: requireAgentKey() — the agent API's Bearer-key gate, first line.
 *
 * Read-only: asks Stripe for the proration invoice `changePlan` would raise and
 * returns it with a `previewToken` that the confirm route requires. The preview
 * prorates at one instant (`prorationDate`, Unix seconds, taken here) and that
 * instant is signed into the token: the confirm re-previews and charges at it,
 * so the amount the owner approves is the amount charged. The Stripe
 * mode is asserted before any Stripe call (inside `resolvePlanTarget`). Not
 * audited, as no read is.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { parseAdminBody } from '@/lib/api/parse-body';
import { withAdminErrorHandler } from '@/lib/api/with-error-handler';
import { requireAgentKey } from '@/lib/auth/agent-key';
import {
  PLAN_CHANGE_TOKEN_TTL_MS,
  planChangeTokenKey,
  signPlanChangeToken,
} from '@/lib/auth/plan-change-token';
import { previewPlanChange } from '@/lib/server/billing-actions';

export const dynamic = 'force-dynamic';

/** Same bounds as the console's change-plan route. */
const schema = z
  .object({
    communityId: z.number().int().positive(),
    planId: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[a-z0-9_]+$/, 'planId must be a lowercase plan identifier.'),
  })
  .strict();

export const POST = withAdminErrorHandler(async (request: NextRequest) => {
  await requireAgentKey(request);

  const parsed = await parseAdminBody(request, schema);
  if (parsed instanceof NextResponse) return parsed;

  const prorationDate = Math.floor(Date.now() / 1000);
  const preview = await previewPlanChange(parsed.communityId, parsed.planId, prorationDate);

  const expiresAt = Date.now() + PLAN_CHANGE_TOKEN_TTL_MS;
  const previewToken = signPlanChangeToken(
    {
      communityId: parsed.communityId,
      subscriptionId: preview.subscriptionId,
      priceId: preview.targetPriceId,
      amountDue: preview.amountDueNow,
      currency: preview.currency,
      prorationDate,
      expiresAt,
    },
    planChangeTokenKey(),
  );

  return NextResponse.json({
    data: { ...preview, previewToken, expiresAt: new Date(expiresAt).toISOString() },
  });
});
