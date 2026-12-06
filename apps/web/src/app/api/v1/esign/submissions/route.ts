import crypto from 'node:crypto';
import { runRoute } from '@propertypro/api-contract';
import { z } from 'zod';
import { withErrorHandler } from '@/lib/api/error-handler';
import { requireAuthenticatedUserId } from '@/lib/api/auth';
import { requireCommunityMembership } from '@/lib/api/community-membership';
import { ValidationError } from '@/lib/api/errors';
import { parseCommunityIdFromBody } from '@/lib/finance/request';
import { resolveEffectiveCommunityId } from '@/lib/api/tenant-context';
import { requireEsignRecordRead, requireEsignSend } from '@/lib/esign/esign-route-helpers';
import { getSupportScope } from '@/lib/support/support-scope';
import { assertCommunityOwnedStoragePath } from '@/lib/services/storage-validators';
import { requireEntitledForAdminRead } from '@/lib/middleware/read-entitlement-guard';
import { assertNotDemoGrace } from '@/lib/middleware/demo-grace-guard';
import {
  createSubmission,
  findReplayedSubmission,
  getTemplate,
  listSubmissionPage,
  toDetailSigners,
} from '@/lib/services/esign-service';
import { starterReferenceFor } from '@/lib/esign/request-id';
import { assertFieldsOnPages, inspectStoredPdf } from '@/lib/services/esign/send-checks';
import {
  consumeStarterRenderBudget,
  defaultStarterSubject,
  isStarterDocumentInUse,
  renderStarterForCommunity,
} from '@/lib/services/esign/starter-render';
import { deleteStarterDocument, uploadStarterDocument } from '@/lib/services/esign-pdf-service';
import { STARTER_ROLE } from '@/lib/esign/starters/definitions';
import type { CreateSubmissionInput } from '@/lib/services/esign/types';
import type { EsignSubmissionStatus } from '@propertypro/shared';
import {
  esignSubmissionsCreateContract,
  esignSubmissionsListContract,
  type CreateSubmissionBody,
} from './contract';

const pageQuerySchema = z.object({
  cursor: z.string().min(1).max(256).optional(),
  pageSize: z.coerce.number().int().positive().optional(),
});

const listStatusSchema = z.enum([
  'pending',
  'processing',
  'completed',
  'processing_failed',
  'declined',
  'expired',
  'cancelled',
]);

export const GET = withErrorHandler(
  runRoute(esignSubmissionsListContract, async ({ query, req }) => {
    const actorUserId = await requireAuthenticatedUserId();
    const communityId = resolveEffectiveCommunityId(req, query.communityId);
    const membership = await requireCommunityMembership(communityId, actorUserId);

    await requireEsignRecordRead(membership);
    // Lapsed communities lose admin reads (residents unaffected — guard short-circuits).
    await requireEntitledForAdminRead(communityId, membership);

    const { searchParams } = new URL(req.url);
    // `||`, not `??`: an empty `?cursor=` is a missing one, not an invalid one.
    const page = pageQuerySchema.safeParse({
      cursor: searchParams.get('cursor') || undefined,
      pageSize: searchParams.get('pageSize') || undefined,
    });
    if (!page.success) throw new ValidationError('Invalid query parameters');
    const rawStatus = searchParams.get('status');

    let status: EsignSubmissionStatus | undefined;
    if (rawStatus) {
      const parsed = listStatusSchema.safeParse(rawStatus);
      if (!parsed.success) {
        throw new ValidationError('Invalid status filter', {
          fields: [{
            field: 'status',
            message: `status must be one of: ${listStatusSchema.options.join(', ')}`,
          }],
        });
      }
      status = parsed.data as EsignSubmissionStatus;
    }

    // Signers ride along: the screen needs the progress column and a filter
    // that matches on a signer's name or email, which a per-row fetch could not answer.
    const result = await listSubmissionPage(
      communityId,
      { ...page.data, status },
      { userId: actorUserId, support: getSupportScope(req.headers) !== null },
    );
    return { data: result.data, pagination: result.pagination };
  }),
);

export const POST = withErrorHandler(
  runRoute(esignSubmissionsCreateContract, async ({ body, req }) => {
    const actorUserId = await requireAuthenticatedUserId();
    const communityId = parseCommunityIdFromBody(req, body.communityId);
    await assertNotDemoGrace(communityId);
    const membership = await requireCommunityMembership(communityId, actorUserId);

    await requireEsignSend(communityId, membership);

    // The same key again means the first press already made this request, so
    // hand it back before reading any PDF. A race between two presses is
    // still settled by the database in `createSubmission`.
    if (body.requestKey) {
      const existing = await findReplayedSubmission(communityId, actorUserId, body.requestKey);
      if (existing) {
        return {
          submission: existing.submission,
          signers: toDetailSigners(existing.signers, existing.submission),
          delivery: null,
          replayed: true,
        };
      }
    }

    // A request that carries its own document arrived by the same presigned
    // upload a template's PDF does, so the server has seen neither the path nor
    // the bytes. Re-check both, exactly as `POST /esign/templates` does — a
    // send is as good a way to bind a foreign path or non-PDF bytes as a save.
    // A request naming a template needs neither: its path was checked when the
    // template was created.
    if (body.document) {
      assertCommunityOwnedStoragePath(
        body.document.sourceDocumentPath,
        communityId,
        'esign-templates',
      );
    }

    if (body.starter) {
      return sendStarter(body, communityId, actorUserId, membership.isDemo, req.headers.get('x-request-id'));
    }

    // The file must be a PDF the signing flow can finish (not password-protected
    // or damaged) and every field must sit on a page it has, or the request
    // would go out and could never be completed. The template, when there is
    // one, is read once here and handed on, so the file checked is the file sent.
    const template = body.document ? null : await getTemplate(communityId, body.templateId as number);
    const pdfToCheck = body.document
      ? { path: body.document.sourceDocumentPath, schema: body.document.fieldsSchema }
      : template?.sourceDocumentPath && template.fieldsSchema
        ? { path: template.sourceDocumentPath, schema: template.fieldsSchema }
        : null;
    if (pdfToCheck) {
      const { pageCount } = await inspectStoredPdf('documents', pdfToCheck.path, {
        deleteIfNotPdf: Boolean(body.document),
      });
      assertFieldsOnPages(pdfToCheck.schema, pageCount);
    }

    const requestId = req.headers.get('x-request-id');
    const created = await createSubmission(
      communityId,
      actorUserId,
      {
        templateId: body.templateId,
        document: body.document,
        signers: body.signers,
        signingOrder: body.signingOrder,
        sendEmail: body.sendEmail,
        requireCode: body.requireCode,
        expiresAt: body.expiresAt,
        messageSubject: body.messageSubject,
        messageBody: body.messageBody,
        requestKey: body.requestKey,
      },
      requestId,
      { template },
    );
    return { ...created, signers: toDetailSigners(created.signers, created.submission) };
  }),
);

/**
 * A starter form: the server draws the PDF for this one resident and stores it
 * under the starter folder, which the `document` branch refuses as a source
 * (it pins `esign-templates`). A send that does not go out takes its file back.
 */
async function sendStarter(
  body: CreateSubmissionBody,
  communityId: number,
  actorUserId: string,
  isDemo: boolean,
  requestId: string | null,
) {
  const starter = body.starter!;
  const signer = body.signers[0];
  if (body.signers.length !== 1 || !signer || signer.role !== STARTER_ROLE) {
    throw new ValidationError('A starter form is signed by one resident.', {
      fields: [{ field: 'signers', message: 'Send a starter form to one resident.' }],
    });
  }
  await consumeStarterRenderBudget(actorUserId);
  // The form prints the request's reference, so its id is fixed before drawing:
  // a send with no request key gets one here.
  const requestKey = body.requestKey ?? crypto.randomUUID();
  const rendered = await renderStarterForCommunity(
    communityId,
    isDemo,
    starter.key,
    { signerName: signer.name, unit: starter.unit, details: starter.details },
    starterReferenceFor(communityId, actorUserId, requestKey),
  );

  const sourceDocumentPath = await uploadStarterDocument(communityId, rendered.render.pdfBytes);
  const input: CreateSubmissionInput = {
    document: { name: rendered.render.title, sourceDocumentPath, fieldsSchema: rendered.render.fieldsSchema },
    starter: {
      key: rendered.definition.key,
      code: rendered.definition.code,
      communityType: rendered.communityType,
      fingerprint: rendered.render.fingerprint,
      draft: rendered.availability === 'draft',
      unit: rendered.stored.unit,
      details: rendered.stored.details,
    },
    // The name printed on the form is the name the request records.
    signers: [{ ...signer, name: rendered.stored.signerName }],
    signingOrder: 'parallel',
    // A draft's words were never reviewed by an attorney, so the app never
    // emails one: a demo community could otherwise put unreviewed wording, under
    // its own association's name, in a real person's inbox. The manager can
    // still copy the signing link for a walk-through.
    sendEmail: rendered.availability === 'draft' ? false : body.sendEmail,
    requireCode: body.requireCode,
    expiresAt: body.expiresAt,
    messageSubject: body.messageSubject || defaultStarterSubject(rendered),
    // The form's words as text, so the signing page carries them as real text.
    messageBody: [body.messageBody, rendered.textCopy].filter(Boolean).join('\n\n'),
    requestKey,
  };

  let created: Awaited<ReturnType<typeof createSubmission>>;
  try {
    created = await createSubmission(communityId, actorUserId, input, requestId, { template: null });
  } catch (error) {
    // Only when no request holds the file: an error can surface after the
    // request committed (a lost acknowledgement), and that request needs it.
    if (!(await isStarterDocumentInUse(communityId, sourceDocumentPath))) {
      await deleteStarterDocument(sourceDocumentPath);
    }
    throw error;
  }
  // A repeated press that lost the race: the first press's request has its own file.
  if (created.replayed) await deleteStarterDocument(sourceDocumentPath);
  return { ...created, signers: toDetailSigners(created.signers, created.submission) };
}
