import { addDays, format } from 'date-fns';
import {
  arcSubmissions,
  assessmentLineItems,
  communities,
  createScopedClient,
  documents,
  ledgerEntries,
  logAuditEvent,
  paginate,
  postLedgerEntry,
  units,
  userRoles,
  violationFines,
  violations,
} from '@propertypro/db';
import { and, desc, eq, gte, inArray, lte, type SQL } from '@propertypro/db/filters';
import type {
  ArcSubmissionStatus,
  FiningCommitteeMember,
  ScopedClient,
  ViolationFineStatus,
  ViolationSeverity,
  ViolationStatus,
} from '@propertypro/db';
import {
  DEFAULT_FINE_AGGREGATE_CAP_CENTS,
  DEFAULT_FINE_CAP_CENTS,
  formatCents,
} from '@propertypro/shared';
import { AppError, BadRequestError, ConflictError, ForbiddenError, NotFoundError, UnprocessableEntityError } from '@/lib/api/errors';
import { parseDateOnly } from '@/lib/finance/common';
import { resolveTimezone } from '@/lib/utils/timezone';
import { createNotificationsForEvent, sendNotification } from '@/lib/services/notification-service';
import { residentNoticePath } from '@/lib/services/resident-notice-routes';
import { listUnitResidentUserIds } from '@/lib/units/actor-units';
import { withUnitLabels } from '@/lib/units/unit-labels';
import {
  FINING_COMMITTEE_MIN_MEMBERS,
  SMALL_COMMITTEE_DISCLAIMER,
  SMALL_COMMITTEE_DISCLAIMER_VERSION,
  finingCommitteeIneligibility,
  smallCommitteeRule,
  type FiningCommitteeIneligibility,
} from '@/lib/violations/fining-committee';

export interface ViolationRecord {
  [key: string]: unknown;
  id: number;
  communityId: number;
  unitId: number;
  reportedByUserId: string | null;
  category: string;
  description: string;
  status: ViolationStatus;
  severity: ViolationSeverity;
  evidenceDocumentIds: number[];
  noticeDate: string | null;
  hearingDate: Date | null;
  hearingLocation: string | null;
  /** "Unit 1B"; set by the read paths (withUnitLabels), absent on writes. */
  unitLabel?: string;
  resolutionDate: Date | null;
  resolutionNotes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ViolationFineRecord {
  [key: string]: unknown;
  id: number;
  communityId: number;
  violationId: number;
  amountCents: number;
  ledgerEntryId: number | null;
  lineItemId: number | null;
  status: ViolationFineStatus;
  issuedAt: Date;
  paidAt: Date | null;
  waivedAt: Date | null;
  waivedByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ArcSubmissionRecord {
  [key: string]: unknown;
  id: number;
  communityId: number;
  unitId: number;
  /** "Unit 1B"; set by the read paths (withUnitLabels), absent on writes. */
  unitLabel?: string;
  submittedByUserId: string;
  title: string;
  description: string;
  projectType: string;
  estimatedStartDate: string | null;
  estimatedCompletionDate: string | null;
  attachmentDocumentIds: number[];
  status: ArcSubmissionStatus;
  reviewNotes: string | null;
  ruleReference: string | null;
  decidedByUserId: string | null;
  decidedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateViolationInput {
  unitId: number;
  category: string;
  description: string;
  severity?: ViolationSeverity;
  evidenceDocumentIds?: number[];
  /**
   * When set, every evidence document must be a `violation_evidence` row this
   * user uploaded (D1b). The route sets it for residents, so a resident cannot
   * attach another member's document — or a library document — to a case and
   * have it shown to the cited household.
   */
  evidenceUploadedBy?: string;
}

export interface UpdateViolationInput {
  category?: string;
  description?: string;
  severity?: ViolationSeverity;
  status?: ViolationStatus;
  evidenceDocumentIds?: number[];
  noticeDate?: string | null;
  hearingDate?: string | null;
  hearingLocation?: string | null;
  resolutionNotes?: string | null;
}

export interface CreateViolationFineInput {
  amountCents: number;
  dueDate?: string;
  graceDays?: number;
  notes?: string | null;
  /** §718.303(3): required `true` at the contract layer. */
  approvedByCommittee?: boolean;
  committeeMembers?: FiningCommitteeMember[];
  /** Accepted SMALL_COMMITTEE_DISCLAIMER; required below three members. */
  smallCommitteeAcknowledged?: boolean;
  /** Resolved ceilings. Omitted only by legacy callers; see the enforcement. */
  caps?: { perFineCents: number; aggregateCents: number };
}

export interface CreateArcSubmissionInput {
  unitId: number;
  title: string;
  description: string;
  projectType: string;
  estimatedStartDate?: string | null;
  estimatedCompletionDate?: string | null;
  attachmentDocumentIds?: number[];
}

export interface ReviewArcSubmissionInput {
  reviewNotes?: string | null;
}

export interface DecideArcSubmissionInput {
  decision: 'approved' | 'denied';
  reviewNotes?: string | null;
  /** The rule or covenant relied on. Required on denial at the contract layer. */
  ruleReference?: string | null;
}

const VALID_VIOLATION_STATUSES: readonly ViolationStatus[] = [
  'reported',
  'noticed',
  'hearing_scheduled',
  'fined',
  'resolved',
  'dismissed',
];

const VALID_VIOLATION_SEVERITIES: readonly ViolationSeverity[] = ['minor', 'moderate', 'major'];

/**
 * Allowed status transitions for violations.
 * Terminal states (resolved, dismissed) have no outgoing transitions.
 */
const VALID_STATUS_TRANSITIONS: Record<ViolationStatus, readonly ViolationStatus[]> = {
  reported: ['noticed', 'dismissed'],
  noticed: ['hearing_scheduled', 'fined', 'resolved', 'dismissed'],
  hearing_scheduled: ['fined', 'resolved', 'dismissed'],
  fined: ['resolved'],
  resolved: [],
  dismissed: [],
};

function assertValidStatusTransition(from: ViolationStatus, to: ViolationStatus): void {
  const allowed = VALID_STATUS_TRANSITIONS[from];
  if (!allowed.includes(to)) {
    throw new UnprocessableEntityError(
      `Cannot transition violation from '${from}' to '${to}'. Allowed transitions: ${allowed.length > 0 ? allowed.join(', ') : 'none (terminal state)'}`,
    );
  }
}

const VALID_VIOLATION_FINE_STATUSES: readonly ViolationFineStatus[] = ['pending', 'paid', 'waived'];

const VALID_ARC_SUBMISSION_STATUSES: readonly ArcSubmissionStatus[] = [
  'submitted',
  'under_review',
  'approved',
  'denied',
  'withdrawn',
];

function assertViolationStatus(value: string): ViolationStatus {
  if (!VALID_VIOLATION_STATUSES.includes(value as ViolationStatus)) {
    throw new UnprocessableEntityError(`Invalid violation status: ${value}`);
  }
  return value as ViolationStatus;
}

function assertViolationSeverity(value: string): ViolationSeverity {
  if (!VALID_VIOLATION_SEVERITIES.includes(value as ViolationSeverity)) {
    throw new UnprocessableEntityError(`Invalid violation severity: ${value}`);
  }
  return value as ViolationSeverity;
}

function assertViolationFineStatus(value: string): ViolationFineStatus {
  if (!VALID_VIOLATION_FINE_STATUSES.includes(value as ViolationFineStatus)) {
    throw new UnprocessableEntityError(`Invalid violation fine status: ${value}`);
  }
  return value as ViolationFineStatus;
}

function assertArcSubmissionStatus(value: string): ArcSubmissionStatus {
  if (!VALID_ARC_SUBMISSION_STATUSES.includes(value as ArcSubmissionStatus)) {
    throw new UnprocessableEntityError(`Invalid ARC submission status: ${value}`);
  }
  return value as ArcSubmissionStatus;
}

function assertIdArray(values: number[] | undefined, label: string): number[] {
  if (!values) return [];
  if (!Array.isArray(values) || values.some((value) => !Number.isInteger(value) || value <= 0)) {
    throw new BadRequestError(`${label} must be an array of positive integers`);
  }
  return values;
}

async function assertDocumentsBelongToCommunity(
  communityId: number,
  documentIds: number[],
  uploadedBy?: string,
): Promise<void> {
  if (documentIds.length === 0) return;
  const scoped = createScopedClient(communityId);
  const rows = await scoped.selectFrom<{ id: number }>(
    documents,
    {},
    uploadedBy === undefined
      ? inArray(documents.id, documentIds)
      : and(
          inArray(documents.id, documentIds),
          eq(documents.uploadedBy, uploadedBy),
          eq(documents.sourceType, 'violation_evidence'),
        ),
  );
  const foundIds = new Set(rows.map((r) => r.id));
  const missing = documentIds.filter((id) => !foundIds.has(id));
  if (missing.length > 0) {
    throw new BadRequestError(
      `Evidence document(s) not found in this community: ${missing.join(', ')}`,
    );
  }
}

export function mapViolationRow(row: ViolationRecord): ViolationRecord {
  return {
    ...row,
    status: assertViolationStatus(row.status),
    severity: assertViolationSeverity(row.severity),
    evidenceDocumentIds: Array.isArray(row.evidenceDocumentIds) ? row.evidenceDocumentIds : [],
  };
}

function mapViolationFineRow(row: ViolationFineRecord): ViolationFineRecord {
  return {
    ...row,
    status: assertViolationFineStatus(row.status),
  };
}

export function mapArcRow(row: ArcSubmissionRecord): ArcSubmissionRecord {
  return {
    ...row,
    status: assertArcSubmissionStatus(row.status),
    attachmentDocumentIds: Array.isArray(row.attachmentDocumentIds) ? row.attachmentDocumentIds : [],
  };
}

/**
 * §718.303(3)(b) / §720.305(2)(b): notice goes to the unit's owner and, where
 * applicable, its occupants — every resident of the cited unit. Never the
 * reporter (often the manager or a neighbour), and never a community-wide
 * broadcast when the unit has nobody on record.
 */
async function notifyViolationNotice(
  communityId: number,
  violation: ViolationRecord,
  actorUserId: string,
): Promise<void> {
  try {
    const recipients = await listUnitResidentUserIds(createScopedClient(communityId), violation.unitId);
    if (recipients.length === 0) {
      console.warn('[violations-service] violation notice has no unit residents to notify', {
        communityId,
        violationId: violation.id,
        unitId: violation.unitId,
      });
      return;
    }

    for (const userId of recipients) {
      await sendNotification(
        communityId,
        {
          type: 'resident_notice',
          topic: 'violation',
          title: 'Violation Notice Issued',
          description: `Violation #${violation.id} has been marked as noticed.`,
          severity: 'warning',
          recordId: String(violation.id),
          sourceId: String(violation.id),
        },
        { type: 'specific_user', userId },
        actorUserId,
      );

      void createNotificationsForEvent(
        communityId,
        {
          category: 'violation',
          title: 'Violation Notice Issued',
          body: `Violation #${violation.id} has been noticed.`,
          actionUrl: residentNoticePath('violation', communityId, String(violation.id)),
          sourceType: 'violation',
          sourceId: String(violation.id),
          priority: 'high',
        },
        { type: 'specific_user', userId },
        actorUserId,
      ).catch((err: unknown) => {
        console.error('[violations] in-app violation notice failed', { communityId, violationId: violation.id, error: err instanceof Error ? err.message : String(err) });
      });
    }
  } catch (error) {
    console.error('[violations-service] failed to send violation notice notification', {
      communityId,
      violationId: violation.id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * The denial email carries the written reason itself. HB 1203 (§720.3035)
 * makes the cited rule or covenant the substance of a denial, and an email that
 * only says "denied" sends the owner to the office to find out why. The
 * decide path already refuses a denial without a rule reference, so both parts
 * are normally present; each is omitted when blank rather than printed empty.
 */
function arcDenialDescription(
  submission: Pick<ArcSubmissionRecord, 'id' | 'ruleReference' | 'reviewNotes'>,
): string {
  const parts = [`Your ARC application #${submission.id} was denied.`];
  const rule = submission.ruleReference?.trim();
  const notes = submission.reviewNotes?.trim();
  if (rule) parts.push(`Rule or covenant relied on: ${rule}`);
  if (notes) parts.push(`Committee notes: ${notes}`);
  return parts.join(' ');
}

async function notifyArcDecision(
  communityId: number,
  submission: ArcSubmissionRecord,
  actorUserId: string,
): Promise<void> {
  try {
    const approved = submission.status === 'approved';
    await sendNotification(
      communityId,
      {
        type: 'resident_notice',
        topic: 'arc',
        title: approved ? 'ARC Application Approved' : 'ARC Application Decision',
        description: approved
          ? `Your ARC application #${submission.id} was approved.`
          : arcDenialDescription(submission),
        severity: approved ? 'info' : 'warning',
        recordId: String(submission.id),
        sourceId: String(submission.id),
      },
      { type: 'specific_user', userId: submission.submittedByUserId },
      actorUserId,
    );

    void createNotificationsForEvent(
      communityId,
      {
        category: 'violation',
        title: approved ? 'ARC Application Approved' : 'ARC Application Denied',
        body: approved
          ? `Your ARC application #${submission.id} was approved.`
          : arcDenialDescription(submission),
        actionUrl: residentNoticePath('arc', communityId, String(submission.id)),
        sourceType: 'violation',
        sourceId: `violation-arc:${submission.id}:${submission.status}`,
        priority: approved ? 'normal' : 'high',
      },
      { type: 'specific_user', userId: submission.submittedByUserId },
      actorUserId,
    ).catch((err: unknown) => {
      console.error('[violations] in-app ARC decision failed', { communityId, arcSubmissionId: submission.id, error: err instanceof Error ? err.message : String(err) });
    });
  } catch (error) {
    console.error('[violations-service] failed to send ARC decision notification', {
      communityId,
      arcSubmissionId: submission.id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * List violations for a community.
 *
 * Note (Plan B3): the `/api/v1/violations` route uses
 * `paginateViolationsForCommunity` instead. This helper serves the Mine tab of
 * `(authenticated)/violations/page.tsx` (via `lib/violations/resident-lists.ts`),
 * which fetches two small unpaginated lists: "On your unit" (`allowedUnitIds` + the D1a
 * `visibleWhere`) and "Your reports" (`reportedByUserId` = the viewer, any unit).
 */
export async function listViolationsForCommunity(
  communityId: number,
  filters: {
    status?: ViolationStatus;
    unitId?: number;
    allowedUnitIds?: number[];
    /** Cases this user filed, on any unit. */
    reportedByUserId?: string;
    /** `residentVisibleViolationsWhere` for a non-board viewer (D1a). */
    visibleWhere?: SQL;
    createdAfter?: string;
    createdBefore?: string;
  },
): Promise<ViolationRecord[]> {
  const scoped = createScopedClient(communityId);
  const whereFilters = [];

  if (filters.status) {
    whereFilters.push(eq(violations.status, filters.status));
  }
  if (filters.unitId !== undefined) {
    whereFilters.push(eq(violations.unitId, filters.unitId));
  }
  if (filters.allowedUnitIds) {
    if (filters.allowedUnitIds.length === 0) {
      return [];
    }
    whereFilters.push(inArray(violations.unitId, filters.allowedUnitIds));
  }
  if (filters.reportedByUserId !== undefined) {
    whereFilters.push(eq(violations.reportedByUserId, filters.reportedByUserId));
  }
  if (filters.visibleWhere) {
    whereFilters.push(filters.visibleWhere);
  }
  if (filters.createdAfter) {
    whereFilters.push(gte(violations.createdAt, new Date(filters.createdAfter)));
  }
  if (filters.createdBefore) {
    whereFilters.push(lte(violations.createdAt, new Date(filters.createdBefore)));
  }

  const whereClause = whereFilters.length === 0
    ? undefined
    : whereFilters.length === 1
      ? whereFilters[0]
      : and(...whereFilters);

  const rows = await scoped
    .selectFrom<ViolationRecord>(violations, {}, whereClause)
    .orderBy(desc(violations.createdAt), desc(violations.id));

  return rows.map(mapViolationRow);
}

export async function getViolationForCommunity(
  communityId: number,
  violationId: number,
  allowedUnitIds?: number[],
  /** `residentVisibleViolationsWhere` for a non-board viewer (D1a): a hidden case is a 404. */
  visibleWhere?: SQL,
): Promise<ViolationRecord> {
  const scoped = createScopedClient(communityId);
  const whereFilters = [eq(violations.id, violationId)];

  if (allowedUnitIds) {
    if (allowedUnitIds.length === 0) {
      throw new NotFoundError('Violation not found');
    }
    whereFilters.push(inArray(violations.unitId, allowedUnitIds));
  }
  if (visibleWhere) {
    whereFilters.push(visibleWhere);
  }

  const whereClause = whereFilters.length === 1 ? whereFilters[0] : and(...whereFilters);
  const rows = await scoped.selectFrom<ViolationRecord>(violations, {}, whereClause);
  const record = rows[0];
  if (!record) {
    throw new NotFoundError('Violation not found');
  }
  return mapViolationRow(record);
}

export interface ViolationNoticeCommunityHeader {
  /** Defaults to `'Community Association'` when the row is missing or `name` is null. */
  name: string;
  /**
   * Comma-joined `addressLine1, city, state, zipCode` (skipping any falsy
   * components). Empty string when the community row is missing or all
   * address fields are unset — matches the routes' pre-A3 behavior.
   */
  address: string;
  /** True when the community row was found; false when not. */
  found: boolean;
  /** The community's IANA time zone, via `resolveTimezone` (Eastern when unset). */
  timeZone: string;
}

/**
 * Fetch the community-header projection used by the violation notice + hearing
 * notice PDFs (name + composed address line). Both routes need exactly the
 * same projection and the same defensive defaulting; this helper gives them
 * one source of truth.
 *
 * Returns the typed header even when the community row is missing
 * (`{ name: 'Community Association', address: '', found: false }`) so the
 * notice route can short-circuit gracefully — but the hearing-notice route
 * checks `found === false` and throws NotFoundError for stricter behavior.
 */
export async function getViolationNoticeCommunityHeader(
  communityId: number,
): Promise<ViolationNoticeCommunityHeader> {
  const scoped = createScopedClient(communityId);
  const rows = (await scoped.selectFrom(
    communities,
    {},
    eq(communities.id, communityId),
  )) as unknown as Record<string, unknown>[];
  const community = rows[0];
  if (!community) {
    return { name: 'Community Association', address: '', found: false, timeZone: resolveTimezone(null) };
  }
  const name = (community['name'] as string | null | undefined) ?? 'Community Association';
  const addressParts = [
    community['addressLine1'] as string | null | undefined,
    community['city'] as string | null | undefined,
    community['state'] as string | null | undefined,
    community['zipCode'] as string | null | undefined,
  ].filter(Boolean) as string[];
  const address = addressParts.length > 0 ? addressParts.join(', ') : '';
  return {
    name,
    address,
    found: true,
    timeZone: resolveTimezone(community['timezone'] as string | null | undefined),
  };
}

export async function createViolationForCommunity(
  communityId: number,
  actorUserId: string,
  input: CreateViolationInput,
  requestId?: string | null,
): Promise<ViolationRecord> {
  const validatedDocIds = assertIdArray(input.evidenceDocumentIds, 'evidenceDocumentIds');
  await assertDocumentsBelongToCommunity(communityId, validatedDocIds, input.evidenceUploadedBy);

  const scoped = createScopedClient(communityId);
  const [inserted] = await scoped.insert(violations, {
    unitId: input.unitId,
    reportedByUserId: actorUserId,
    category: input.category.trim(),
    description: input.description.trim(),
    status: 'reported',
    severity: input.severity ?? 'minor',
    evidenceDocumentIds: validatedDocIds,
  });

  if (!inserted) {
    throw new Error('Failed to create violation');
  }

  const record = mapViolationRow(inserted as unknown as ViolationRecord);
  await logAuditEvent({
    userId: actorUserId,
    action: 'create',
    resourceType: 'violation',
    resourceId: String(record.id),
    communityId,
    newValues: record,
    metadata: { requestId: requestId ?? null },
  });

  return record;
}

export async function updateViolationForCommunity(
  communityId: number,
  violationId: number,
  actorUserId: string,
  input: UpdateViolationInput,
  requestId?: string | null,
): Promise<ViolationRecord> {
  const scoped = createScopedClient(communityId);
  const existing = await getViolationForCommunity(communityId, violationId);
  const updates: Record<string, unknown> = {};

  if (input.category !== undefined) updates['category'] = input.category.trim();
  if (input.description !== undefined) updates['description'] = input.description.trim();
  if (input.severity !== undefined) updates['severity'] = input.severity;
  if (input.status !== undefined) {
    assertValidStatusTransition(existing.status, input.status);
    updates['status'] = input.status;
  }
  if (input.evidenceDocumentIds !== undefined) {
    const validatedDocIds = assertIdArray(input.evidenceDocumentIds, 'evidenceDocumentIds');
    await assertDocumentsBelongToCommunity(communityId, validatedDocIds);
    updates['evidenceDocumentIds'] = validatedDocIds;
  }
  if (input.noticeDate !== undefined) {
    updates['noticeDate'] = input.noticeDate === null ? null : parseDateOnly(input.noticeDate, 'noticeDate');
  }
  if (input.hearingDate !== undefined) {
    updates['hearingDate'] = input.hearingDate === null ? null : new Date(input.hearingDate);
  }
  if (input.hearingLocation !== undefined) {
    updates['hearingLocation'] = input.hearingLocation?.trim() || null;
  }
  if (input.resolutionNotes !== undefined) {
    updates['resolutionNotes'] = input.resolutionNotes;
  }
  if (input.status === 'resolved' || input.status === 'dismissed') {
    updates['resolutionDate'] = new Date();
  }

  if (Object.keys(updates).length === 0) {
    return existing;
  }

  const [updated] = await scoped.update(
    violations,
    updates,
    and(
      eq(violations.id, violationId),
      eq(violations.status, existing.status),
    ),
  );
  if (!updated) {
    throw new AppError(
      'Violation was modified by another user. Please refresh and try again.',
      409,
      'CONFLICT',
    );
  }

  const record = mapViolationRow(updated as unknown as ViolationRecord);
  await logAuditEvent({
    userId: actorUserId,
    action: 'update',
    resourceType: 'violation',
    resourceId: String(violationId),
    communityId,
    oldValues: existing,
    newValues: record,
    metadata: {
      requestId: requestId ?? null,
      ...(record.resolutionDate && !existing.resolutionDate
        ? { resolutionAutoTimestamp: record.resolutionDate.toISOString() }
        : {}),
    },
  });

  if (existing.status !== 'noticed' && record.status === 'noticed') {
    await notifyViolationNotice(communityId, record, actorUserId);
  }

  return record;
}

const INELIGIBLE_REASON: Record<FiningCommitteeIneligibility | 'not_a_member' | 'listed_twice', string> = {
  not_a_member: 'is not a member of this community',
  not_an_owner: 'is not a unit owner',
  board_seat: 'holds a board seat',
  imposing_the_fine: 'is the person imposing the fine',
  listed_twice: 'is listed more than once',
};

/**
 * §718.303(3) / §720.305(2): the approving committee may not include officers
 * or directors. Each member must be an owner of this community with no board
 * seat, and not the person imposing the fine (finingCommitteeIneligibility).
 */
async function assertFiningCommitteeEligible(
  scoped: ReturnType<typeof createScopedClient>,
  actorUserId: string,
  members: readonly FiningCommitteeMember[],
): Promise<void> {
  const ids = members.map((m) => m.userId).filter((id): id is string => typeof id === 'string');
  const roles = ids.length === 0
    ? []
    : await scoped.selectFrom<{ userId: string; role: string; isUnitOwner: boolean; designation: string | null }>(
        userRoles,
        { userId: userRoles.userId, role: userRoles.role, isUnitOwner: userRoles.isUnitOwner, designation: userRoles.designation },
        inArray(userRoles.userId, ids),
      );
  const byUser = new Map(roles.map((r) => [r.userId, r]));
  const seen = new Set<string>();
  const problems: string[] = [];
  for (const member of members) {
    const role = member.userId ? byUser.get(member.userId) : undefined;
    const reason = !member.userId || !role
      ? 'not_a_member'
      : seen.has(member.userId)
        ? 'listed_twice'
        : finingCommitteeIneligibility(role, actorUserId);
    if (member.userId) seen.add(member.userId);
    if (reason) problems.push(`${member.name} ${INELIGIBLE_REASON[reason]}`);
  }
  if (problems.length > 0) {
    throw new UnprocessableEntityError(
      `The fining committee must be owners who are not on the board and are not imposing the fine `
        + `(Fla. Stat. §718.303(3) / §720.305(2)): ${problems.join('; ')}.`,
    );
  }
}

/**
 * The statute asks for at least three members. Fewer is allowed only when the
 * community does not have three eligible owners, and only once the person
 * imposing the fine accepts SMALL_COMMITTEE_DISCLAIMER. Returns whether the
 * disclaimer applies, for the audit entry.
 */
async function assertFiningCommitteeSize(
  scoped: ReturnType<typeof createScopedClient>,
  actorUserId: string,
  size: number,
  acknowledged: boolean,
): Promise<boolean> {
  if (size >= FINING_COMMITTEE_MIN_MEMBERS) return false;
  const roles = await scoped.selectFrom<{ userId: string; role: string; isUnitOwner: boolean; designation: string | null }>(
    userRoles,
    { userId: userRoles.userId, role: userRoles.role, isUnitOwner: userRoles.isUnitOwner, designation: userRoles.designation },
    eq(userRoles.role, 'resident'),
  );
  const eligible = new Set(
    roles.filter((r) => finingCommitteeIneligibility(r, actorUserId) === null).map((r) => r.userId),
  );
  const rule = smallCommitteeRule(size, eligible.size);
  if (rule === 'pick_more') {
    throw new UnprocessableEntityError(
      `Florida law requires a fining committee of at least ${FINING_COMMITTEE_MIN_MEMBERS} members `
        + `(Fla. Stat. §718.303(3) / §720.305(2)). Your community has ${eligible.size} eligible owners; select at least ${FINING_COMMITTEE_MIN_MEMBERS}.`,
    );
  }
  if (!acknowledged) {
    throw new UnprocessableEntityError(
      `This fining committee has fewer than ${FINING_COMMITTEE_MIN_MEMBERS} members. `
        + 'Accept the small-committee disclaimer to impose the fine anyway.',
    );
  }
  return true;
}

export async function imposeViolationFineForCommunity(
  communityId: number,
  violationId: number,
  actorUserId: string,
  input: CreateViolationFineInput,
  requestId?: string | null,
): Promise<{
  fine: ViolationFineRecord;
  ledgerEntryId: number;
  lineItemId: number;
}> {
  const scoped = createScopedClient(communityId);
  const violation = await getViolationForCommunity(communityId, violationId);
  if (!['noticed', 'hearing_scheduled'].includes(violation.status)) {
    throw new UnprocessableEntityError('Violation must be noticed or hearing_scheduled before imposing a fine');
  }
  if (input.amountCents <= 0) {
    throw new BadRequestError('amountCents must be a positive integer');
  }

  // ── §718.303(3) / §720.305(2) ceilings ──────────────────────────────────
  //
  // Enforced HERE rather than in the contract because the aggregate check needs
  // the other fines already on this violation, which Zod cannot see. The
  // per-fine check lives here too so the two cannot drift apart.
  //
  // `caps` defaults to the statutory figures when a caller omits it. That
  // direction is deliberate: an un-passed cap must mean "capped at the statute",
  // never "uncapped" — the latter is exactly the hole this closes.
  const caps = input.caps ?? {
    perFineCents: DEFAULT_FINE_CAP_CENTS,
    aggregateCents: DEFAULT_FINE_AGGREGATE_CAP_CENTS,
  };

  if (input.amountCents > caps.perFineCents) {
    throw new UnprocessableEntityError(
      `A single fine may not exceed ${formatCents(caps.perFineCents)} (Fla. Stat. §718.303(3) / §720.305(2)).`,
    );
  }

  // Waived fines are excluded — a waiver undoes the charge, so counting it
  // toward the aggregate would penalise an association for showing leniency.
  const existingFines = await scoped.selectFrom<{ amountCents: number; status: string }>(
    violationFines,
    { amountCents: violationFines.amountCents, status: violationFines.status },
    eq(violationFines.violationId, violationId),
  );
  const alreadyImposed = existingFines
    .filter((row) => row.status !== 'waived')
    .reduce((sum, row) => sum + Number(row.amountCents), 0);

  if (alreadyImposed + input.amountCents > caps.aggregateCents) {
    throw new UnprocessableEntityError(
      `Fines for this violation would total ${formatCents(alreadyImposed + input.amountCents)}, `
        + `above the ${formatCents(caps.aggregateCents)} aggregate limit `
        + `(Fla. Stat. §718.303(3) / §720.305(2)). ${formatCents(alreadyImposed)} has already been imposed.`,
    );
  }

  await assertFiningCommitteeEligible(scoped, actorUserId, input.committeeMembers ?? []);
  const smallCommittee = await assertFiningCommitteeSize(
    scoped,
    actorUserId,
    (input.committeeMembers ?? []).length,
    input.smallCommitteeAcknowledged === true,
  );

  const dueDate = input.dueDate
    ? parseDateOnly(input.dueDate, 'dueDate')
    : format(addDays(new Date(), Math.max(1, input.graceDays ?? 14)), 'yyyy-MM-dd');

  // Validate status transition before starting multi-step operation
  assertValidStatusTransition(violation.status, 'fined');

  // Multi-step operation: ledger → line item → fine → status update.
  // The scoped client does not expose database transactions, so we use
  // compensating soft-deletes on failure to avoid orphaned records.
  let ledgerEntryId: number | undefined;
  let fine: ViolationFineRecord | undefined;
  let fineId: number | undefined;
  let lineItemId: number | undefined;

  try {
    const ledgerResult = await postLedgerEntry(scoped, {
      entryType: 'fine',
      amountCents: input.amountCents,
      description: `Fine imposed for violation #${violationId}`,
      sourceType: 'violation',
      sourceId: String(violationId),
      // A charge belongs to the unit, like assessments and late fees; userId marks a payer.
      unitId: violation.unitId,
      metadata: {
        violationId,
        notes: input.notes ?? undefined,
      },
      createdByUserId: actorUserId,
      requestId: requestId ?? undefined,
    });
    ledgerEntryId = ledgerResult.id;

    const [lineItem] = await scoped.insert(assessmentLineItems, {
      assessmentId: null,
      unitId: violation.unitId,
      amountCents: input.amountCents,
      dueDate,
      status: 'pending',
      lateFeeCents: 0,
      paidAt: null,
      paymentIntentId: null,
    });
    if (!lineItem) {
      throw new Error('Failed to create one-off fine line item');
    }
    lineItemId = Number(lineItem['id']);

    const [fineInserted] = await scoped.insert(violationFines, {
      violationId,
      amountCents: input.amountCents,
      ledgerEntryId,
      lineItemId,
      status: 'pending',
      // Snapshot, not a join — committee membership turns over, and the
      // question in a dispute is who approved this fine at the time.
      approvedByCommittee: input.approvedByCommittee ?? null,
      committeeMembers: input.committeeMembers ?? null,
      committeeApprovedAt: input.approvedByCommittee ? new Date() : null,
    });
    if (!fineInserted) {
      throw new Error('Failed to create violation fine');
    }
    fine = mapViolationFineRow(fineInserted as unknown as ViolationFineRecord);
    fineId = fine.id;
  } catch (error) {
    if (fineId) {
      await scoped
        .update(violationFines, { deletedAt: new Date() }, eq(violationFines.id, fineId))
        .catch(() => {});
    }
    if (lineItemId) {
      await scoped
        .update(assessmentLineItems, { deletedAt: new Date() }, eq(assessmentLineItems.id, lineItemId))
        .catch(() => {});
    }
    if (ledgerEntryId) {
      await scoped
        .update(ledgerEntries, { deletedAt: new Date() }, eq(ledgerEntries.id, ledgerEntryId))
        .catch(() => {});
    }
    console.error('[violations-service] fine creation rollback executed', {
      fineId,
      lineItemId,
      ledgerEntryId,
      violationId,
      communityId,
    });
    throw error;
  }

  if (!fine || !ledgerEntryId || !lineItemId) {
    throw new Error('Failed to create violation fine');
  }

  await scoped.update(
    violations,
    { status: 'fined' },
    eq(violations.id, violationId),
  );

  await logAuditEvent({
    userId: actorUserId,
    action: 'create',
    resourceType: 'violation_fine',
    resourceId: String(fine.id),
    communityId,
    newValues: {
      violationId,
      amountCents: fine.amountCents,
      ledgerEntryId,
      lineItemId,
      dueDate,
      committeeSize: (input.committeeMembers ?? []).length,
    },
    metadata: { requestId: requestId ?? null },
  });

  // Who accepted the small-committee disclaimer, and when (the row's
  // created_at), with the exact text they accepted.
  if (smallCommittee) {
    await logAuditEvent({
      userId: actorUserId,
      action: 'fining_committee_disclaimer_accepted',
      resourceType: 'violation_fine',
      resourceId: String(fine.id),
      communityId,
      newValues: {
        violationId,
        committeeSize: (input.committeeMembers ?? []).length,
        committeeMembers: input.committeeMembers ?? [],
        disclaimerVersion: SMALL_COMMITTEE_DISCLAIMER_VERSION,
        disclaimerText: SMALL_COMMITTEE_DISCLAIMER,
        acceptedAt: new Date().toISOString(),
      },
      metadata: { requestId: requestId ?? null },
    });
  }

  return {
    fine,
    ledgerEntryId,
    lineItemId,
  };
}

export async function resolveViolationForCommunity(
  communityId: number,
  violationId: number,
  actorUserId: string,
  resolutionNotes?: string | null,
  requestId?: string | null,
): Promise<ViolationRecord> {
  return updateViolationForCommunity(
    communityId,
    violationId,
    actorUserId,
    {
      status: 'resolved',
      resolutionNotes: resolutionNotes ?? null,
    },
    requestId,
  );
}

export async function dismissViolationForCommunity(
  communityId: number,
  violationId: number,
  actorUserId: string,
  resolutionNotes?: string | null,
  requestId?: string | null,
): Promise<ViolationRecord> {
  return updateViolationForCommunity(
    communityId,
    violationId,
    actorUserId,
    {
      status: 'dismissed',
      resolutionNotes: resolutionNotes ?? null,
    },
    requestId,
  );
}

/**
 * Single ARC submission, scoped per UNIT for residents — see the visibility
 * note on `paginateArcSubmissionsForCommunity` (#955). Read scope here must
 * stay identical to the list's, or a row hidden from the list would still be
 * reachable by guessing its id.
 *
 * Note this is READ scope only. Acting on a submission is narrower:
 * `withdrawArcSubmissionForCommunity` additionally requires
 * `existing.submittedByUserId === actorUserId`, so a co-resident can see a
 * request but cannot withdraw it.
 */
export async function getArcSubmissionForCommunity(
  communityId: number,
  submissionId: number,
  allowedUnitIds?: number[],
): Promise<ArcSubmissionRecord> {
  const scoped = createScopedClient(communityId);
  const whereFilters = [eq(arcSubmissions.id, submissionId)];

  if (allowedUnitIds) {
    if (allowedUnitIds.length === 0) {
      throw new NotFoundError('ARC submission not found');
    }
    whereFilters.push(inArray(arcSubmissions.unitId, allowedUnitIds));
  }

  const whereClause = whereFilters.length === 1 ? whereFilters[0] : and(...whereFilters);
  const rows = await scoped.selectFrom<ArcSubmissionRecord>(arcSubmissions, {}, whereClause);
  const record = rows[0];
  if (!record) {
    throw new NotFoundError('ARC submission not found');
  }
  return mapArcRow(record);
}

export async function createArcSubmissionForCommunity(
  communityId: number,
  actorUserId: string,
  input: CreateArcSubmissionInput,
  requestId?: string | null,
): Promise<ArcSubmissionRecord> {
  const scoped = createScopedClient(communityId);
  const [inserted] = await scoped.insert(arcSubmissions, {
    unitId: input.unitId,
    submittedByUserId: actorUserId,
    title: input.title.trim(),
    description: input.description.trim(),
    projectType: input.projectType.trim(),
    estimatedStartDate: input.estimatedStartDate ? parseDateOnly(input.estimatedStartDate, 'estimatedStartDate') : null,
    estimatedCompletionDate: input.estimatedCompletionDate ? parseDateOnly(input.estimatedCompletionDate, 'estimatedCompletionDate') : null,
    attachmentDocumentIds: assertIdArray(input.attachmentDocumentIds, 'attachmentDocumentIds'),
    status: 'submitted',
  });

  if (!inserted) {
    throw new Error('Failed to create ARC submission');
  }

  const record = mapArcRow(inserted as unknown as ArcSubmissionRecord);
  await logAuditEvent({
    userId: actorUserId,
    action: 'create',
    resourceType: 'arc_submission',
    resourceId: String(record.id),
    communityId,
    newValues: record,
    metadata: { requestId: requestId ?? null },
  });

  return record;
}

/**
 * The statuses an ARC write may move a submission out of. Each review, decide
 * and withdraw reads the submission, checks its status, then updates it; the
 * UPDATE repeats this check in its WHERE so a write racing another (a decision
 * landing on a just-withdrawn application, a review after a decision) matches
 * no row instead of overwriting the other's state and notifying the owner of
 * a contradictory outcome.
 */
const ARC_OPEN_STATUSES: ArcSubmissionRecord['status'][] = ['submitted', 'under_review'];

function arcSubmissionChangedConflict(): ConflictError {
  return new ConflictError(
    'This ARC application was updated by someone else. Reload it and try again.',
  );
}

export async function reviewArcSubmissionForCommunity(
  communityId: number,
  submissionId: number,
  actorUserId: string,
  input: ReviewArcSubmissionInput,
  requestId?: string | null,
): Promise<ArcSubmissionRecord> {
  const scoped = createScopedClient(communityId);
  const existing = await getArcSubmissionForCommunity(communityId, submissionId);
  if (existing.status !== 'submitted' && existing.status !== 'under_review') {
    throw new UnprocessableEntityError('Only submitted ARC applications can be reviewed');
  }

  const [updated] = await scoped.update(
    arcSubmissions,
    {
      status: 'under_review',
      reviewNotes: input.reviewNotes ?? existing.reviewNotes,
    },
    and(eq(arcSubmissions.id, submissionId), inArray(arcSubmissions.status, ARC_OPEN_STATUSES)),
  );
  if (!updated) {
    throw arcSubmissionChangedConflict();
  }

  const record = mapArcRow(updated as unknown as ArcSubmissionRecord);
  await logAuditEvent({
    userId: actorUserId,
    action: 'update',
    resourceType: 'arc_submission',
    resourceId: String(submissionId),
    communityId,
    oldValues: existing,
    newValues: record,
    metadata: { requestId: requestId ?? null },
  });

  // Notification is sent at the decide step, not the review step
  return record;
}

export async function decideArcSubmissionForCommunity(
  communityId: number,
  submissionId: number,
  actorUserId: string,
  input: DecideArcSubmissionInput,
  requestId?: string | null,
): Promise<ArcSubmissionRecord> {
  const scoped = createScopedClient(communityId);
  const existing = await getArcSubmissionForCommunity(communityId, submissionId);
  if (existing.status === 'withdrawn') {
    throw new UnprocessableEntityError('Withdrawn ARC submissions cannot be decided');
  }
  if (existing.status === 'approved' || existing.status === 'denied') {
    throw new UnprocessableEntityError('ARC submission is already decided');
  }

  // HB 1203: a denial must carry written reasons citing the rule or covenant
  // relied on. The route contract validates this too; this is the defence for
  // any other caller, and it accounts for `reviewNotes` falling back to the
  // notes left by an earlier `review` step just below.
  if (input.decision === 'denied') {
    const effectiveNotes = input.reviewNotes ?? existing.reviewNotes;
    if (!effectiveNotes || effectiveNotes.trim().length === 0) {
      throw new UnprocessableEntityError(
        'A denial must include written reasons citing the specific rule or covenant relied on.',
      );
    }
    // Separate field, separate check — mirrors the contract's `ruleReference`
    // refinement (same message). Prose in `reviewNotes` can satisfy a reader
    // without naming the rule; the statute asks for the rule. Same fallback to
    // the stored value as the update below.
    const effectiveRule = input.ruleReference ?? existing.ruleReference;
    if (!effectiveRule || effectiveRule.trim().length === 0) {
      throw new UnprocessableEntityError(
        'Cite the specific rule or covenant relied on to deny this application (Fla. Stat. §720.3035) — for example "Declaration Art. VII §3" or "Architectural Guidelines §2.4".',
      );
    }
  }

  const [updated] = await scoped.update(
    arcSubmissions,
    {
      status: input.decision,
      reviewNotes: input.reviewNotes ?? existing.reviewNotes,
      ruleReference: input.ruleReference ?? existing.ruleReference,
      decidedByUserId: actorUserId,
      decidedAt: new Date(),
    },
    and(eq(arcSubmissions.id, submissionId), inArray(arcSubmissions.status, ARC_OPEN_STATUSES)),
  );
  if (!updated) {
    throw arcSubmissionChangedConflict();
  }

  const record = mapArcRow(updated as unknown as ArcSubmissionRecord);
  await logAuditEvent({
    userId: actorUserId,
    action: 'update',
    resourceType: 'arc_submission',
    resourceId: String(submissionId),
    communityId,
    oldValues: existing,
    newValues: record,
    metadata: { requestId: requestId ?? null },
  });

  await notifyArcDecision(communityId, record, actorUserId);
  return record;
}

export async function withdrawArcSubmissionForCommunity(
  communityId: number,
  submissionId: number,
  actorUserId: string,
  allowedUnitIds?: number[],
  requestId?: string | null,
): Promise<ArcSubmissionRecord> {
  const existing = await getArcSubmissionForCommunity(communityId, submissionId, allowedUnitIds);
  if (existing.submittedByUserId !== actorUserId) {
    throw new ForbiddenError('Only the submitter can withdraw this ARC application');
  }
  if (existing.status === 'approved' || existing.status === 'denied') {
    throw new UnprocessableEntityError('Decided ARC submissions cannot be withdrawn');
  }
  if (existing.status === 'withdrawn') {
    throw new UnprocessableEntityError('ARC submission is already withdrawn');
  }

  const scoped = createScopedClient(communityId);
  const [updated] = await scoped.update(
    arcSubmissions,
    {
      status: 'withdrawn',
    },
    and(eq(arcSubmissions.id, submissionId), inArray(arcSubmissions.status, ARC_OPEN_STATUSES)),
  );
  if (!updated) {
    throw arcSubmissionChangedConflict();
  }

  const record = mapArcRow(updated as unknown as ArcSubmissionRecord);
  await logAuditEvent({
    userId: actorUserId,
    action: 'update',
    resourceType: 'arc_submission',
    resourceId: String(submissionId),
    communityId,
    oldValues: existing,
    newValues: record,
    metadata: { requestId: requestId ?? null },
  });
  return record;
}

/**
 * Marks the pending fine billed by `lineItemId` as paid. Takes the caller's
 * scoped client so the payment webhook can run it inside the same transaction
 * as the payment it records; the audit row goes through that client too.
 */
export async function markViolationFinePaidForLineItem(
  scoped: ScopedClient,
  lineItemId: number,
  /** Null for the system (a webhook with no payer on record), as the audit log records it. */
  actorUserId: string | null,
  requestId?: string | null,
): Promise<number | null> {
  const [fine] = await scoped.selectFrom<ViolationFineRecord>(
    violationFines,
    {},
    and(eq(violationFines.lineItemId, lineItemId), eq(violationFines.status, 'pending')),
  );
  if (!fine) {
    return null;
  }

  const paidAt = new Date();
  await scoped.update(violationFines, { status: 'paid', paidAt }, eq(violationFines.id, fine.id));

  await scoped.logAudit({
    userId: actorUserId,
    action: 'update',
    resourceType: 'violation_fine',
    resourceId: String(fine.id),
    oldValues: {
      status: fine.status,
      paidAt: fine.paidAt,
    },
    newValues: {
      status: 'paid',
      paidAt: paidAt.toISOString(),
    },
    // violationId lets the audit trail list this payment under its violation.
    metadata: { requestId: requestId ?? null, violationId: fine.violationId },
  });

  return fine.id;
}

/**
 * The payment of the fine billed by `lineItemId` was refunded in full and its
 * line item is owed again, so the fine is owed again too: paid → pending.
 * A waived fine is left alone. Runs inside the refund's transaction, like
 * `markViolationFinePaidForLineItem`, which settles it again if the refund
 * later fails.
 */
export async function reopenViolationFineForLineItem(
  scoped: ScopedClient,
  lineItemId: number,
  /** Null for the system (a webhook with no payer on record), as the audit log records it. */
  actorUserId: string | null,
  requestId?: string | null,
): Promise<number | null> {
  const [fine] = await scoped.selectFrom<ViolationFineRecord>(
    violationFines,
    {},
    and(eq(violationFines.lineItemId, lineItemId), eq(violationFines.status, 'paid')),
  );
  if (!fine) {
    return null;
  }

  await scoped.update(violationFines, { status: 'pending', paidAt: null }, eq(violationFines.id, fine.id));

  await scoped.logAudit({
    userId: actorUserId,
    action: 'update',
    resourceType: 'violation_fine',
    resourceId: String(fine.id),
    oldValues: {
      status: fine.status,
      paidAt: fine.paidAt,
    },
    newValues: {
      status: 'pending',
      paidAt: null,
    },
    metadata: { requestId: requestId ?? null, violationId: fine.violationId, reason: 'payment_refunded' },
  });

  return fine.id;
}

// ---------------------------------------------------------------------------
// ARC list helpers (used by /api/v1/arc GET)
// ---------------------------------------------------------------------------

export interface PaginatedArcSubmissions {
  data: ArcSubmissionRecord[];
  pagination: {
    nextCursor: string | null;
    hasMore: boolean;
    pageSize: number;
  };
}

/**
 * Cursor-paginated list of ARC submissions in a community. Filter pushdown:
 * - `status` → `eq(arcSubmissions.status, status)`
 * - `unitId` → `eq(arcSubmissions.unitId, unitId)`
 * - `allowedUnitIds` → `inArray(arcSubmissions.unitId, allowedUnitIds)`
 *
 * Resident-with-no-units short-circuit: drizzle forbids `inArray(col, [])`,
 * so when `allowedUnitIds` is an empty array (resident with zero units)
 * the helper returns an empty paginated envelope rather than calling
 * paginate. Caller should still pre-check this case to skip the SQL
 * round-trip entirely if possible.
 *
 * Rows are mapped through `mapArcRow` so callers don't have to.
 *
 * AUTHZ: tenant-scoped — caller MUST have already verified the actor's
 * community membership, ARC feature gate, and `arc_submissions:read`
 * permission. For resident roles, `allowedUnitIds` MUST be passed.
 *
 * ## Visibility is per UNIT, not per submitter — deliberately (#955)
 *
 * `listActorUnitIds` resolves a user's units from EITHER a `user_roles.unit_id`
 * assignment OR `units.owner_user_id`. So on a unit that has both an owner and
 * a tenant, each sees the other's ARC submissions — title, description, status
 * and `reviewNotes`.
 *
 * That is the intended scope, not an oversight:
 *
 * - An ARC application is a request to alter the PROPERTY. Under a Florida
 *   declaration the OWNER is the party bound by the covenants and liable for
 *   unapproved work, so an owner who could not see a request against their own
 *   unit would be the actual defect. Hiding it would also let a tenant commit
 *   the owner to a modification the owner never saw.
 * - It matches `paginateViolationsForCommunity` exactly, which scopes the same
 *   way for the same reason. Diverging here would give two adjacent
 *   property-scoped features two different mental models.
 *
 * The residual case — a tenant seeing their landlord's requests — is
 * low-consequence: the request concerns the home they live in and the work
 * would be visible to them anyway.
 *
 * Weighed and rejected: per-submitter scoping (`eq(submittedByUserId, actor)`),
 * and an asymmetric rule (owners see the unit, tenants see only their own).
 * The asymmetric version is the tighter design, but it buys privacy from a
 * party with no standing in the decision at the cost of diverging from
 * violations. Revisit only with a real requirement, not on the general
 * principle that narrower is safer.
 *
 * Pinned by `__tests__/violations/arc-visibility-scope.test.ts` so a future
 * change has to be deliberate.
 */
export async function paginateArcSubmissionsForCommunity(params: {
  communityId: number;
  cursor?: string;
  pageSize?: number;
  status?: ArcSubmissionStatus;
  unitId?: number;
  allowedUnitIds?: number[];
}): Promise<PaginatedArcSubmissions> {
  if (params.allowedUnitIds && params.allowedUnitIds.length === 0) {
    return {
      data: [],
      pagination: { nextCursor: null, hasMore: false, pageSize: params.pageSize ?? 50 },
    };
  }

  const filterClauses = [];
  if (params.status !== undefined) {
    filterClauses.push(eq(arcSubmissions.status, params.status));
  }
  if (params.unitId !== undefined) {
    filterClauses.push(eq(arcSubmissions.unitId, params.unitId));
  }
  if (params.allowedUnitIds && params.allowedUnitIds.length > 0) {
    filterClauses.push(inArray(arcSubmissions.unitId, params.allowedUnitIds));
  }
  const where =
    filterClauses.length === 0
      ? undefined
      : filterClauses.length === 1
        ? filterClauses[0]
        : and(...filterClauses);

  const scoped = createScopedClient(params.communityId);
  const result = await paginate<ArcSubmissionRecord>(
    scoped,
    arcSubmissions,
    { cursor: params.cursor, pageSize: params.pageSize },
    { where },
  );
  return {
    data: await withUnitLabels(scoped, result.data.map(mapArcRow)),
    pagination: result.pagination,
  };
}

// ---------------------------------------------------------------------------
// Violations list helpers (used by /api/v1/violations GET + POST)
// ---------------------------------------------------------------------------

import {
  hydrateReportedByRole,
  type ReporterViewer,
  type WithReportedByRole,
} from '@/lib/violations/hydrate-reporter-role';

export interface PaginatedViolations {
  data: WithReportedByRole<ViolationRecord>[];
  pagination: {
    nextCursor: string | null;
    hasMore: boolean;
    pageSize: number;
  };
}

/**
 * Cursor-paginated list of violations in a community. Filter pushdown:
 * - `status` → `eq(violations.status, status)`
 * - `severity` → `eq(violations.severity, severity)`
 * - `unitId` → `eq(violations.unitId, unitId)`
 * - `allowedUnitIds` → `inArray(violations.unitId, allowedUnitIds)`
 * - `visibleWhere` → the D1a predicate (`residentVisibleViolationsWhere`)
 * - `createdAfter` → `gte(violations.createdAt, parsed)`
 * - `createdBefore` → `lte(violations.createdAt, parsed)`
 *
 * Resident-with-no-units short-circuit: drizzle forbids `inArray(col, [])`,
 * so when `allowedUnitIds` is empty we return an empty paginated envelope.
 *
 * Rows are mapped through `mapViolationRow` then decorated with the
 * reporter's role via `hydrateReportedByRole` (one extra round-trip per
 * page; no per-row N+1), which also redacts reporters `viewer` may not see.
 *
 * AUTHZ: tenant-scoped — caller MUST have already verified the actor's
 * community membership, violations feature gate, and `violations:read`
 * permission. For resident roles, `allowedUnitIds` and `visibleWhere` MUST be passed.
 */
export async function paginateViolationsForCommunity(params: {
  communityId: number;
  cursor?: string;
  pageSize?: number;
  status?: ViolationStatus;
  severity?: ViolationSeverity;
  unitId?: number;
  allowedUnitIds?: number[];
  visibleWhere?: SQL;
  viewer: ReporterViewer;
  createdAfter?: string;
  createdBefore?: string;
}): Promise<PaginatedViolations> {
  if (params.allowedUnitIds && params.allowedUnitIds.length === 0) {
    return {
      data: [],
      pagination: { nextCursor: null, hasMore: false, pageSize: params.pageSize ?? 50 },
    };
  }

  const filterClauses = [];
  if (params.status !== undefined) {
    filterClauses.push(eq(violations.status, params.status));
  }
  if (params.severity !== undefined) {
    filterClauses.push(eq(violations.severity, params.severity));
  }
  if (params.unitId !== undefined) {
    filterClauses.push(eq(violations.unitId, params.unitId));
  }
  if (params.allowedUnitIds && params.allowedUnitIds.length > 0) {
    filterClauses.push(inArray(violations.unitId, params.allowedUnitIds));
  }
  if (params.visibleWhere) {
    filterClauses.push(params.visibleWhere);
  }
  if (params.createdAfter) {
    filterClauses.push(gte(violations.createdAt, new Date(params.createdAfter)));
  }
  if (params.createdBefore) {
    filterClauses.push(lte(violations.createdAt, new Date(params.createdBefore)));
  }
  const where =
    filterClauses.length === 0
      ? undefined
      : filterClauses.length === 1
        ? filterClauses[0]
        : and(...filterClauses);

  const scoped = createScopedClient(params.communityId);
  const result = await paginate<ViolationRecord>(
    scoped,
    violations,
    { cursor: params.cursor, pageSize: params.pageSize },
    { where },
  );

  const mapped = result.data.map(mapViolationRow);
  const hydrated = await hydrateReportedByRole(
    scoped,
    await withUnitLabels(scoped, mapped),
    params.viewer,
  );
  return {
    data: hydrated,
    pagination: result.pagination,
  };
}

/**
 * Confirm `unitId` exists in the community. Returns true/false; does not
 * throw. Replaces the route's prior inline `scoped.selectFrom(units, ...)`
 * call so the route doesn't need to import the `units` table.
 */
export async function unitExistsInCommunity(
  communityId: number,
  unitId: number,
): Promise<boolean> {
  const scoped = createScopedClient(communityId);
  const matches = await scoped.selectFrom<{ id: number }>(
    units,
    { id: units.id },
    eq(units.id, unitId),
  );
  return matches.length > 0;
}
