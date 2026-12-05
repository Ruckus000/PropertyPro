/**
 * E-sign service: file a completed request's signed PDF into Documents.
 *
 * The owner decided (2026-11-30) that a completed request is filed automatically
 * as a MANAGERS-ONLY record, and that sharing it with owners stays a separate,
 * deliberate step. The house mechanism for exactly that is a draft document:
 * `posted_at` NULL is visible to managers only, and never reaches owners,
 * tenants, the public site, search, digests, notifications or the compliance
 * checklist (`document-drafts.integration.test.ts` is the leak matrix). Posting
 * it with the library's own control is the deliberate step.
 *
 * Filed once: `esign_submissions.linked_document_id` records the document, and
 * is set only while it is still NULL. Nothing in here throws, so a filing
 * problem never undoes or fails a completed request; it is written as a
 * `filing_failed` event and the request detail offers "File in Documents"
 * (`finalizeSubmission`), which runs this again.
 */
import {
  communities,
  createScopedClient,
  documentCategories,
  documents,
  esignEvents,
  esignSubmissions,
  esignTemplates,
  logAuditEvent,
} from '@propertypro/db';
// AUTHZ: downloads the signed PDF at the path stored on this community's own completed submission row
import { createAdminClient } from '@propertypro/db/supabase/admin';
import { and, eq, isNull } from '@propertypro/db/filters';
import type { CommunityType, EsignSubmissionStatus } from '@propertypro/shared';
import { findStarterForm } from '@/lib/esign/starters/definitions';
import { UnprocessableEntityError } from '@/lib/api/errors';
import { createUploadedDocument } from '@/lib/documents/create-uploaded-document';
import { validateFile } from '@/lib/utils/file-validation';
import { findStarterOfRequest } from './starter-render';

type Row = Record<string, unknown>;

/** "Dec 5, 2026", on the community's calendar. */
function completedOn(value: unknown, timeZone: string): string | null {
  const date = value instanceof Date ? value : typeof value === 'string' ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  try {
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' }).format(date);
  }
}

/**
 * The category a starter form's signed copy is filed in, looked up by name in
 * this community. Null for any other request, or when the community has no
 * category by that name (filing never fails for want of one).
 */
async function starterCategoryId(
  scoped: ReturnType<typeof createScopedClient>,
  communityId: number,
  submissionId: number,
  communityType: CommunityType,
): Promise<number | null> {
  const starter = await findStarterOfRequest(communityId, submissionId);
  const name = starter ? findStarterForm(starter.key)?.filingCategory[communityType] : undefined;
  if (!name) return null;
  const rows = (await scoped.selectFrom(
    documentCategories,
    { id: documentCategories.id, name: documentCategories.name },
    and(eq(documentCategories.name, name), isNull(documentCategories.deletedAt)),
  )) as Array<{ id: number }>;
  return rows[0]?.id ?? null;
}

export type FilingResult =
  | { filed: true; documentId: number }
  | { filed: false; reason: 'not_completed' | 'failed' };

export async function fileSignedRecord(
  communityId: number,
  submissionId: number,
): Promise<FilingResult> {
  const scoped = createScopedClient(communityId);
  // A document made but never linked is taken back out, so a retry cannot leave two.
  let createdId: number | null = null;
  try {
    const sub = (await scoped.selectFrom(esignSubmissions, {}, eq(esignSubmissions.id, submissionId)))[0] as
      | Row
      | undefined;
    const signedPath = sub?.signedDocumentPath as string | null | undefined;
    if (!sub || sub.status !== 'completed' || !signedPath) return { filed: false, reason: 'not_completed' };
    if (sub.linkedDocumentId != null) return { filed: true, documentId: Number(sub.linkedDocumentId) };

    const { data, error } = await createAdminClient().storage.from('documents').download(signedPath);
    if (error || !data) throw new Error(`signed document unavailable: ${error?.message ?? 'empty'}`);
    const bytes = new Uint8Array(await data.arrayBuffer());
    const checked = await validateFile(bytes, bytes.byteLength);
    if (!checked.ok || checked.type?.mime !== 'application/pdf') {
      throw new Error(`signed document is not a PDF: ${checked.error ?? 'unknown type'}`);
    }

    const templateId = sub.templateId as number | null;
    const template =
      templateId != null
        ? ((await scoped.selectFrom(esignTemplates, { name: esignTemplates.name }, eq(esignTemplates.id, templateId)))[0] as
            | { name: string }
            | undefined)
        : undefined;
    const name =
      (sub.messageSubject as string | null)?.trim() || template?.name?.trim() || `Signature request ${submissionId}`;
    const community = (await scoped.selectFrom(
      communities,
      { timezone: communities.timezone, communityType: communities.communityType },
      eq(communities.id, communityId),
    ))[0] as { timezone: string | null; communityType: CommunityType } | undefined;
    // The date it was completed tells two filed copies of the same form apart.
    const date = completedOn(sub.completedAt, community?.timezone || 'America/New_York');
    const categoryId = community ? await starterCategoryId(scoped, communityId, submissionId, community.communityType) : null;

    // A live document already at this path is an earlier attempt that failed after
    // its insert: adopt it rather than file a second copy.
    const orphan = (await scoped.selectFrom(documents, { id: documents.id }, eq(documents.filePath, signedPath)))[0] as
      | { id: number }
      | undefined;
    const documentId = orphan
      ? orphan.id
      : Number(
          (
            await createUploadedDocument({
              userId: sub.createdBy as string,
              communityId,
              title: date ? `${name}, ${date} (signed)` : `${name} (signed)`,
              categoryId,
              description: `Signed through E-Sign, request ${submissionId}. Filed automatically. Only managers can see it until it is posted.`,
              filePath: signedPath,
              fileName: signedPath.split('/').pop() ?? `signed-${submissionId}.pdf`,
              fileSize: bytes.byteLength,
              measured: { byteLength: bytes.byteLength, mime: 'application/pdf' },
              sourceType: 'library',
              // The managers-only guarantee. Both, so neither alone is load-bearing.
              draft: true,
              sendDocumentNotifications: false,
            })
          ).document.id,
        );
    if (!orphan) createdId = documentId;

    const linked = await scoped.update(
      esignSubmissions,
      { linkedDocumentId: documentId },
      and(eq(esignSubmissions.id, submissionId), isNull(esignSubmissions.linkedDocumentId)),
    );
    if (linked.length === 0) {
      // Another attempt filed it between our read and this write: keep theirs, and
      // take ours back out unless theirs is ours (it adopted our draft).
      const winner = (await scoped.selectFrom(
        esignSubmissions,
        { linkedDocumentId: esignSubmissions.linkedDocumentId },
        eq(esignSubmissions.id, submissionId),
      ))[0] as { linkedDocumentId: number | null } | undefined;
      if (createdId !== null && winner?.linkedDocumentId !== createdId) {
        await scoped.softDelete(documents, eq(documents.id, createdId));
      }
      createdId = null;
      return winner?.linkedDocumentId != null
        ? { filed: true, documentId: winner.linkedDocumentId }
        : { filed: false, reason: 'failed' };
    }
    createdId = null;
    try {
      await scoped.insert(esignEvents, {
        communityId,
        submissionId,
        eventType: 'filed_in_documents',
        eventData: { documentId },
      });
    } catch {
      // Filed and linked; only the history line is missing.
    }
    return { filed: true, documentId };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error('[esign-filing] could not file the signed document', { submissionId, error: detail });
    try {
      if (createdId !== null) await scoped.softDelete(documents, eq(documents.id, createdId));
    } catch {
      // Left as a managers-only draft; the console line above names the request.
    }
    try {
      await scoped.insert(esignEvents, {
        communityId,
        submissionId,
        eventType: 'filing_failed',
        eventData: { message: 'The signed document could not be filed in Documents.' },
      });
    } catch {
      // The console line above is the record when even the event cannot be written.
    }
    return { filed: false, reason: 'failed' };
  }
}

/**
 * The finishing step a completed request can still be missing: its signed PDF
 * filed in Documents. Filing failed, or the request completed before filing existed.
 */
export async function fileCompletedRequest(
  communityId: number,
  submissionId: number,
  actor: { userId: string; requestId?: string | null },
): Promise<{ status: EsignSubmissionStatus }> {
  await logAuditEvent({
    userId: actor.userId,
    action: 'esign_submission_finalize_retried',
    resourceType: 'esign_submission',
    resourceId: String(submissionId),
    communityId,
    metadata: { requestId: actor.requestId ?? null, step: 'file_in_documents' },
  });
  const result = await fileSignedRecord(communityId, submissionId);
  if (!result.filed) {
    throw new UnprocessableEntityError(
      "We couldn't file the signed document in Documents. It is still saved here. Please try again in a moment.",
    );
  }
  return { status: 'completed' };
}
