/**
 * E-sign service: what the sender's screens read.
 *
 * Every signer and request that leaves here is built field by field from an
 * explicit column list, never spread from a row. A signer's row carries the
 * signing link, what they signed (a signature is a picture of their handwriting)
 * and the hashes behind the emailed code; none of those may reach a response,
 * and a row that gains a column tomorrow must not carry it out by accident.
 * The one link a list may show is the caller's own, as `ownSlug`.
 */
import {
  createScopedClient,
  esignEvents,
  esignSigners,
  esignSubmissions,
  esignTemplates,
  paginate,
  users,
} from '@propertypro/db';
import { and, asc, eq, gte, inArray, isNull, lt, or, type SQL } from '@propertypro/db/filters';
import type { EsignSubmissionStatus } from '@propertypro/shared';
import { NotFoundError } from '@/lib/api/errors';
import { signersThen } from '@/lib/esign/event-labels';
import { describeCode } from './access';
import { withEffectiveStatus } from './helpers';
import { logFailure } from './log';
import {
  type EsignEventRecord,
  type EsignSignerRecord,
  type EsignSubmissionRecord,
  type EsignTemplateRecord,
} from './types';

type Row = Record<string, unknown>;

// ---------------------------------------------------------------------------
// Signers
// ---------------------------------------------------------------------------

/**
 * The signer columns a list reads: the link (only to build `ownSlug`), no
 * `signedValues`, no code or access columns but the waiver. Built on call, not at
 * import, so a test that mocks the db package need not define every table.
 */
const listSignerColumns = () => ({
  id: esignSigners.id,
  submissionId: esignSigners.submissionId,
  userId: esignSigners.userId,
  name: esignSigners.name,
  email: esignSigners.email,
  role: esignSigners.role,
  status: esignSigners.status,
  sortOrder: esignSigners.sortOrder,
  slug: esignSigners.slug,
  completedAt: esignSigners.completedAt,
  lastReminderAt: esignSigners.lastReminderAt,
  reminderCount: esignSigners.reminderCount,
  codeWaivedAt: esignSigners.codeWaivedAt,
});

/** What the detail needs to say where a signer is with the code. Read here, never returned. */
const detailSignerColumns = () => ({
  id: esignSigners.id,
  userId: esignSigners.userId,
  name: esignSigners.name,
  email: esignSigners.email,
  role: esignSigners.role,
  status: esignSigners.status,
  sortOrder: esignSigners.sortOrder,
  completedAt: esignSigners.completedAt,
  lastReminderAt: esignSigners.lastReminderAt,
  reminderCount: esignSigners.reminderCount,
  codeWaivedAt: esignSigners.codeWaivedAt,
  codeHash: esignSigners.codeHash,
  codeExpiresAt: esignSigners.codeExpiresAt,
  codeSentAt: esignSigners.codeSentAt,
  codeAttempts: esignSigners.codeAttempts,
  codeSends: esignSigners.codeSends,
  codeFailures: esignSigners.codeFailures,
  accessExpiresAt: esignSigners.accessExpiresAt,
});

export interface ListSigner {
  id: number;
  userId: string | null;
  name: string | null;
  email: string;
  role: string;
  status: string;
  sortOrder: number;
  /** The signing link, only on the row that is the caller's own. */
  ownSlug: string | null;
  codeWaived: boolean;
  completedAt: Date | null;
  lastReminderAt: Date | null;
  reminderCount: number;
}

export type CodeState = 'none' | 'sent' | 'verified' | 'locked_out';

export interface DetailSigner {
  id: number;
  userId: string | null;
  name: string | null;
  email: string;
  role: string;
  status: string;
  sortOrder: number;
  completedAt: Date | null;
  lastReminderAt: Date | null;
  reminderCount: number;
  codeWaived: boolean;
  codeState: CodeState;
}

/** Whoever is looking: the list shows them their own signing link and nobody else's. */
export interface Viewer {
  userId: string;
  email: string | null;
  /** A support session acting as this person never sees a link. */
  support: boolean;
}

function codeStateOf(
  submission: Pick<EsignSubmissionRecord, 'requireCode'>,
  row: Row,
  now: Date,
): CodeState {
  if (submission.requireCode !== true || row.codeWaivedAt) return 'none';
  const described = describeCode(row as unknown as EsignSignerRecord, true, now);
  if (described.lockedOut) return 'locked_out';
  const accessUntil = row.accessExpiresAt ? new Date(row.accessExpiresAt as Date).getTime() : 0;
  if (accessUntil > now.getTime()) return 'verified';
  return described.codeOut ? 'sent' : 'none';
}

/** One signer as the sender's detail shows them. Any row with the detail columns will do; extra columns are dropped. */
export function toDetailSigner(
  row: Row,
  submission: Pick<EsignSubmissionRecord, 'requireCode'>,
  now: Date = new Date(),
): DetailSigner {
  return {
    id: row.id as number,
    userId: (row.userId as string | null) ?? null,
    name: (row.name as string | null) ?? null,
    email: row.email as string,
    role: row.role as string,
    status: row.status as string,
    sortOrder: row.sortOrder as number,
    completedAt: (row.completedAt as Date | null) ?? null,
    lastReminderAt: (row.lastReminderAt as Date | null) ?? null,
    reminderCount: (row.reminderCount as number | undefined) ?? 0,
    codeWaived: Boolean(row.codeWaivedAt),
    codeState: codeStateOf(submission, row, now),
  };
}

export function toDetailSigners(
  rows: readonly Row[],
  submission: Pick<EsignSubmissionRecord, 'requireCode'>,
): DetailSigner[] {
  const now = new Date();
  return [...rows]
    .sort((a, b) => (a.sortOrder as number) - (b.sortOrder as number) || (a.id as number) - (b.id as number))
    .map((row) => toDetailSigner(row, submission, now));
}

function isOwnRow(row: Row, viewer: Viewer): boolean {
  if (viewer.support) return false;
  if (row.userId && row.userId === viewer.userId) return true;
  const mine = viewer.email?.trim().toLowerCase();
  return Boolean(mine) && String(row.email).trim().toLowerCase() === mine;
}

export function toListSigner(row: Row, viewer: Viewer): ListSigner {
  return {
    id: row.id as number,
    userId: (row.userId as string | null) ?? null,
    name: (row.name as string | null) ?? null,
    email: row.email as string,
    role: row.role as string,
    status: row.status as string,
    sortOrder: row.sortOrder as number,
    ownSlug: isOwnRow(row, viewer) ? ((row.slug as string | null) ?? null) : null,
    codeWaived: Boolean(row.codeWaivedAt),
    completedAt: (row.completedAt as Date | null) ?? null,
    lastReminderAt: (row.lastReminderAt as Date | null) ?? null,
    reminderCount: (row.reminderCount as number | undefined) ?? 0,
  };
}

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

export interface ListRow {
  id: number;
  externalId: string;
  templateId: number | null;
  /** Null for a one-off send, which has no template to name. */
  templateName: string | null;
  status: string;
  effectiveStatus: EsignSubmissionStatus;
  signingOrder: string;
  sendEmail: boolean;
  requireCode: boolean;
  expiresAt: Date | null;
  completedAt: Date | null;
  signedDocumentPath: string | null;
  messageSubject: string | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  signers: ListSigner[];
}

/** Built field by field: the layout, the message and the source file stay out of a list. */
function toListRow(
  submission: EsignSubmissionRecord & { effectiveStatus: EsignSubmissionStatus },
  templateName: string | null,
  signers: ListSigner[],
): ListRow {
  return {
    id: submission.id,
    externalId: submission.externalId,
    templateId: submission.templateId ?? null,
    templateName,
    status: submission.status,
    effectiveStatus: submission.effectiveStatus,
    signingOrder: submission.signingOrder,
    sendEmail: submission.sendEmail,
    requireCode: submission.requireCode === true,
    expiresAt: submission.expiresAt ?? null,
    completedAt: submission.completedAt ?? null,
    signedDocumentPath: submission.signedDocumentPath ?? null,
    messageSubject: submission.messageSubject ?? null,
    createdBy: submission.createdBy,
    createdAt: submission.createdAt,
    updatedAt: submission.updatedAt,
    signers,
  };
}

/**
 * `pending` and `expired` are both stored as `pending`; what tells them apart is
 * the expiry, so the split is made in SQL and a page is never short because the
 * filter ran after it was cut.
 */
function statusWhere(status: EsignSubmissionStatus | undefined, now: Date): SQL | undefined {
  if (!status) return undefined;
  if (status === 'pending') {
    return and(
      eq(esignSubmissions.status, 'pending'),
      or(isNull(esignSubmissions.expiresAt), gte(esignSubmissions.expiresAt, now)),
    );
  }
  if (status === 'expired') {
    return and(eq(esignSubmissions.status, 'pending'), lt(esignSubmissions.expiresAt, now));
  }
  return eq(esignSubmissions.status, status);
}

async function lookUpViewerEmail(communityId: number, userId: string): Promise<string | null> {
  try {
    const rows = (await createScopedClient(communityId)
      .selectFrom(users, { id: users.id, email: users.email }, eq(users.id, userId))
      .limit(1)) as Row[];
    return typeof rows[0]?.email === 'string' ? rows[0].email : null;
  } catch (error) {
    // Costs the caller their own link, not the page.
    logFailure('[esign-service] could not look up the viewer email', error);
    return null;
  }
}

/**
 * One page of requests, newest first, each with its signers and template name.
 * Three queries however many rows: the page, its signers, its template names.
 */
export async function listSubmissionPage(
  communityId: number,
  input: { cursor?: string; pageSize?: number; status?: EsignSubmissionStatus },
  viewer: { userId: string; support: boolean },
): Promise<{
  data: ListRow[];
  pagination: { nextCursor: string | null; hasMore: boolean; pageSize: number };
}> {
  const scoped = createScopedClient(communityId);
  const page = await paginate<Row>(
    scoped,
    esignSubmissions,
    { cursor: input.cursor, pageSize: input.pageSize },
    { where: statusWhere(input.status, new Date()) },
  );
  if (page.data.length === 0) return { data: [], pagination: page.pagination };

  const submissions = page.data.map((row) => withEffectiveStatus(row as unknown as EsignSubmissionRecord));
  const signerRows = (await scoped.selectFrom(
    esignSigners,
    listSignerColumns(),
    inArray(esignSigners.submissionId, submissions.map((s) => s.id)),
  )) as Row[];

  const email = viewer.support ? null : await lookUpViewerEmail(communityId, viewer.userId);
  const who: Viewer = { userId: viewer.userId, email, support: viewer.support };
  const bySubmission = new Map<number, ListSigner[]>();
  for (const row of signerRows) {
    const list = bySubmission.get(row.submissionId as number) ?? [];
    list.push(toListSigner(row, who));
    bySubmission.set(row.submissionId as number, list);
  }
  for (const list of bySubmission.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  }

  const templateIds = [
    ...new Set(submissions.map((s) => s.templateId).filter((id): id is number => typeof id === 'number')),
  ];
  const names = new Map<number, string>();
  if (templateIds.length > 0) {
    const templateRows = (await scoped.selectFrom(
      esignTemplates,
      { id: esignTemplates.id, name: esignTemplates.name },
      inArray(esignTemplates.id, templateIds),
    )) as Row[];
    for (const row of templateRows) names.set(row.id as number, row.name as string);
  }

  return {
    data: submissions.map((submission) =>
      toListRow(
        submission,
        submission.templateId == null ? null : (names.get(submission.templateId) ?? null),
        bySubmission.get(submission.id) ?? [],
      ),
    ),
    pagination: page.pagination,
  };
}

// ---------------------------------------------------------------------------
// The detail
// ---------------------------------------------------------------------------

export interface DetailEvent extends EsignEventRecord {
  /** Who did it, when the event names a user (`by`, `cancelledBy`); null for a signer's or the system's own. */
  actorName: string | null;
  /** Who the row's signer was then, when a correction has changed them since. */
  signerThen: string | null;
}

function actorIdOf(event: Pick<EsignEventRecord, 'eventData'>): string | null {
  const data = event.eventData;
  const id = data?.by ?? data?.cancelledBy;
  return typeof id === 'string' && id ? id : null;
}

export async function lookUpActorNames(communityId: number, ids: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (ids.length === 0) return names;
  try {
    const rows = (await createScopedClient(communityId).selectFrom(
      users,
      { id: users.id, fullName: users.fullName },
      inArray(users.id, ids),
    )) as Row[];
    for (const row of rows) {
      if (typeof row.fullName === 'string' && row.fullName.trim()) names.set(row.id as string, row.fullName.trim());
    }
  } catch (error) {
    // A failed lookup costs the names, not the page.
    logFailure('[esign-service] could not look up who acted', error);
  }
  return names;
}

export async function getSubmissionDetail(
  communityId: number,
  submissionId: number,
): Promise<{
  submission: EsignSubmissionRecord;
  signers: DetailSigner[];
  events: DetailEvent[];
  /** The PDF the request was sent with: its own snapshot, else its template's. */
  sourceDocumentPath: string | null;
  /** What a request with no subject of its own is called. */
  templateName: string | null;
}> {
  const scoped = createScopedClient(communityId);
  const subRows = (await scoped.selectFrom(esignSubmissions, {}, eq(esignSubmissions.id, submissionId))) as unknown[];
  if (subRows.length === 0) throw new NotFoundError('We could not find this request.');
  const submission = withEffectiveStatus(subRows[0] as EsignSubmissionRecord);

  const [signerRows, eventRows, templateRows] = await Promise.all([
    scoped.selectFrom(esignSigners, detailSignerColumns(), eq(esignSigners.submissionId, submissionId)) as unknown as Promise<Row[]>,
    scoped
      .selectFrom(esignEvents, {}, eq(esignEvents.submissionId, submissionId))
      .orderBy(asc(esignEvents.id)) as unknown as Promise<EsignEventRecord[]>,
    submission.templateId != null
      ? (scoped.selectFrom(
          esignTemplates,
          { id: esignTemplates.id, name: esignTemplates.name, sourceDocumentPath: esignTemplates.sourceDocumentPath },
          eq(esignTemplates.id, submission.templateId),
        ) as unknown as Promise<Row[]>)
      : Promise.resolve([] as Row[]),
  ]);

  const actorIds = [...new Set(eventRows.map(actorIdOf).filter((id): id is string => id !== null))];
  const names = await lookUpActorNames(communityId, actorIds);
  const then = signersThen(eventRows);
  const template = templateRows[0] as unknown as Pick<EsignTemplateRecord, 'name' | 'sourceDocumentPath'> | undefined;

  return {
    submission,
    signers: toDetailSigners(signerRows, submission),
    events: eventRows.map((event, index) => {
      const actor = actorIdOf(event);
      return { ...event, actorName: actor ? (names.get(actor) ?? null) : null, signerThen: then[index] ?? null };
    }),
    sourceDocumentPath: submission.sourceDocumentPath ?? template?.sourceDocumentPath ?? null,
    templateName: template?.name ?? null,
  };
}
