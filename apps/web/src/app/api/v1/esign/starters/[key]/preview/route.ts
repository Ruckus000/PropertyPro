import { withErrorHandler } from '@/lib/api/error-handler';
import { requireAuthenticatedUserId } from '@/lib/api/auth';
import { requireCommunityMembership } from '@/lib/api/community-membership';
import { runRoute } from '@/lib/api/run-route';
import { requireEsignSend } from '@/lib/esign/esign-route-helpers';
import { assertNotDemoGrace } from '@/lib/middleware/demo-grace-guard';
import { consumeStarterRenderBudget, renderStarterForCommunity } from '@/lib/services/esign/starter-render';
import { esignStarterPreviewContract } from './contract';

/**
 * The same checks as a send: a preview is a send's first half, and showing a
 * form a community may not send would promise something the send refuses.
 */
export const POST = withErrorHandler(
  runRoute(esignStarterPreviewContract, async ({ params, body, communityId }) => {
    const actorUserId = await requireAuthenticatedUserId();
    await assertNotDemoGrace(communityId);
    const membership = await requireCommunityMembership(communityId, actorUserId);
    await requireEsignSend(communityId, membership);
    await consumeStarterRenderBudget(actorUserId);

    const rendered = await renderStarterForCommunity(communityId, membership.isDemo, params.key, {
      signerName: body.signerName,
      unit: body.unit,
      details: body.details,
    }, null);
    return {
      title: rendered.render.title,
      fingerprint: rendered.render.fingerprint,
      draft: rendered.availability === 'draft',
      pdfBase64: Buffer.from(rendered.render.pdfBytes).toString('base64'),
    };
  }),
);
