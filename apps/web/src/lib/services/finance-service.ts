import { createElement } from 'react';
import { addDays, format } from 'date-fns';
import {
  assessmentLineItems,
  assessments,
  clampPageSize,
  communities,
  createScopedClient,
  financeStripeWebhookEvents,
  getUnitLedgerBalance,
  leases,
  ledgerEntries,
  listLedgerEntries,
  logAuditEvent,
  postLedgerEntry,
  rentObligations,
  rentPayments,
  stripeConnectedAccounts,
  units,
  userRoles,
  users,
  type PaginatedResult,
  type ScopedClient,
  type SurplusReason,
  type PaginationInput,
} from '@propertypro/db';
import { mergeCommunitySettings } from '@/lib/services/community-settings-service';
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, notInArray, or, sql, type SQL } from '@propertypro/db/filters';
import type { LedgerEntryType, StripePayableMetadata, PayableType } from '@propertypro/shared';
import {
  type PaymentFeePolicy,
  DEFAULT_FEE_POLICY,
} from '@propertypro/shared';
import { formatErrorForLog } from '@propertypro/shared/observability';
import type Stripe from 'stripe';
import { captureMessage } from '@sentry/nextjs';
import { AssessmentPaymentReceivedEmail, sendEmail } from '@propertypro/email';
import { generateCSV } from '@/lib/services/csv-export';
import { getStripeClient } from '@/lib/services/stripe-service';
import { markViolationFinePaidForLineItem, reopenViolationFineForLineItem } from '@/lib/services/violations-service';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, UnprocessableEntityError } from '@/lib/api/errors';
import { centsToDollars, parseDateOnly } from '@/lib/finance/common';
import { assessmentMonthOutOfRange, recurringDueDate } from '@/lib/finance/date-only';
import {
  assertNoPaymentInFlight,
  cancelOpenIntent,
  createGuardedIntent,
  isIntentInFlight,
  isIntentOpen,
  readIntentForDisplay,
  readIntentOrRefuse,
} from '@/lib/finance/payment-intent-guard';
import { hasOtherStandingPayment, lockPayable } from '@/lib/finance/payable-ledger';
import {
  announceListedPayment,
  handleRefundOutcome,
  notifyDisputedRefund,
  recordSurplusPayment,
  settleSurplusPayment,
  syncRefundedPayment,
} from '@/lib/services/surplus-payment-service';
import { listActorUnitIds } from '@/lib/units/actor-units';
import { formatUnitLabel } from '@/lib/units/format-unit-label';
import { withUnitLabels } from '@/lib/units/unit-labels';
import {
  generateCommunityFinanceStatementPdf,
  generateFinanceStatementPdf,
} from '@/lib/utils/finance-pdf';
import { createNotificationsForEvent, queueNotification } from '@/lib/services/notification-service';
import { getBaseUrl } from '@/lib/utils/url';
import { resolveTimezone } from '@/lib/utils/timezone';
import { calendarDaysBetween, dateOnlyInTimeZone } from '@/lib/utils/zoned-datetime';
import { formatDateOnly } from '@/lib/utils/format-date';
import { isNamedUniqueViolation } from '@/lib/db/postgres-error';

export type AssessmentFrequency = 'monthly' | 'quarterly' | 'annual' | 'one_time';
export type AssessmentLineItemStatus = 'pending' | 'paid' | 'overdue' | 'waived';

export interface AssessmentRecord {
  [key: string]: unknown;
  id: number;
  communityId: number;
  title: string;
  description: string | null;
  amountCents: number;
  frequency: AssessmentFrequency;
  dueDay: number | null;
  lateFeeAmountCents: number;
  lateFeeDaysGrace: number;
  startDate: string;
  endDate: string | null;
  isActive: boolean;
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface AssessmentOrderedCursorPayload {
  isActive: boolean;
  createdAt: string;
  id: number;
}

export interface AssessmentLineItemRecord {
  [key: string]: unknown;
  id: number;
  assessmentId: number | null;
  communityId: number;
  unitId: number;
  amountCents: number;
  dueDate: string;
  status: AssessmentLineItemStatus;
  paidAt: Date | null;
  paymentIntentId: string | null;
  lateFeeCents: number;
  createdAt: Date;
  updatedAt: Date;
}

interface StripeConnectedAccountRecord {
  [key: string]: unknown;
  id: number;
  communityId: number;
  stripeAccountId: string;
  onboardingComplete: boolean;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
}

export interface CreateAssessmentInput {
  title: string;
  description?: string | null;
  amountCents: number;
  frequency: AssessmentFrequency;
  dueDay?: number | null;
  lateFeeAmountCents?: number;
  lateFeeDaysGrace?: number;
  startDate?: string;
  endDate?: string | null;
  isActive?: boolean;
}

export interface UpdateAssessmentInput {
  title?: string;
  description?: string | null;
  amountCents?: number;
  frequency?: AssessmentFrequency;
  dueDay?: number | null;
  lateFeeAmountCents?: number;
  lateFeeDaysGrace?: number;
  startDate?: string;
  endDate?: string | null;
  isActive?: boolean;
}

export interface CreatePaymentIntentInput {
  payableId?: number;
  payableType?: 'assessment_line_item' | 'rent_obligation';
  lineItemId: number;
  actorUserId: string;
  allowedUnitId?: number;
  requestId?: string | null;
}

interface PayableRecord {
  payableType: PayableType;
  payableId: number;
  payableSourceType: 'assessment' | 'rent';
  payableSourceId: string;
  communityId: number;
  unitId: number;
  amountCents: number;
  status: PayableStatus;
  paidAt: Date | null;
  paymentIntentId: string | null;
  assessmentId: number | null;
  leaseId: number | null;
  dueDate: string;
  lateFeeCents: number;
}

type PayableStatus = AssessmentLineItemStatus | 'partially_paid';

interface RentObligationRecord {
  [key: string]: unknown;
  id: number;
  leaseId: number;
  communityId: number;
  unitId: number;
  dueDate: string;
  amountCents: number;
  status: 'pending' | 'paid' | 'partially_paid' | 'overdue' | 'waived';
  paymentIntentId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface PaymentHistoryRecord {
  payableType: PayableType;
  payableId: number;
  payableSourceType: 'assessment' | 'rent';
  payableSourceId: string;
  unitId: number;
  amountCents: number;
  dueDate: string;
  status: PayableStatus;
  paidAt: Date | null;
  assessmentId: number | null;
  leaseId: number | null;
  lateFeeCents: number;
}

interface PayableMetadata {
  communityId: number;
  payableType: PayableType;
  payableId: number;
  payableSourceType: 'assessment' | 'rent';
  payableSourceId: string;
  unitId: number;
  userId: string;
  baseAmountCents: number;
  convenienceFeeCents: number;
}

const VALID_ASSESSMENT_FREQUENCIES: readonly AssessmentFrequency[] = [
  'monthly',
  'quarterly',
  'annual',
  'one_time',
];

const VALID_LINE_ITEM_STATUSES: readonly AssessmentLineItemStatus[] = [
  'pending',
  'paid',
  'overdue',
  'waived',
];

const STRIPE_FINANCE_EVENT_TYPES: ReadonlySet<string> = new Set([
  'payment_intent.succeeded',
  'payment_intent.payment_failed',
  'charge.refunded',
  'refund.updated',
  'refund.failed',
  'charge.dispute.created',
  'charge.dispute.closed',
]);

const FINANCE_WEBHOOK_ERROR_CODES = {
  MISSING_REQUIRED_METADATA: 'FINANCE_WEBHOOK_MISSING_REQUIRED_METADATA',
  DUPLICATE_EVENT: 'FINANCE_WEBHOOK_DUPLICATE_EVENT',
  PAYABLE_NOT_FOUND: 'FINANCE_WEBHOOK_PAYABLE_NOT_FOUND',
  REFUND_PREVIOUS_ATTRIBUTES_MISSING: 'FINANCE_WEBHOOK_REFUND_PREVIOUS_ATTRIBUTES_MISSING',
  REFUND_INVALID_INCREMENTAL_AMOUNT: 'FINANCE_WEBHOOK_REFUND_INVALID_INCREMENTAL_AMOUNT',
  DISPUTE_CHARGE_ID_MISSING: 'FINANCE_WEBHOOK_DISPUTE_CHARGE_ID_MISSING',
  DISPUTE_OPENING_ENTRY_MISSING: 'FINANCE_WEBHOOK_DISPUTE_OPENING_ENTRY_MISSING',
  CONNECTED_ACCOUNT_MISMATCH: 'FINANCE_WEBHOOK_CONNECTED_ACCOUNT_MISMATCH',
  UNHANDLED_EVENT_PROCESSING_ERROR: 'FINANCE_WEBHOOK_UNHANDLED_EVENT_PROCESSING_ERROR',
} as const;

type FinanceWebhookErrorCode =
  (typeof FINANCE_WEBHOOK_ERROR_CODES)[keyof typeof FINANCE_WEBHOOK_ERROR_CODES];

type FinanceWebhookCategory =
  | 'validation'
  | 'idempotency'
  | 'reconciliation'
  | 'dependency'
  | 'authorization'
  | 'processing';

interface FinanceWebhookLogContext {
  eventId?: string;
  eventType?: string;
  communityId?: number | null;
  payableType?: PayableType | null;
  payableId?: number | null;
  payloadSnippet?: Record<string, unknown>;
}

function logFinanceWebhookEvent(
  level: 'info' | 'warn' | 'error',
  message: string,
  input: FinanceWebhookLogContext & {
    errorCode?: FinanceWebhookErrorCode;
    category?: FinanceWebhookCategory;
    metricName?: string;
    outcome?: 'success' | 'failure' | 'duplicate' | 'skipped';
    reason?: string;
    errorMessage?: string;
  },
): void {
  const payload = {
    component: 'finance-webhook',
    message,
    ...input,
  };
  const fn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.info;
  fn('[finance-webhook]', payload);
}

const FINANCE_EXPORT_HEADERS = [
  { key: 'id', label: 'Entry ID' },
  { key: 'effectiveDate', label: 'Effective Date' },
  { key: 'entryType', label: 'Entry Type' },
  { key: 'amountDollars', label: 'Amount (USD)' },
  { key: 'description', label: 'Description' },
  { key: 'sourceType', label: 'Source Type' },
  { key: 'sourceId', label: 'Source ID' },
  { key: 'unitId', label: 'Unit ID' },
] as const;

function assertFrequency(value: string): AssessmentFrequency {
  if (!VALID_ASSESSMENT_FREQUENCIES.includes(value as AssessmentFrequency)) {
    throw new UnprocessableEntityError(`Invalid assessment frequency: ${value}`);
  }
  return value as AssessmentFrequency;
}

function assertLineItemStatus(value: string): AssessmentLineItemStatus {
  if (!VALID_LINE_ITEM_STATUSES.includes(value as AssessmentLineItemStatus)) {
    throw new UnprocessableEntityError(`Invalid line item status: ${value}`);
  }
  return value as AssessmentLineItemStatus;
}

function isMissingRelationError(err: unknown): boolean {
  const directCode = typeof err === 'object' && err !== null && 'code' in err
    ? (err as { code?: string }).code
    : undefined;
  const causeCode = typeof err === 'object' && err !== null && 'cause' in err
    ? ((err as { cause?: { code?: string } }).cause?.code)
    : undefined;
  return directCode === '42P01' || causeCode === '42P01';
}

function parseMetadataInt(metadata: Record<string, string>, key: string): number | null {
  const raw = metadata[key];
  if (!raw) return null;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) return null;
  return parsed;
}

function parseMetadataString(metadata: Record<string, string>, key: string): string | null {
  const raw = metadata[key];
  return typeof raw === 'string' && raw.length > 0 ? raw : null;
}

function parsePayableType(metadata: Record<string, string>): PayableType | null {
  const payableType = parseMetadataString(metadata, 'payableType');
  if (payableType === 'assessment_line_item' || payableType === 'rent_obligation') {
    return payableType;
  }
  // Backward compatibility for pre-contract payment intents.
  const legacyLineItemId = parseMetadataInt(metadata, 'lineItemId');
  if (legacyLineItemId) {
    return 'assessment_line_item';
  }
  return null;
}

function parsePayableId(metadata: Record<string, string>, payableType: PayableType): number | null {
  const payableId = parseMetadataInt(metadata, 'payableId');
  if (payableId) return payableId;

  // Backward compatibility for assessment-only metadata.
  if (payableType === 'assessment_line_item') {
    return parseMetadataInt(metadata, 'lineItemId');
  }

  return null;
}

function toLegacyMetadata(payable: PayableRecord): Record<string, string> {
  if (payable.payableType === 'assessment_line_item') {
    return {
      lineItemId: String(payable.payableId),
    };
  }
  return {};
}

/**
 * Today as 'yyyy-MM-dd' in the community's time zone: the clock the overdue
 * cron judges "late" by. The server's own clock is UTC, a day ahead of Florida
 * every evening.
 */
async function communityToday(scoped: ScopedClient, communityId: number): Promise<string> {
  const [community] = await scoped.selectFrom<{ timezone: string | null }>(
    communities,
    { timezone: communities.timezone },
    eq(communities.id, communityId),
  );
  return dateOnlyInTimeZone(new Date(), resolveTimezone(community?.timezone));
}

/** `today` is the community's 'yyyy-MM-dd' (communityToday); a recurring period is its month. */
function computeDueDate(
  assessment: Pick<AssessmentRecord, 'frequency' | 'dueDay' | 'startDate'>,
  dueDateOverride: string | null | undefined,
  today: string,
): string {
  if (dueDateOverride) {
    return parseDateOnly(dueDateOverride, 'dueDate');
  }

  if (assessment.frequency === 'one_time') {
    return assessment.startDate;
  }

  return recurringDueDate(assessment.dueDay, today.slice(0, 7));
}

/** 'yyyy-MM-dd' → months since year 0 (0-based month), read from the string. */
function monthIndexOf(dateOnly: string): number {
  return Number(dateOnly.slice(0, 4)) * 12 + (Number(dateOnly.slice(5, 7)) - 1);
}

function firstOfMonthIndex(index: number): string {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`;
}

/**
 * The billing period a recurring assessment's due date falls in, as a
 * half-open `[start, endExclusive)` range of 'yyyy-MM-dd' strings — the
 * "already generated" check is keyed on this, not on the exact due date, so a
 * dueDay edit (or an override elsewhere in the same period) cannot bill the
 * period twice.
 *
 * monthly → the calendar month. quarterly / annual → the 3- / 12-month window
 * anchored on the start date's month, the same anchor shouldGenerateThisMonth
 * uses for cadence. one_time → null (keyed on the exact due date, as before).
 * Pure string arithmetic: no Date parsing, so no time-zone dependence.
 */
function billingPeriodFor(
  assessment: Pick<AssessmentRecord, 'frequency' | 'startDate'>,
  dueDate: string,
): { start: string; endExclusive: string } | null {
  const months =
    assessment.frequency === 'monthly' ? 1
      : assessment.frequency === 'quarterly' ? 3
        : assessment.frequency === 'annual' ? 12
          : null;
  if (months === null) return null;
  const dueIndex = monthIndexOf(dueDate);
  const offset = (((dueIndex - monthIndexOf(assessment.startDate)) % months) + months) % months;
  const startIndex = dueIndex - offset;
  return { start: firstOfMonthIndex(startIndex), endExclusive: firstOfMonthIndex(startIndex + months) };
}

function toLineItemDescription(assessment: AssessmentRecord, dueDate: string): string {
  return `${assessment.title} (${dueDate})`;
}

function encodeAssessmentOrderedCursor(payload: AssessmentOrderedCursorPayload): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeAssessmentOrderedCursor(
  cursor: string | null | undefined,
): AssessmentOrderedCursorPayload | null {
  if (!cursor) return null;

  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }

    const createdAt = (parsed as { createdAt?: unknown }).createdAt;
    const parsedDate =
      typeof createdAt === 'string'
        ? new Date(createdAt)
        : null;

    if (
      typeof (parsed as { isActive?: unknown }).isActive === 'boolean'
      && typeof createdAt === 'string'
      && parsedDate !== null
      && !Number.isNaN(parsedDate.getTime())
      && Number.isInteger((parsed as { id?: unknown }).id)
    ) {
      return {
        isActive: (parsed as { isActive: boolean }).isActive,
        createdAt,
        id: (parsed as { id: number }).id,
      };
    }
  } catch {
    return null;
  }

  return null;
}

function buildAssessmentOrderedCursorWhere(
  cursor: AssessmentOrderedCursorPayload | null,
) {
  if (!cursor) return undefined;
  const cursorCreatedAt = new Date(cursor.createdAt);

  return or(
    lt(assessments.isActive, cursor.isActive),
    and(
      eq(assessments.isActive, cursor.isActive),
      or(
        lt(assessments.createdAt, cursorCreatedAt),
        and(
          eq(assessments.createdAt, cursorCreatedAt),
          lt(assessments.id, cursor.id),
        ),
      ),
    ),
  );
}

function mapAssessmentRow(row: AssessmentRecord): AssessmentRecord {
  return {
    ...row,
    frequency: assertFrequency(row.frequency),
  };
}

/**
 * Ordered-keyset paginated assessment list.
 *
 * Sort contract:
 *   ORDER BY is_active DESC, created_at DESC, id DESC
 *
 * AUTHZ: tenant-scoped - caller MUST have already verified finance read
 * permission and the finance feature gate.
 */
export async function paginateAssessmentsForCommunity(
  communityId: number,
  input: PaginationInput = {},
): Promise<PaginatedResult<AssessmentRecord>> {
  const pageSize = clampPageSize(input.pageSize);
  const cursorWhere = buildAssessmentOrderedCursorWhere(
    decodeAssessmentOrderedCursor(input.cursor),
  );
  const scoped = createScopedClient(communityId);
  const rows = await scoped
    .selectFrom<AssessmentRecord>(assessments, {}, cursorWhere)
    .orderBy(desc(assessments.isActive), desc(assessments.createdAt), desc(assessments.id))
    .limit(pageSize + 1);

  const hasMore = rows.length > pageSize;
  const dataRows = hasMore ? rows.slice(0, pageSize) : rows;
  const lastRow = dataRows[dataRows.length - 1];
  const nextCursor =
    hasMore && lastRow
      ? encodeAssessmentOrderedCursor({
          isActive: Boolean(lastRow.isActive),
          createdAt: lastRow.createdAt.toISOString(),
          id: lastRow.id,
        })
      : null;

  return {
    data: dataRows.map(mapAssessmentRow),
    pagination: {
      nextCursor,
      hasMore: nextCursor !== null,
      pageSize,
    },
  };
}

/**
 * The contracts can only compare dates sent in the same request; this compares
 * the dates the row will actually hold (defaults and stored values applied),
 * so an assessment cannot be saved ending before it starts.
 */
function assertAssessmentDateOrder(startDate: string, endDate: string | null): void {
  if (endDate !== null && endDate < startDate) {
    throw new BadRequestError('endDate must be on or after startDate');
  }
}

export async function createAssessmentForCommunity(
  communityId: number,
  actorUserId: string,
  input: CreateAssessmentInput,
  requestId?: string | null,
): Promise<AssessmentRecord> {
  const scoped = createScopedClient(communityId);
  const startDate = input.startDate ?? (await communityToday(scoped, communityId));
  assertAssessmentDateOrder(startDate, input.endDate ?? null);
  const [inserted] = await scoped.insert(assessments, {
    title: input.title.trim(),
    description: input.description ?? null,
    amountCents: input.amountCents,
    frequency: input.frequency,
    dueDay: input.dueDay ?? null,
    lateFeeAmountCents: input.lateFeeAmountCents ?? 0,
    lateFeeDaysGrace: input.lateFeeDaysGrace ?? 0,
    startDate,
    endDate: input.endDate ?? null,
    isActive: input.isActive ?? true,
    createdByUserId: actorUserId,
  });

  if (!inserted) {
    throw new Error('Failed to create assessment');
  }

  const created = inserted as unknown as AssessmentRecord;
  await logAuditEvent({
    userId: actorUserId,
    action: 'create',
    resourceType: 'assessment',
    resourceId: String(created.id),
    communityId,
    newValues: created,
    metadata: { requestId: requestId ?? null },
  });

  return created;
}

export async function updateAssessmentForCommunity(
  communityId: number,
  assessmentId: number,
  actorUserId: string,
  input: UpdateAssessmentInput,
  requestId?: string | null,
): Promise<AssessmentRecord> {
  const scoped = createScopedClient(communityId);
  const existingRows = await scoped.selectFrom<AssessmentRecord>(
    assessments,
    {},
    eq(assessments.id, assessmentId),
  );
  const existing = existingRows[0];
  if (!existing) {
    throw new NotFoundError('Assessment not found');
  }
  assertAssessmentDateOrder(
    input.startDate ?? existing.startDate,
    input.endDate !== undefined ? input.endDate : existing.endDate,
  );

  const [updated] = await scoped.update(assessments, {
    ...(input.title !== undefined ? { title: input.title.trim() } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.amountCents !== undefined ? { amountCents: input.amountCents } : {}),
    ...(input.frequency !== undefined ? { frequency: input.frequency } : {}),
    ...(input.dueDay !== undefined ? { dueDay: input.dueDay } : {}),
    ...(input.lateFeeAmountCents !== undefined ? { lateFeeAmountCents: input.lateFeeAmountCents } : {}),
    ...(input.lateFeeDaysGrace !== undefined ? { lateFeeDaysGrace: input.lateFeeDaysGrace } : {}),
    ...(input.startDate !== undefined ? { startDate: input.startDate } : {}),
    ...(input.endDate !== undefined ? { endDate: input.endDate } : {}),
    ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
  }, eq(assessments.id, assessmentId));

  if (!updated) {
    throw new NotFoundError('Assessment not found');
  }

  const row = updated as unknown as AssessmentRecord;
  await logAuditEvent({
    userId: actorUserId,
    action: 'update',
    resourceType: 'assessment',
    resourceId: String(row.id),
    communityId,
    oldValues: existing,
    newValues: row,
    metadata: { requestId: requestId ?? null },
  });

  return row;
}

/**
 * Delete an assessment and cancel the charges it left unpaid.
 *
 * Unpaid charges (`pending`/`overdue`) become `waived`, and each gets a
 * reversing `adjustment` for what it carried (amount + late fee, the same sum a
 * payment would have settled), so the unit stops owing it and the overdue and
 * late-fee crons, which only act on `pending`/`overdue`, leave it alone. Paid
 * charges are untouched: deleting an assessment is not a refund.
 *
 * The line items are waived rather than soft-deleted so a payment already in
 * flight (ACH settles days later) still finds its payable: the webhook marks it
 * paid and posts the payment, and the unit shows a credit for money the
 * association really received, instead of the payment being skipped as
 * "payable not found".
 *
 * One transaction: the status flip, the reversals, the soft-delete and the
 * audit row commit together, so a failure cannot leave a deleted assessment
 * whose units still owe it. The UPDATE returns only the rows it flipped, so a
 * charge paid a moment earlier is not reversed.
 */
export async function deleteAssessmentForCommunity(
  communityId: number,
  assessmentId: number,
  actorUserId: string,
  requestId?: string | null,
): Promise<{ cancelledCount: number; cancelledAmountCents: number }> {
  const scoped = createScopedClient(communityId);
  const existingRows = await scoped.selectFrom<AssessmentRecord>(
    assessments,
    {},
    eq(assessments.id, assessmentId),
  );
  const existing = existingRows[0];
  if (!existing) {
    throw new NotFoundError('Assessment not found');
  }

  return scoped.transaction(async (tx) => {
    const cancelled = (await tx.update(
      assessmentLineItems,
      { status: 'waived' },
      and(
        eq(assessmentLineItems.assessmentId, assessmentId),
        inArray(assessmentLineItems.status, ['pending', 'overdue']),
      ),
    )) as unknown as AssessmentLineItemRecord[];

    let cancelledAmountCents = 0;
    for (const lineItem of cancelled) {
      const owedCents = lineItem.amountCents + lineItem.lateFeeCents;
      if (owedCents === 0) continue;
      cancelledAmountCents += owedCents;
      await postLedgerEntry(tx, {
        entryType: 'adjustment',
        amountCents: -owedCents,
        description: `Charge canceled: assessment "${existing.title}" was deleted (line item #${lineItem.id})`,
        sourceType: 'assessment',
        sourceId: String(lineItem.id),
        unitId: lineItem.unitId,
        metadata: {
          assessmentId,
          lineItemId: lineItem.id,
          notes: 'Assessment deleted',
        },
        createdByUserId: actorUserId,
        requestId: requestId ?? undefined,
      });
    }

    await tx.softDelete(assessments, eq(assessments.id, assessmentId));

    const summary = { cancelledCount: cancelled.length, cancelledAmountCents };
    await tx.logAudit({
      userId: actorUserId,
      action: 'delete',
      resourceType: 'assessment',
      resourceId: String(assessmentId),
      oldValues: existing,
      newValues: summary,
      metadata: { requestId: requestId ?? null },
    });

    return summary;
  });
}

export async function listAssessmentLineItemsForCommunity(
  communityId: number,
  assessmentId: number,
  unitId?: number,
): Promise<Array<AssessmentLineItemRecord & { unitLabel: string }>> {
  const scoped = createScopedClient(communityId);
  const whereClause = unitId !== undefined
    ? and(eq(assessmentLineItems.assessmentId, assessmentId), eq(assessmentLineItems.unitId, unitId))
    : eq(assessmentLineItems.assessmentId, assessmentId);

  const rows = await scoped
    .selectFrom<AssessmentLineItemRecord>(assessmentLineItems, {}, whereClause)
    .orderBy(asc(assessmentLineItems.dueDate), asc(assessmentLineItems.id));

  // The assessment's line-item table shows "Unit 1B", not the unit's row id.
  return withUnitLabels(
    scoped,
    rows.map((row) => ({
      ...row,
      status: assertLineItemStatus(row.status),
    })),
  );
}

export async function generateAssessmentLineItemsForCommunity(
  communityId: number,
  assessmentId: number,
  actorUserId: string | null,
  dueDateOverride?: string | null,
  requestId?: string | null,
): Promise<{ insertedCount: number; skippedCount: number; dueDate: string }> {
  const scoped = createScopedClient(communityId);
  const assessmentRows = await scoped.selectFrom<AssessmentRecord>(
    assessments,
    {},
    eq(assessments.id, assessmentId),
  );
  const assessment = assessmentRows[0];
  if (!assessment) {
    throw new NotFoundError('Assessment not found');
  }

  const today = await communityToday(scoped, communityId);
  const dueDate = computeDueDate(assessment, dueDateOverride, today);
  // A one-time charge due before today is overdue on the next cron run, and
  // past its grace days it takes a late fee on every unit at once. Recurring
  // overrides may still back-date a missed period.
  if (assessment.frequency === 'one_time') {
    if (dueDate < today) {
      throw new UnprocessableEntityError(
        `The due date can’t be before today, ${formatDateOnly(today)}. Choose today or a later date.`,
      );
    }
  }
  // These messages reach the manager word for word.
  const outOfRange = assessmentMonthOutOfRange(assessment, dueDate);
  if (outOfRange) {
    throw new UnprocessableEntityError(
      outOfRange === 'before_start'
        ? `This assessment starts on ${formatDateOnly(assessment.startDate)}. Choose a due date in that month or later.`
        : `This assessment ends on ${formatDateOnly(assessment.endDate ?? dueDate)}. Choose a due date in that month or earlier.`,
    );
  }
  const unitRows = await scoped.selectFrom<{ id: number }>(units, { id: units.id });
  if (unitRows.length === 0) {
    throw new UnprocessableEntityError('Your Directory has no units yet. Add units, then generate charges.');
  }

  // "Already generated" = any item for this assessment in the same billing
  // period (see billingPeriodFor); a one-time assessment has a single period,
  // so any item for it at all, whatever its due date — the manager picks the
  // due date (Generate charges), and a second pick must not charge again.
  // Two concurrent generations can both read an empty set here; the insert
  // below skips what the other one charged first (unique index 0104).
  // ponytail: the index keys on the due date, not the period, so two
  // concurrent calls with DIFFERENT due dates in one period both charge.
  // Trigger: a unit with two live line items for one assessment period.
  const period = billingPeriodFor(assessment, dueDate);
  const existingRows = await scoped.selectFrom<AssessmentLineItemRecord>(
    assessmentLineItems,
    {},
    period
      ? and(
        eq(assessmentLineItems.assessmentId, assessmentId),
        gte(assessmentLineItems.dueDate, period.start),
        lt(assessmentLineItems.dueDate, period.endExclusive),
      )
      : eq(assessmentLineItems.assessmentId, assessmentId),
  );
  const existingUnitIds = new Set(existingRows.map((row) => row.unitId));

  const toInsert = unitRows
    .map((unitRow) => unitRow.id)
    .filter((unitId) => !existingUnitIds.has(unitId))
    .map((unitId) => ({
      assessmentId,
      unitId,
      amountCents: assessment.amountCents,
      dueDate,
      status: 'pending' as const,
      lateFeeCents: 0,
    }));

  if (toInsert.length === 0) {
    return { insertedCount: 0, skippedCount: unitRows.length, dueDate };
  }

  // One transaction: a charge without its ledger entry would read as charged,
  // so a retry would skip it and the unit's balance would stay short. A unit a
  // concurrent generation charged first is not returned, so it gets no ledger
  // entry and counts as skipped below.
  const typedInsertedRows = await scoped.transaction(async (tx) => {
    const rows = (await tx.insert(assessmentLineItems, toInsert, {
      onConflictDoNothing: true,
    })) as unknown as AssessmentLineItemRecord[];
    for (const lineItem of rows) {
      await postLedgerEntry(tx, {
        entryType: 'assessment',
        amountCents: lineItem.amountCents,
        description: toLineItemDescription(assessment, lineItem.dueDate),
        sourceType: 'assessment',
        sourceId: String(lineItem.id),
        unitId: lineItem.unitId,
        metadata: {
          assessmentId,
          lineItemId: lineItem.id,
        },
        createdByUserId: actorUserId,
        requestId: requestId ?? undefined,
      });
    }
    return rows;
  });

  await logAuditEvent({
    userId: actorUserId,
    action: 'create',
    resourceType: 'assessment_line_item_batch',
    resourceId: String(assessmentId),
    communityId,
    newValues: {
      assessmentId,
      dueDate,
      insertedCount: typedInsertedRows.length,
      skippedCount: unitRows.length - typedInsertedRows.length,
    },
    metadata: { requestId: requestId ?? null },
  });

  return {
    insertedCount: typedInsertedRows.length,
    skippedCount: unitRows.length - typedInsertedRows.length,
    dueDate,
  };
}

async function requireConnectAccount(
  communityId: number,
): Promise<StripeConnectedAccountRecord> {
  const scoped = createScopedClient(communityId);
  const rows = await scoped.selectFrom<StripeConnectedAccountRecord>(stripeConnectedAccounts, {});
  const record = rows[0];
  if (!record) {
    throw new UnprocessableEntityError('Stripe Connect account is not configured for this community');
  }
  return record;
}

/**
 * The connected account id a direct-charge Stripe call must be made against.
 *
 * Every read or write of a PaymentIntent created under direct charges needs
 * this — omitting it does not fall back to the platform account, it raises
 * `No such payment_intent`, which reads like a missing record rather than a
 * missing header. Extracted so the three call sites cannot drift (F-15).
 */
async function requireConnectedAccountId(communityId: number): Promise<string> {
  const record = await requireConnectAccount(communityId);
  return record.stripeAccountId;
}

/**
 * The effective fee policy. **Always `association_absorbs` (F-16).**
 *
 * ── Why `owner_pays` is refused rather than fixed ──
 *
 * In `owner_pays` the resident was charged a grossed-up processing fee computed
 * at the card rate, and `payment_method_types` includes `'card'`, which includes
 * DEBIT. Visa and Mastercard rules prohibit surcharging debit outright — and
 * they bind us through the Stripe agreement, where the remedy is losing card
 * acceptance, not a fine.
 *
 * The two ways to keep the mode were: charge one uniform fee across every
 * method (compliant, but an ACH payer's fee on a $2,000 assessment goes from
 * about $5 to about $60, and it removes any reason to use the cheapest rail);
 * or detect the card's funding type and waive the fee for debit (fair, but
 * funding type is not reliably known until the payment method is attached, so
 * it needs a confirm-time re-price and is the most fragile option).
 *
 * The owner chose to retire the mode instead. Associations absorb processing
 * cost — which was already the DEFAULT for every community — so no fee is ever
 * shown to a resident and the surcharge question stops existing rather than
 * being managed.
 *
 * ── Why the stored value is read and then ignored ──
 *
 * `communitySettings.paymentFeePolicy` is left in place untouched. Deleting it
 * would need a migration over a JSONB blob to reverse a product decision that
 * could reasonably be revisited, and the stored value is still worth reading:
 * it is how the settings UI explains to a PM that their old choice is no longer
 * honoured. Behaviour is uniform; history is intact.
 */
export async function getCommunityFeePolicy(_communityId: number): Promise<PaymentFeePolicy> {
  return 'association_absorbs';
}

/** The stored (possibly no-longer-honoured) preference. For settings copy only. */
export async function getStoredFeePolicyPreference(
  communityId: number,
): Promise<PaymentFeePolicy> {
  const scoped = createScopedClient(communityId);
  const rows = await scoped.selectFrom(communities, {}, eq(communities.id, communityId));
  const community = rows[0] as Record<string, unknown> | undefined;
  const settings = community?.communitySettings as Record<string, unknown> | undefined;
  const policy = settings?.paymentFeePolicy;
  if (policy === 'owner_pays' || policy === 'association_absorbs') {
    return policy;
  }
  return DEFAULT_FEE_POLICY;
}

export interface SetCommunityFeePolicyResult {
  /**
   * The fee policy that was active before this update — defaults to
   * `'association_absorbs'` if `communitySettings.paymentFeePolicy` was
   * unset (matches the route's pre-A3 fallback). Useful for `oldValues`
   * in audit logs.
   */
  oldPolicy: string;
  /** The new policy now persisted in `communitySettings`. */
  newPolicy: PaymentFeePolicy;
}

/**
 * Set the community's `communitySettings.paymentFeePolicy`. Returns the
 * pre-update value so the route can include it in `audit.oldValues`.
 *
 * The write is an atomic JSONB merge (mergeCommunitySettings), so other
 * settings keys are never touched — the earlier read-modify-write could lose
 * a concurrent update to a different key.
 */
export async function setCommunityFeePolicy(
  communityId: number,
  newPolicy: PaymentFeePolicy,
): Promise<SetCommunityFeePolicyResult> {
  const scoped = createScopedClient(communityId);
  const rows = await scoped.selectFrom(communities, {}, eq(communities.id, communityId));
  const community = rows[0] as Record<string, unknown> | undefined;
  const currentSettings = (community?.communitySettings as Record<string, unknown>) ?? {};
  const oldPolicy =
    (currentSettings['paymentFeePolicy'] as string | undefined) ?? 'association_absorbs';

  await mergeCommunitySettings(communityId, { paymentFeePolicy: newPolicy });

  return { oldPolicy, newPolicy };
}

async function getAssessmentPayableById(
  communityId: number,
  payableId: number,
): Promise<PayableRecord | null> {
  const scoped = createScopedClient(communityId);
  const [lineItem] = await scoped.selectFrom<AssessmentLineItemRecord>(
    assessmentLineItems,
    {},
    eq(assessmentLineItems.id, payableId),
  );
  if (!lineItem) return null;

  return {
    payableType: 'assessment_line_item',
    payableId: lineItem.id,
    payableSourceType: 'assessment',
    payableSourceId: String(lineItem.id),
    communityId,
    unitId: lineItem.unitId,
    amountCents: lineItem.amountCents,
    status: lineItem.status,
    paidAt: lineItem.paidAt,
    paymentIntentId: lineItem.paymentIntentId,
    assessmentId: lineItem.assessmentId,
    leaseId: null,
    dueDate: lineItem.dueDate,
    lateFeeCents: lineItem.lateFeeCents,
  };
}

async function getRentPayableById(
  communityId: number,
  payableId: number,
): Promise<PayableRecord | null> {
  const scoped = createScopedClient(communityId);
  let rentRows: RentObligationRecord[];
  try {
    rentRows = await scoped.selectFrom<RentObligationRecord>(
      rentObligations,
      {},
      eq(rentObligations.id, payableId),
    );
  } catch (err) {
    if (isMissingRelationError(err)) return null;
    throw err;
  }
  const [obligation] = rentRows;
  if (!obligation) return null;

  return {
    payableType: 'rent_obligation',
    payableId: obligation.id,
    payableSourceType: 'rent',
    payableSourceId: String(obligation.id),
    communityId,
    unitId: obligation.unitId,
    amountCents: obligation.amountCents,
    status: obligation.status,
    paidAt: obligation.status === 'paid' ? obligation.updatedAt : null,
    paymentIntentId: obligation.paymentIntentId,
    assessmentId: null,
    leaseId: obligation.leaseId,
    dueDate: obligation.dueDate,
    lateFeeCents: 0,
  };
}

async function getPayableById(
  communityId: number,
  payableType: PayableType,
  payableId: number,
): Promise<PayableRecord | null> {
  if (payableType === 'assessment_line_item') {
    return getAssessmentPayableById(communityId, payableId);
  }
  return getRentPayableById(communityId, payableId);
}

/**
 * Read a PaymentIntent the actor created in this community, or refuse.
 *
 * Used before updating a PI (update-intent route) and before showing a PI's
 * status (the `/payments/success` return page). Both matches are EXACT: the
 * PI's `userId` metadata must equal the actor and its `communityId` metadata
 * must equal the community. A PI missing either key belongs to no one and is
 * refused — the earlier `if (piUserId && …)` form let a PI with no `userId`
 * through to anyone.
 */
export async function requireActorOwnsPi(
  paymentIntentId: string,
  actorUserId: string,
  communityId: number,
): Promise<Stripe.PaymentIntent> {
  const stripe = getStripeClient();
  // Direct charges live on the connected account, so a bare retrieve against
  // the platform account raises `No such payment_intent` (F-15).
  const stripeAccount = await requireConnectedAccountId(communityId);
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId, undefined, {
    stripeAccount,
  });
  const metadata = intent.metadata ?? {};
  if (
    parseMetadataString(metadata, 'userId') !== actorUserId ||
    parseMetadataInt(metadata, 'communityId') !== communityId
  ) {
    throw new ForbiddenError('You can only access your own payments');
  }
  return intent;
}

export interface UpdatePaymentIntentFeeResult {
  convenienceFeeCents: number;
  totalChargeCents: number;
}

export async function updatePaymentIntentFee(
  communityId: number,
  paymentIntentId: string,
  paymentMethod: 'card' | 'us_bank_account',
  actorUserId: string,
): Promise<UpdatePaymentIntentFeeResult> {
  const stripe = getStripeClient();
  const stripeAccount = await requireConnectedAccountId(communityId);
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId, undefined, {
    stripeAccount,
  });

  // Security: verify the PI belongs to this community
  const piCommunityId = parseMetadataInt(intent.metadata ?? {}, 'communityId');
  if (piCommunityId !== communityId) {
    throw new ForbiddenError('Payment intent does not belong to this community');
  }

  // Prevent updating a PI that's already been confirmed or canceled
  if (intent.status !== 'requires_payment_method' && intent.status !== 'requires_confirmation' && intent.status !== 'requires_action') {
    throw new UnprocessableEntityError('Payment intent cannot be updated in its current state');
  }

  const baseAmountCents = parseMetadataInt(intent.metadata, 'baseAmountCents');
  if (!baseAmountCents || baseAmountCents <= 0) {
    throw new UnprocessableEntityError('Payment intent is missing base amount metadata');
  }

  // No `application_fee_amount`. These are direct charges on an account that
  // pays Stripe's fees itself, so Stripe already deducts processing from the
  // association. An application fee would be charged ON TOP of that: setting it
  // to the estimated processing fee made the association pay it twice.
  await stripe.paymentIntents.update(
    paymentIntentId,
    {
      amount: baseAmountCents,
      metadata: {
        ...intent.metadata,
        convenienceFeeCents: '0',
        paymentMethod,
      },
    },
    { stripeAccount },
  );

  return { convenienceFeeCents: 0, totalChargeCents: baseAmountCents };
}

export interface CreatePaymentIntentResult {
  paymentIntentId: string;
  clientSecret: string;
  amountCents: number;
  convenienceFeeCents: number;
  totalChargeCents: number;
  currency: string;
  feePolicy: PaymentFeePolicy;
  /**
   * The association's connected account.
   *
   * The browser MUST initialise Stripe.js with `{ stripeAccount }` — a
   * direct-charge client secret does not resolve against the platform account,
   * so without this the payment element fails to mount and the resident sees a
   * blank dialog rather than an error (F-15).
   */
  stripeAccountId: string;
}

interface PayableIntentInput {
  payableType: PayableType;
  payableId: number;
  actorUserId: string;
  allowedUnitId?: number;
  requestId?: string | null;
}

/** How often to start over when another request changed the charge's intent mid-flight. */
const CREATE_INTENT_MAX_ATTEMPTS = 3;

/**
 * Open the payment form for a charge, keeping ONE live PaymentIntent per charge.
 *
 * A charge's row holds the only intent whose client secret anyone may hold. So
 * before a new one is handed out, the row's current intent is read from Stripe
 * and either reused, canceled, or (if its money is already moving) the request
 * is refused. The new id is then stored with a compare-and-swap: if the row
 * changed since it was read, this request cancels the intent it just made,
 * whose secret has not left the server, and starts over.
 *
 * No Stripe idempotency key on the create, on purpose: Stripe replays the first
 * response for a key, so a key derived from the charge could hand back an
 * intent that has since been canceled. No row lock either: it would be held
 * across the network.
 */
async function createPaymentIntentForPayable(
  communityId: number,
  input: PayableIntentInput,
): Promise<CreatePaymentIntentResult> {
  for (let attempt = 0; attempt < CREATE_INTENT_MAX_ATTEMPTS; attempt += 1) {
    const result = await tryCreatePaymentIntentForPayable(communityId, input);
    if (result) return result;
  }
  throw new ConflictError(
    'Someone else is opening a payment for this charge right now. Please try again in a minute.',
  );
}

/** One attempt. Null means the charge's intent changed underneath it; start over. */
async function tryCreatePaymentIntentForPayable(
  communityId: number,
  input: PayableIntentInput,
): Promise<CreatePaymentIntentResult | null> {
  const payable = await getPayableById(communityId, input.payableType, input.payableId);
  if (!payable) {
    if (input.payableType === 'assessment_line_item') {
      throw new NotFoundError('Assessment line item not found');
    }
    throw new NotFoundError('Payable item not found');
  }
  if (input.allowedUnitId !== undefined && payable.unitId !== input.allowedUnitId) {
    throw new ForbiddenError('You can only pay payables for your own unit');
  }
  if (payable.status === 'paid' || payable.status === 'waived') {
    throw new UnprocessableEntityError('This payable is not payable in its current state');
  }

  let connectAccount = await requireConnectAccount(communityId);
  // The saved flags are only refreshed when a manager finishes onboarding or
  // opens payment settings, and Stripe often enables charges after both (while
  // it verifies). Ask Stripe before turning a resident away. If Stripe cannot
  // be asked, the saved answer stands.
  if (!connectAccount.onboardingComplete || !connectAccount.chargesEnabled) {
    try {
      connectAccount = {
        ...connectAccount,
        ...(await syncConnectAccount(communityId, connectAccount)),
      };
    } catch (error) {
      console.warn('[finance] could not re-read the connected account', {
        communityId,
        stripeAccountId: connectAccount.stripeAccountId,
        error: formatErrorForLog(error),
      });
    }
  }
  if (!connectAccount.onboardingComplete || !connectAccount.chargesEnabled) {
    throw new UnprocessableEntityError('Stripe Connect onboarding is incomplete for this community');
  }

  const stripe = getStripeClient();
  const { stripeAccountId } = connectAccount;
  const amountCents = payable.amountCents + payable.lateFeeCents;
  if (amountCents <= 0) {
    throw new BadRequestError('Payable amount must be greater than zero');
  }

  const feePolicy = await getCommunityFeePolicy(communityId);

  const toResult = (intent: Stripe.PaymentIntent): CreatePaymentIntentResult => {
    if (!intent.client_secret) {
      throw new Error('Stripe did not return a client_secret for PaymentIntent');
    }
    return {
      paymentIntentId: intent.id,
      clientSecret: intent.client_secret,
      amountCents,
      convenienceFeeCents: 0,
      totalChargeCents: amountCents,
      currency: intent.currency,
      feePolicy,
      stripeAccountId,
    };
  };

  const current = payable.paymentIntentId
    ? await readIntentOrRefuse(stripe, payable.paymentIntentId, stripeAccountId)
    : null;
  if (current) {
    assertNoPaymentInFlight(current);
    if (isIntentOpen(current)) {
      // Reuse only what this payer would have been given anyway. The receipt
      // and the ledger take the payer from the intent's metadata, so a co-owner
      // must not be handed the other owner's intent, and a late fee added since
      // makes the old amount wrong.
      const reusable =
        parseMetadataString(current.metadata ?? {}, 'userId') === input.actorUserId
        && parseMetadataInt(current.metadata ?? {}, 'baseAmountCents') === amountCents
        && current.amount === amountCents;
      if (reusable) {
        // Read again after the Stripe call: the charge may have been paid or
        // given another intent while it was in the air.
        const latest = await getPayableById(communityId, input.payableType, input.payableId);
        const stillCurrent =
          latest !== null
          && latest.paymentIntentId === current.id
          && isOutstandingStatus(latest.status);
        return stillCurrent ? toResult(current) : null;
      }
      if (!(await cancelOpenIntent(stripe, current.id, stripeAccountId))) return null;
    }
  }

  const stripeMetadataBase: StripePayableMetadata = {
    communityId: String(communityId),
    payableType: input.payableType,
    payableId: String(payable.payableId),
    payableSourceType: payable.payableSourceType,
    payableSourceId: payable.payableSourceId,
    unitId: String(payable.unitId),
    userId: input.actorUserId,
    baseAmountCents: String(amountCents),
    convenienceFeeCents: '0',
    ...toLegacyMetadata(payable),
  };
  const stripeMetadata: Stripe.MetadataParam = { ...stripeMetadataBase };

  // ── DIRECT charge, not a destination charge (F-15) ──────────────────────
  //
  // The `{ stripeAccount }` request option creates the PaymentIntent ON the
  // association's own connected account. Three things change, all of them the
  // point:
  //
  //  1. Assessment funds never transit PropertyPro's Stripe balance. Our
  //     customers are fiduciaries with association-funds segregation duties;
  //     money briefly sitting in a vendor's account is the kind of detail that
  //     surfaces in an association's annual audit.
  //  2. The association becomes the merchant of record, so a chargeback on a
  //     $4,000 special assessment debits THEIR balance, not ours. On a
  //     destination charge the platform carries that liability and recovers
  //     from the association only if it can.
  //  3. Money-transmission questions stop arising, because we stop holding and
  //     forwarding other people's money.
  //
  // PropertyPro takes no cut, so no `application_fee_amount` is set anywhere.
  //
  // ⚠️ EVERY later call touching this PaymentIntent must pass the same
  // `{ stripeAccount }`, and the BROWSER must initialise Stripe.js with it too
  // — a direct-charge client secret is not resolvable from the platform
  // account. That is why `stripeAccountId` is returned to the caller.
  const intent = await createGuardedIntent(
    stripe,
    {
      amount: amountCents,
      currency: 'usd',
      payment_method_types: ['card', 'us_bank_account'],
      metadata: stripeMetadata,
    },
    stripeAccountId,
  );

  // The compare-and-swap. Nobody has this intent's client secret yet, so losing
  // here costs nothing.
  const stored = await storePayableIntent(communityId, payable, intent.id);
  if (!stored) {
    await cancelOpenIntent(stripe, intent.id, stripeAccountId).catch((err: unknown) => {
      console.warn('[finance] could not cancel an unused PaymentIntent', {
        communityId,
        paymentIntentId: intent.id,
        error: formatErrorForLog(err),
      });
    });
    return null;
  }

  await logAuditEvent({
    userId: input.actorUserId,
    action: 'update',
    resourceType: payable.payableType === 'rent_obligation' ? 'rent_obligation' : 'assessment_line_item',
    resourceId: String(payable.payableId),
    communityId,
    oldValues: {
      paymentIntentId: payable.paymentIntentId,
    },
    newValues: {
      paymentIntentId: intent.id,
      amountCents,
      payableType: input.payableType,
      payableId: payable.payableId,
    },
    metadata: { requestId: input.requestId ?? null },
  });

  return toResult(intent);
}

/**
 * Make `intentId` the charge's live intent, only if the charge is still owed
 * and still holds the intent `payable` was read with. False when it is not.
 */
async function storePayableIntent(
  communityId: number,
  payable: PayableRecord,
  intentId: string,
): Promise<boolean> {
  const scoped = createScopedClient(communityId);
  const previous = payable.paymentIntentId;
  const rows =
    payable.payableType === 'assessment_line_item'
      ? await scoped.update(
          assessmentLineItems,
          { paymentIntentId: intentId },
          and(
            eq(assessmentLineItems.id, payable.payableId),
            inArray(assessmentLineItems.status, ASSESSMENT_OUTSTANDING_STATUSES),
            previous === null
              ? isNull(assessmentLineItems.paymentIntentId)
              : eq(assessmentLineItems.paymentIntentId, previous),
          ),
        )
      : await scoped.update(
          rentObligations,
          { paymentIntentId: intentId },
          and(
            eq(rentObligations.id, payable.payableId),
            inArray(rentObligations.status, RENT_OUTSTANDING_STATUSES),
            previous === null
              ? isNull(rentObligations.paymentIntentId)
              : eq(rentObligations.paymentIntentId, previous),
          ),
        );
  return rows.length > 0;
}

export async function createPaymentIntentForLineItem(
  communityId: number,
  input: CreatePaymentIntentInput,
): Promise<CreatePaymentIntentResult> {
  const payableType = input.payableType ?? 'assessment_line_item';
  const payableId = input.payableId ?? input.lineItemId;

  return createPaymentIntentForPayable(communityId, {
    payableType,
    payableId,
    actorUserId: input.actorUserId,
    allowedUnitId: input.allowedUnitId,
    requestId: input.requestId,
  });
}

export async function listPaymentHistoryForCommunity(
  communityId: number,
  unitId?: number,
): Promise<Array<PaymentHistoryRecord & { unitLabel: string }>> {
  const scoped = createScopedClient(communityId);
  const assessmentWhereClause = unitId !== undefined
    ? and(eq(assessmentLineItems.unitId, unitId), eq(assessmentLineItems.status, 'paid'))
    : eq(assessmentLineItems.status, 'paid');

  const assessmentRows = await scoped
    .selectFrom<AssessmentLineItemRecord>(assessmentLineItems, {}, assessmentWhereClause)
    .orderBy(desc(assessmentLineItems.paidAt), desc(assessmentLineItems.id));

  const rentWhereClause = unitId !== undefined
    ? and(eq(rentObligations.unitId, unitId), eq(rentObligations.status, 'paid'))
    : eq(rentObligations.status, 'paid');
  let rentRows: RentObligationRecord[] = [];
  try {
    rentRows = await scoped
      .selectFrom<RentObligationRecord>(rentObligations, {}, rentWhereClause)
      .orderBy(desc(rentObligations.updatedAt), desc(rentObligations.id));
  } catch (err) {
    if (!isMissingRelationError(err)) {
      throw err;
    }
  }

  const assessmentHistory: PaymentHistoryRecord[] = assessmentRows.map((row) => ({
    payableType: 'assessment_line_item',
    payableId: row.id,
    payableSourceType: 'assessment',
    payableSourceId: String(row.id),
    unitId: row.unitId,
    amountCents: row.amountCents,
    dueDate: row.dueDate,
    status: assertLineItemStatus(row.status),
    paidAt: row.paidAt,
    assessmentId: row.assessmentId,
    leaseId: null,
    lateFeeCents: row.lateFeeCents,
  }));
  const rentHistory: PaymentHistoryRecord[] = rentRows.map((row) => ({
    payableType: 'rent_obligation',
    payableId: row.id,
    payableSourceType: 'rent',
    payableSourceId: String(row.id),
    unitId: row.unitId,
    amountCents: row.amountCents,
    dueDate: row.dueDate,
    status: row.status,
    paidAt: row.updatedAt,
    assessmentId: null,
    leaseId: row.leaseId,
    lateFeeCents: 0,
  }));

  const history = [...assessmentHistory, ...rentHistory].sort((a, b) => {
    const aTime = a.paidAt ? a.paidAt.getTime() : 0;
    const bTime = b.paidAt ? b.paidAt.getTime() : 0;
    return bTime - aTime;
  });
  // Recent payments shows "Unit 1B", not the unit's row id.
  return withUnitLabels(scoped, history);
}

export interface StatementLineItem {
  id: number;
  assessmentId: number | null;
  unitId: number;
  dueDate: string;
  status: PayableStatus;
  amountCents: number;
  lateFeeCents: number;
  paidAt: Date | null;
  paymentIntentId: string | null;
  /** A payment for this row is clearing. Set only by `withPaymentProcessing`. */
  paymentProcessing?: boolean;
}

/**
 * Exact money totals for a statement, computed in SQL over EVERY outstanding
 * item (no date window, no row cap), so they never depend on which rows the
 * list shows. `partially_paid` counts in full, as the portal always did.
 */
export interface StatementSummary {
  totalDueCents: number;
  overdueCount: number;
  outstandingCount: number;
}

export interface UnitStatement {
  unitId: number;
  balanceCents: number;
  ledgerEntries: Awaited<ReturnType<typeof listLedgerEntries>>;
  /** Outstanding items (oldest due first), then history in the window (newest first). */
  lineItems: StatementLineItem[];
  summary: StatementSummary;
  /** True when either list had more than `limit` items; `summary` is still exact. */
  truncated: boolean;
}

/**
 * Rows listed per group. Each source is read with ONE extra row, so
 * `merged.length > limit` is an exact "something was dropped" signal.
 */
const STATEMENT_LINE_ITEM_LIMIT = 200;
/** PDF exports list (practically) everything; the PDF prints a note past this. */
export const STATEMENT_EXPORT_LIMIT = 5000;

// Outstanding = owed. Assessment line items have no partial state; rent does.
const ASSESSMENT_OUTSTANDING_STATUSES: AssessmentLineItemStatus[] = ['pending', 'overdue'];
const RENT_OUTSTANDING_STATUSES: RentObligationRecord['status'][] = ['pending', 'partially_paid', 'overdue'];

interface StatementReadOptions {
  unitId?: number;
  startDate?: string;
  endDate?: string;
  limit: number;
}

interface StatementRead {
  outstanding: StatementLineItem[];
  history: StatementLineItem[];
  summary: StatementSummary;
  truncated: boolean;
  outstandingRows: number;
  historyRows: number;
}

interface StatementSummaryRow {
  [key: string]: unknown;
  totalDueCents: number | string | null;
  overdueCount: number;
  outstandingCount: number;
}

function andAll(clauses: SQL[]): SQL | undefined {
  if (clauses.length === 0) return undefined;
  return clauses.length === 1 ? clauses[0] : and(...clauses);
}

/**
 * Outstanding rows whose intent is looked up per statement.
 * ponytail: 10 lookups, oldest due first; later rows fall back to the server's
 * refusal when Pay Now is pressed. Trigger: a resident reports a clearing
 * payment their statement does not mark.
 */
const PROCESSING_LOOKUP_LIMIT = 10;

/**
 * Mark the outstanding rows whose payment is already moving, so a resident with
 * a bank debit clearing is not offered Pay Now again.
 *
 * Read live from Stripe, and only for owed rows that have an intent. A stored
 * flag driven by webhooks could get stuck on and hide Pay Now for good. This is
 * display only: when Stripe is slow or down the row is left unmarked and the
 * create-intent guard, which refuses rather than guesses, still decides.
 */
export async function withPaymentProcessing(
  communityId: number,
  statement: UnitStatement,
): Promise<UnitStatement> {
  const candidates = statement.lineItems
    .filter((item) => item.paymentIntentId !== null && isOutstandingStatus(item.status))
    .slice(0, PROCESSING_LOOKUP_LIMIT);
  if (candidates.length === 0) return statement;

  const inFlight = new Set<string>();
  try {
    const stripe = getStripeClient();
    const account = await requireConnectedAccountId(communityId);
    await Promise.all(
      candidates.map(async ({ paymentIntentId }) => {
        const intent = await readIntentForDisplay(stripe, paymentIntentId!, account);
        if (intent && isIntentInFlight(intent)) inFlight.add(intent.id);
      }),
    );
  } catch (err) {
    console.warn('[finance] payment status lookup skipped', {
      communityId,
      error: formatErrorForLog(err),
    });
  }

  return {
    ...statement,
    lineItems: statement.lineItems.map((item) => ({
      ...item,
      paymentProcessing: item.paymentIntentId !== null && inFlight.has(item.paymentIntentId),
    })),
  };
}

/** Whether a charge's recorded payment has been taken or is clearing. Throws if Stripe cannot say. */
export async function isPaymentSettledOrInFlight(
  communityId: number,
  paymentIntentId: string,
): Promise<boolean> {
  const account = await requireConnectedAccountId(communityId);
  const intent = await readIntentOrRefuse(getStripeClient(), paymentIntentId, account);
  return intent !== null && isIntentInFlight(intent);
}

function isOutstandingStatus(status: PayableStatus): boolean {
  return (
    (ASSESSMENT_OUTSTANDING_STATUSES as readonly string[]).includes(status)
    || (RENT_OUTSTANDING_STATUSES as readonly string[]).includes(status)
  );
}

/**
 * The one statement reader, shared by the unit and community statements.
 *
 * OUTSTANDING (pending | partially_paid | overdue) ignores the date window: an
 * item overdue for 120 days, or due next month, is still money owed. Before
 * 2026-09-30 the default 90-day window dropped both from "Total due" while the
 * ledger balance kept them. It is ordered oldest-due first, so a cap drops the
 * newest items, never the most overdue.
 *
 * HISTORY (every other status) keeps the window and is ordered newest first.
 */
async function readStatementLineItems(
  scoped: ReturnType<typeof createScopedClient>,
  options: StatementReadOptions,
): Promise<StatementRead> {
  const { unitId, startDate, endDate, limit } = options;

  const assessmentBase: SQL[] = unitId === undefined ? [] : [eq(assessmentLineItems.unitId, unitId)];
  const assessmentWindow: SQL[] = [
    ...(startDate !== undefined ? [gte(assessmentLineItems.dueDate, startDate)] : []),
    ...(endDate !== undefined ? [lte(assessmentLineItems.dueDate, endDate)] : []),
  ];
  const assessmentOutstanding = andAll([
    ...assessmentBase,
    inArray(assessmentLineItems.status, ASSESSMENT_OUTSTANDING_STATUSES),
  ]);
  const assessmentHistory = andAll([
    ...assessmentBase,
    notInArray(assessmentLineItems.status, ASSESSMENT_OUTSTANDING_STATUSES),
    ...assessmentWindow,
  ]);

  const rentBase: SQL[] = unitId === undefined ? [] : [eq(rentObligations.unitId, unitId)];
  const rentWindow: SQL[] = [
    ...(startDate !== undefined ? [gte(rentObligations.dueDate, startDate)] : []),
    ...(endDate !== undefined ? [lte(rentObligations.dueDate, endDate)] : []),
  ];
  const rentOutstanding = andAll([...rentBase, inArray(rentObligations.status, RENT_OUTSTANDING_STATUSES)]);
  const rentHistory = andAll([
    ...rentBase,
    notInArray(rentObligations.status, RENT_OUTSTANDING_STATUSES),
    ...rentWindow,
  ]);

  const [assessmentOutstandingRows, assessmentHistoryRows, [assessmentSummary]] = await Promise.all([
    scoped
      .selectFrom<AssessmentLineItemRecord>(assessmentLineItems, {}, assessmentOutstanding)
      .orderBy(asc(assessmentLineItems.dueDate), asc(assessmentLineItems.id))
      .limit(limit + 1),
    scoped
      .selectFrom<AssessmentLineItemRecord>(assessmentLineItems, {}, assessmentHistory)
      .orderBy(desc(assessmentLineItems.dueDate), desc(assessmentLineItems.id))
      .limit(limit + 1),
    scoped.selectFrom<StatementSummaryRow>(
      assessmentLineItems,
      {
        totalDueCents: sql<string>`coalesce(sum(${assessmentLineItems.amountCents} + ${assessmentLineItems.lateFeeCents}), 0)::bigint`,
        overdueCount: sql<number>`(count(*) filter (where ${assessmentLineItems.status} = 'overdue'))::int`,
        outstandingCount: sql<number>`count(*)::int`,
      },
      assessmentOutstanding,
    ),
  ]);

  // rent_obligations may not exist in older environments (42P01): no rent.
  let rentOutstandingRows: RentObligationRecord[] = [];
  let rentHistoryRows: RentObligationRecord[] = [];
  let rentSummary: StatementSummaryRow | undefined;
  try {
    [rentOutstandingRows, rentHistoryRows, [rentSummary]] = await Promise.all([
      scoped
        .selectFrom<RentObligationRecord>(rentObligations, {}, rentOutstanding)
        .orderBy(asc(rentObligations.dueDate), asc(rentObligations.id))
        .limit(limit + 1),
      scoped
        .selectFrom<RentObligationRecord>(rentObligations, {}, rentHistory)
        .orderBy(desc(rentObligations.dueDate), desc(rentObligations.id))
        .limit(limit + 1),
      scoped.selectFrom<StatementSummaryRow>(
        rentObligations,
        {
          // Rent carries no late fee on a statement (forced to 0 below).
          totalDueCents: sql<string>`coalesce(sum(${rentObligations.amountCents}), 0)::bigint`,
          overdueCount: sql<number>`(count(*) filter (where ${rentObligations.status} = 'overdue'))::int`,
          outstandingCount: sql<number>`count(*)::int`,
        },
        rentOutstanding,
      ),
    ]);
  } catch (err) {
    if (!isMissingRelationError(err)) {
      throw err;
    }
  }

  const fromAssessment = (row: AssessmentLineItemRecord): StatementLineItem => ({
    id: row.id,
    assessmentId: row.assessmentId,
    unitId: row.unitId,
    dueDate: row.dueDate,
    status: assertLineItemStatus(row.status),
    amountCents: row.amountCents,
    lateFeeCents: row.lateFeeCents,
    paidAt: row.paidAt,
    paymentIntentId: row.paymentIntentId,
  });
  const fromRent = (row: RentObligationRecord): StatementLineItem => ({
    id: row.id,
    assessmentId: null,
    unitId: row.unitId,
    dueDate: row.dueDate,
    status: row.status,
    amountCents: row.amountCents,
    lateFeeCents: 0,
    paidAt: null,
    paymentIntentId: row.paymentIntentId,
  });

  // Stable sorts: same-date ties keep assessments before rent.
  const outstanding = [...assessmentOutstandingRows.map(fromAssessment), ...rentOutstandingRows.map(fromRent)]
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const history = [...assessmentHistoryRows.map(fromAssessment), ...rentHistoryRows.map(fromRent)]
    .sort((a, b) => b.dueDate.localeCompare(a.dueDate));

  const count = (value: number | string | null | undefined): number => Number(value ?? 0);
  return {
    outstanding: outstanding.slice(0, limit),
    history: history.slice(0, limit),
    summary: {
      totalDueCents: count(assessmentSummary?.totalDueCents) + count(rentSummary?.totalDueCents),
      overdueCount: count(assessmentSummary?.overdueCount) + count(rentSummary?.overdueCount),
      outstandingCount: count(assessmentSummary?.outstandingCount) + count(rentSummary?.outstandingCount),
    },
    truncated: outstanding.length > limit || history.length > limit,
    outstandingRows: outstanding.length,
    historyRows: history.length,
  };
}

export async function buildUnitStatement(
  communityId: number,
  unitId: number,
  startDate?: string,
  endDate?: string,
  options: { limit?: number } = {},
): Promise<UnitStatement> {
  const scoped = createScopedClient(communityId);
  const limit = options.limit ?? STATEMENT_LINE_ITEM_LIMIT;
  const read = await readStatementLineItems(scoped, { unitId, startDate, endDate, limit });

  const ledgerEntriesForUnit = await listLedgerEntries(scoped, {
    unitId,
    startDate,
    endDate,
    limit: 500,
  });
  const balanceCents = await getUnitLedgerBalance(scoped, unitId);

  // A capped list still looks complete to its reader, so never cap it
  // silently: flag it for the page and report it (roadmap 3.8).
  if (read.truncated) {
    captureMessage('unit_statement_truncated', {
      level: 'warning',
      extra: {
        communityId,
        unitId,
        outstandingRows: read.outstandingRows,
        historyRows: read.historyRows,
        limit,
      },
    });
  }

  return {
    unitId,
    balanceCents,
    ledgerEntries: ledgerEntriesForUnit,
    lineItems: [...read.outstanding, ...read.history],
    summary: read.summary,
    truncated: read.truncated,
  };
}

export interface CommunityStatementLineItem extends StatementLineItem {
  unitNumber: string;
  /** "Unit 1B" / "Bldg A • Unit 1B"; `Unit #<id>` when the unit is gone. */
  unitLabel: string;
}

export interface CommunityStatement {
  balanceCents: number;
  ledgerEntries: Awaited<ReturnType<typeof listLedgerEntries>>;
  /** Outstanding items (oldest due first), then history in the window (newest first). */
  lineItems: CommunityStatementLineItem[];
  summary: StatementSummary;
  /** True when either list had more than `limit` items; `summary` is still exact. */
  truncated: boolean;
}

/**
 * Builds a community-wide statement for the management tier — property_manager
 * / root_manager, admitted by `requirePermission(membership, 'finances', 'read')`
 * on the `manager` matrix row.
 *
 * NOT board members: `resolveMatrixRole` never reads `designation`, so a
 * board-designated user is still `resident` and is routed to
 * `buildUnitStatement` (owner) or refused (tenant).
 *
 * Lists every unit's outstanding items (any due date) and payment history in
 * the window, via the same reader as the unit statement. Each line item
 * includes both `unitId` and `unitNumber` so staff can identify which unit
 * each entry belongs to.
 */
export async function buildCommunityStatement(
  communityId: number,
  startDate?: string,
  endDate?: string,
  options: { limit?: number } = {},
): Promise<CommunityStatement> {
  const scoped = createScopedClient(communityId);
  const limit = options.limit ?? STATEMENT_LINE_ITEM_LIMIT;

  // Unit lookup — used to hydrate unitNumber and unitLabel on every line item.
  interface UnitLookupRow {
    [key: string]: unknown;
    id: number;
    unitNumber: string;
    building: string | null;
  }
  const unitRows = await scoped.selectFrom<UnitLookupRow>(
    units,
    { id: units.id, unitNumber: units.unitNumber, building: units.building },
  );
  const unitById = new Map<number, UnitLookupRow>();
  for (const row of unitRows) {
    unitById.set(row.id, row);
  }

  interface LedgerAmountRow {
    [key: string]: unknown;
    unitId: number | null;
    amountCents: number;
  }
  const [read, ledgerEntriesForCommunity, ledgerAmountRows] = await Promise.all([
    readStatementLineItems(scoped, { startDate, endDate, limit }),
    listLedgerEntries(scoped, { startDate, endDate, limit: 500 }),
    scoped.selectFrom<LedgerAmountRow>(ledgerEntries, {
      unitId: ledgerEntries.unitId,
      amountCents: ledgerEntries.amountCents,
    }),
  ]);

  // Community balance = sum of per-unit balances across all known units, from
  // one read of the ledger. It was one getUnitLedgerBalance query per unit, in
  // series: 100 round trips for a 100-unit community, each holding a pool lane.
  let balanceCents = 0;
  for (const row of ledgerAmountRows) {
    if (row.unitId !== null && unitById.has(row.unitId) && Number.isFinite(row.amountCents)) {
      balanceCents += row.amountCents;
    }
  }

  // The likelier of the two to fire: a ~70-unit community on monthly
  // assessments passes 200 history items in the default 90-day window.
  if (read.truncated) {
    captureMessage('community_statement_truncated', {
      level: 'warning',
      extra: {
        communityId,
        outstandingRows: read.outstandingRows,
        historyRows: read.historyRows,
        limit,
      },
    });
  }

  return {
    balanceCents,
    ledgerEntries: ledgerEntriesForCommunity,
    lineItems: [...read.outstanding, ...read.history].map((item) => {
      const unit = unitById.get(item.unitId);
      return {
        ...item,
        unitNumber: unit?.unitNumber ?? '',
        unitLabel: unit ? formatUnitLabel(unit) : `Unit #${item.unitId}`,
      };
    }),
    summary: read.summary,
    truncated: read.truncated,
  };
}

export async function listDelinquentUnits(
  communityId: number,
  lienThresholdDays: number,
): Promise<Array<{
  unitId: number;
  unitLabel: string;
  overdueAmountCents: number;
  daysOverdue: number;
  lineItemCount: number;
  lienEligible: boolean;
}>> {
  const scoped = createScopedClient(communityId);
  const today = await communityToday(scoped, communityId);
  // Strictly before today — the same predicate processOverdueTransitions uses.
  // An installment due today is not late yet, so it is not delinquent.
  // `pending` stays in the set so an item the daily cron has not yet flipped to
  // `overdue` still counts once it is past due.
  const overdueItems = await scoped.selectFrom<AssessmentLineItemRecord>(
    assessmentLineItems,
    {},
    and(
      inArray(assessmentLineItems.status, ['pending', 'overdue']),
      lt(assessmentLineItems.dueDate, today),
    ),
  );

  const bucket = new Map<number, { overdueAmountCents: number; daysOverdue: number; lineItemCount: number }>();
  for (const item of overdueItems) {
    const daysOverdue = Math.max(0, calendarDaysBetween(item.dueDate, today));
    const current = bucket.get(item.unitId) ?? {
      overdueAmountCents: 0,
      daysOverdue: 0,
      lineItemCount: 0,
    };
    current.overdueAmountCents += item.amountCents + item.lateFeeCents;
    current.daysOverdue = Math.max(current.daysOverdue, daysOverdue);
    current.lineItemCount += 1;
    bucket.set(item.unitId, current);
  }

  // The delinquency table shows "Unit 1B", not the unit's row id.
  return withUnitLabels(
    scoped,
    [...bucket.entries()]
      .map(([unitId, value]) => ({
        unitId,
        overdueAmountCents: value.overdueAmountCents,
        daysOverdue: value.daysOverdue,
        lineItemCount: value.lineItemCount,
        lienEligible: value.daysOverdue >= lienThresholdDays,
      }))
      .sort((a, b) => b.overdueAmountCents - a.overdueAmountCents),
  );
}

export async function waiveLateFeesForUnit(
  communityId: number,
  unitId: number,
  actorUserId: string,
  requestId?: string | null,
): Promise<{ waivedCount: number; waivedAmountCents: number }> {
  const scoped = createScopedClient(communityId);
  const rows = await scoped.selectFrom<AssessmentLineItemRecord>(
    assessmentLineItems,
    {},
    and(
      eq(assessmentLineItems.unitId, unitId),
      inArray(assessmentLineItems.status, ['pending', 'overdue']),
    ),
  );

  const candidates = rows.filter((row) => row.lateFeeCents > 0);
  if (candidates.length === 0) {
    return { waivedCount: 0, waivedAmountCents: 0 };
  }

  let waivedCount = 0;
  let waivedAmountCents = 0;
  for (const candidate of candidates) {
    // Compare-and-swap on the fee we read: a concurrent waiver (double-click,
    // two admins) or a payment that settled the item in between leaves this
    // UPDATE matching no row, and then no second credit is posted.
    const updated = await scoped.update(
      assessmentLineItems,
      { lateFeeCents: 0 },
      and(
        eq(assessmentLineItems.id, candidate.id),
        eq(assessmentLineItems.lateFeeCents, candidate.lateFeeCents),
        inArray(assessmentLineItems.status, ['pending', 'overdue']),
      ),
    );
    if (updated.length === 0) continue;

    waivedCount += 1;
    waivedAmountCents += candidate.lateFeeCents;
    await postLedgerEntry(scoped, {
      entryType: 'adjustment',
      amountCents: -Math.abs(candidate.lateFeeCents),
      description: `Late fee waived for line item #${candidate.id}`,
      sourceType: 'manual',
      sourceId: String(candidate.id),
      unitId: candidate.unitId,
      userId: actorUserId,
      metadata: {
        lineItemId: candidate.id,
        notes: 'Late fee waiver',
      },
      createdByUserId: actorUserId,
      requestId: requestId ?? undefined,
    });
  }

  if (waivedCount === 0) {
    return { waivedCount: 0, waivedAmountCents: 0 };
  }

  await logAuditEvent({
    userId: actorUserId,
    action: 'update',
    resourceType: 'assessment_line_item',
    resourceId: String(unitId),
    communityId,
    newValues: { waivedCount, waivedAmountCents },
    metadata: { requestId: requestId ?? null },
  });

  return { waivedCount, waivedAmountCents };
}

export async function exportLedgerCsv(
  communityId: number,
  unitId?: number,
  startDate?: string,
  endDate?: string,
): Promise<string> {
  const scoped = createScopedClient(communityId);
  const rows = await listLedgerEntries(scoped, {
    unitId,
    startDate,
    endDate,
    limit: 10_000,
  });

  const payload = rows.map((row) => ({
    id: row.id,
    effectiveDate: row.effectiveDate,
    entryType: row.entryType,
    amountDollars: (row.amountCents / 100).toFixed(2),
    description: row.description,
    sourceType: row.sourceType,
    sourceId: row.sourceId ?? '',
    unitId: row.unitId ?? '',
  }));

  return generateCSV(FINANCE_EXPORT_HEADERS, payload);
}

export async function exportStatementPdf(
  communityId: number,
  unitId: number,
  startDate?: string,
  endDate?: string,
): Promise<Uint8Array> {
  const statement = await buildUnitStatement(communityId, unitId, startDate, endDate, {
    limit: STATEMENT_EXPORT_LIMIT,
  });
  return generateFinanceStatementPdf(statement);
}

export async function exportCommunityStatementPdf(
  communityId: number,
  startDate?: string,
  endDate?: string,
): Promise<Uint8Array> {
  const statement = await buildCommunityStatement(communityId, startDate, endDate, {
    limit: STATEMENT_EXPORT_LIMIT,
  });
  return generateCommunityFinanceStatementPdf({
    communityId,
    balanceCents: statement.balanceCents,
    ledgerEntries: statement.ledgerEntries,
    lineItems: statement.lineItems.map((item) => ({
      unitNumber: item.unitNumber,
      dueDate: item.dueDate,
      status: item.status,
      amountCents: item.amountCents,
      lateFeeCents: item.lateFeeCents,
    })),
    truncated: statement.truncated,
  });
}

function getStripeBaseUrl(): string {
  if (process.env.NEXT_PUBLIC_APP_URL) return process.env.NEXT_PUBLIC_APP_URL;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return 'http://localhost:3000';
}

/**
 * Where Stripe's hosted onboarding sends the admin back to. Both carry the
 * community, because `NEXT_PUBLIC_APP_URL` has no tenant subdomain.
 */
function connectOnboardingUrls(communityId: number): { returnUrl: string; refreshUrl: string } {
  const base = getStripeBaseUrl();
  const query = `communityId=${communityId}`;
  return {
    // Stripe sends the admin here when they finish OR leave onboarding, so
    // arriving here does not mean onboarding is complete. The page re-reads
    // the account from Stripe.
    returnUrl: `${base}/settings/payments/connected?${query}`,
    // Stripe sends the admin here when the link has expired or was already
    // used. The payments page shows "Resume Setup", which makes a fresh link.
    refreshUrl: `${base}/settings/payments?${query}`,
  };
}

async function findConnectAccount(
  communityId: number,
): Promise<StripeConnectedAccountRecord | undefined> {
  const scoped = createScopedClient(communityId);
  const rows = await scoped.selectFrom<StripeConnectedAccountRecord>(stripeConnectedAccounts, {});
  return rows[0];
}

/**
 * Starts (or resumes) Stripe Connect onboarding for a community.
 *
 * We create the association's Stripe account through the API, save it, and
 * return a one-time link to Stripe's hosted onboarding page. A community that
 * already has a saved account gets a fresh link for that account instead.
 * Stripe no longer offers OAuth to new Connect platforms, which is what this
 * replaced, so there is no client ID.
 *
 * `stripe_dashboard: full` is the only controller setting passed. Every other
 * default is the one we need, and together they are what Stripe used to call a
 * Standard account: the association pays Stripe's fees, Stripe collects the
 * verification requirements, and Stripe, not PropertyPro, covers a negative
 * balance and recovers it from the association. The association is the
 * merchant, so disputes are theirs.
 */
export async function startConnectOnboarding(
  communityId: number,
  actorUserId: string,
  requestId?: string | null,
): Promise<{ onboardingUrl: string }> {
  const stripe = getStripeClient();
  let stripeAccountId = (await findConnectAccount(communityId))?.stripeAccountId;

  if (!stripeAccountId) {
    const account = await stripe.accounts.create({
      controller: { stripe_dashboard: { type: 'full' } },
      metadata: { communityId: String(communityId) },
    });
    stripeAccountId = account.id;

    const scoped = createScopedClient(communityId);
    try {
      await scoped.insert(stripeConnectedAccounts, {
        stripeAccountId,
        onboardingComplete: false,
        chargesEnabled: false,
        payoutsEnabled: false,
      });
    } catch (error) {
      if (!isNamedUniqueViolation(error, 'stripe_connected_accounts_community_unique')) {
        throw error;
      }
      // Two clicks raced and the other one saved its account first. Use that
      // one. The account created here is left empty in Stripe: it was never
      // onboarded, so it cannot take payments.
      const winner = await findConnectAccount(communityId);
      if (!winner) throw error;
      captureMessage('stripe_connect_account_race', {
        level: 'warning',
        extra: { communityId, unusedStripeAccountId: account.id, requestId: requestId ?? null },
      });
      stripeAccountId = winner.stripeAccountId;
    }

    if (stripeAccountId === account.id) {
      await logAuditEvent({
        userId: actorUserId,
        action: 'create',
        resourceType: 'stripe_connected_account',
        resourceId: stripeAccountId,
        communityId,
        metadata: { requestId: requestId ?? null },
      });
    }
  }

  const { returnUrl, refreshUrl } = connectOnboardingUrls(communityId);
  const link = await stripe.accountLinks.create({
    account: stripeAccountId,
    refresh_url: refreshUrl,
    return_url: returnUrl,
    type: 'account_onboarding',
  });

  await logAuditEvent({
    userId: actorUserId,
    action: 'create',
    resourceType: 'stripe_connect_onboarding_link',
    resourceId: stripeAccountId,
    communityId,
    metadata: { requestId: requestId ?? null },
  });

  return { onboardingUrl: link.url };
}

interface ConnectAccountState {
  onboardingComplete: boolean;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
}

/** Re-reads a saved connected account from Stripe and saves its flags. */
async function syncConnectAccount(
  communityId: number,
  record: StripeConnectedAccountRecord,
): Promise<ConnectAccountState> {
  const stripe = getStripeClient();
  const account = await stripe.accounts.retrieve(record.stripeAccountId);
  const state: ConnectAccountState = {
    onboardingComplete: !!account.details_submitted,
    chargesEnabled: account.charges_enabled,
    payoutsEnabled: account.payouts_enabled,
  };

  const scoped = createScopedClient(communityId);
  await scoped.update(stripeConnectedAccounts, { ...state }, eq(stripeConnectedAccounts.id, record.id));
  return state;
}

/**
 * Runs when Stripe sends the admin back from hosted onboarding. Being sent
 * back does not mean onboarding is finished, so this re-reads the community's
 * saved account from Stripe rather than trusting anything in the URL.
 */
export async function completeConnectOnboarding(
  communityId: number,
  actorUserId: string,
  requestId?: string | null,
): Promise<{ stripeAccountId: string } & ConnectAccountState> {
  const record = await requireConnectAccount(communityId);
  const state = await syncConnectAccount(communityId, record);

  await logAuditEvent({
    userId: actorUserId,
    action: 'update',
    resourceType: 'stripe_connected_account',
    resourceId: record.stripeAccountId,
    communityId,
    metadata: { requestId: requestId ?? null, ...state },
  });

  return { stripeAccountId: record.stripeAccountId, ...state };
}

export async function getConnectStatus(
  communityId: number,
): Promise<{ connected: boolean; stripeAccountId: string | null } & ConnectAccountState> {
  const record = await findConnectAccount(communityId);
  if (!record) {
    return {
      connected: false,
      stripeAccountId: null,
      onboardingComplete: false,
      chargesEnabled: false,
      payoutsEnabled: false,
    };
  }

  const state = await syncConnectAccount(communityId, record);
  return { connected: true, stripeAccountId: record.stripeAccountId, ...state };
}

/**
 * The finance fence and every write it guards, in ONE transaction.
 *
 * The fence row (`finance_stripe_webhook_events`) is inserted first, then
 * `work` writes the payable update, ledger entries and their audit rows through
 * the same transaction client. All of it commits or none of it does, so an
 * existing fence row means the event was fully processed, and a redelivery is
 * skipped. That matters because `ledger_entries` has no unique key: this
 * transaction is the only thing stopping a retry from posting a payment twice.
 *
 * `work` must make no Stripe calls. Do those before calling this, so the
 * transaction never holds a pooled connection open over the network.
 *
 * Returns false when the event had already been processed.
 */
async function runFinanceEventWrites(
  communityId: number,
  event: Stripe.Event,
  work: (tx: ScopedClient) => Promise<void>,
): Promise<boolean> {
  try {
    await createScopedClient(communityId).transaction(async (tx) => {
      await tx.insert(financeStripeWebhookEvents, {
        stripeEventId: event.id,
        eventType: event.type,
        payload: {
          id: event.id,
          type: event.type,
          created: event.created,
        },
      });
      await work(tx);
    });
    return true;
  } catch (err) {
    if (isNamedUniqueViolation(err, 'finance_stripe_webhook_events_event_id_unique')) {
      logFinanceWebhookEvent('info', 'Finance webhook event already processed; skipping', {
        eventId: event.id,
        eventType: event.type,
        communityId,
        errorCode: FINANCE_WEBHOOK_ERROR_CODES.DUPLICATE_EVENT,
        category: 'idempotency',
        metricName: 'finance_webhook_event',
        outcome: 'duplicate',
      });
      return false;
    }
    throw err;
  }
}

/**
 * Whether a finance event may write to `communityId`.
 *
 * A Connect event is signed by Stripe, but it comes from an association's own
 * Stripe account, and whoever controls that account writes the PaymentIntent
 * metadata the handlers trust (`communityId`, `payableId`, `unitId`). Without
 * this check one association's account could mark another community's dues
 * paid. So the event's `account` must be the account connected to the
 * community its metadata names.
 *
 * A platform-account event (no `account`) can only come from a PaymentIntent
 * created with PropertyPro's own key, so its metadata is ours.
 */
async function eventAccountOwnsCommunity(
  event: Stripe.Event,
  communityId: number,
): Promise<boolean> {
  if (!event.account) return true;

  const scoped = createScopedClient(communityId);
  const [record] = await scoped.selectFrom<{ stripeAccountId: string }>(
    stripeConnectedAccounts,
    { stripeAccountId: stripeConnectedAccounts.stripeAccountId },
  );
  if (record?.stripeAccountId === event.account) return true;

  logFinanceWebhookEvent('error', 'Finance webhook event came from an account not connected to its community', {
    eventId: event.id,
    eventType: event.type,
    communityId,
    errorCode: FINANCE_WEBHOOK_ERROR_CODES.CONNECTED_ACCOUNT_MISMATCH,
    category: 'authorization',
    metricName: 'finance_webhook_event',
    outcome: 'skipped',
    payloadSnippet: {
      eventAccount: event.account,
      communityHasConnectedAccount: Boolean(record),
    },
  });
  return false;
}

/**
 * Fire-and-forget payment confirmation email to the payer.
 * Failures are logged but never block webhook processing.
 */
async function sendPaymentConfirmationEmail(
  communityId: number,
  payerUserId: string,
  amountCents: number,
  lineItem: Pick<AssessmentLineItemRecord, 'assessmentId' | 'unitId' | 'dueDate'>,
  receipt: PaymentReceiptDetails = {},
): Promise<void> {
  const scoped = createScopedClient(communityId);

  // Look up payer email/name (users table has no community_id — scoped client
  // applies only deletedAt IS NULL, which is correct)
  const userRows = await scoped.selectFrom<{ email: string; fullName: string | null }>(
    users,
    { email: users.email, fullName: users.fullName },
    eq(users.id, payerUserId),
  );
  const payer = userRows[0];
  if (!payer?.email) return;

  // Look up community name
  const communityRows = await scoped.selectFrom<{ name: string }>(
    communities,
    { name: communities.name },
  );
  const communityName = communityRows[0]?.name ?? 'Your Community';

  // Look up assessment title (if linked)
  let assessmentTitle = 'Assessment';
  if (lineItem.assessmentId) {
    const assessmentRows = await scoped.selectFrom<{ title: string }>(
      assessments,
      { title: assessments.title },
      eq(assessments.id, lineItem.assessmentId),
    );
    assessmentTitle = assessmentRows[0]?.title ?? 'Assessment';
  }

  // Compute remaining balance
  const balanceCents = await getUnitLedgerBalance(scoped, lineItem.unitId);

  const portalUrl = `${getBaseUrl()}/payments?communityId=${communityId}`;
  const paymentDate = format(new Date(), 'MMM d, yyyy');
  const dueDate = lineItem.dueDate
    ? format(new Date(`${lineItem.dueDate}T00:00:00.000Z`), 'MMM d, yyyy')
    : 'N/A';

  await sendEmail({
    to: payer.email,
    subject: `Payment of $${centsToDollars(amountCents)} received — ${communityName}`,
    category: 'transactional',
    react: createElement(AssessmentPaymentReceivedEmail, {
      branding: { communityName },
      recipientName: payer.fullName ?? payer.email,
      amountPaid: `$${centsToDollars(amountCents)}`,
      assessmentTitle,
      dueDate,
      paymentDate,
      remainingBalance:
        balanceCents < 0
          ? `$${centsToDollars(-balanceCents)} credit`
          : `$${centsToDollars(balanceCents)}`,
      portalUrl,
      paymentMethod: receipt.paymentMethod,
      confirmationNumber: receipt.confirmationNumber,
    }),
  });
}

export interface PaymentReceiptDetails {
  paymentMethod?: string;
  confirmationNumber?: string;
}

const CARD_BRAND_LABELS: Record<string, string> = {
  amex: 'American Express',
  diners: 'Diners Club',
  discover: 'Discover',
  eftpos_au: 'eftpos',
  jcb: 'JCB',
  mastercard: 'Mastercard',
  unionpay: 'UnionPay',
  visa: 'Visa',
};

/**
 * What the payment receipt email can truthfully say about how and under what
 * reference a payment was made — built only from the Stripe objects the
 * webhook already holds.
 *
 * - Method: card brand + last four from the charge, else the bank account's
 *   last four, else just the method type recorded in the intent's metadata.
 * - Reference: Stripe's receipt number when one has been issued, else the
 *   PaymentIntent id — the same id the ledger entry records as `sourceId`, so
 *   a manager can find the payment from what the owner quotes.
 */
export function describePaymentForReceipt(
  charge: Pick<Stripe.Charge, 'payment_method_details' | 'receipt_number'> | null,
  paymentIntentId: string,
  metadataMethod: 'card' | 'us_bank_account' | null,
): PaymentReceiptDetails {
  const details = charge?.payment_method_details ?? null;
  let paymentMethod: string | undefined;
  if (details?.card?.last4) {
    const brand = details.card.brand ? CARD_BRAND_LABELS[details.card.brand] ?? 'Card' : 'Card';
    paymentMethod = `${brand} ending in ${details.card.last4}`;
  } else if (details?.us_bank_account?.last4) {
    paymentMethod = `Bank account ending in ${details.us_bank_account.last4}`;
  } else if (metadataMethod === 'card') {
    paymentMethod = 'Card';
  } else if (metadataMethod === 'us_bank_account') {
    paymentMethod = 'Bank account';
  }

  const receiptNumber = charge?.receipt_number?.trim();
  return { paymentMethod, confirmationNumber: receiptNumber || paymentIntentId };
}

/**
 * Request options for re-reading a webhook's own objects from Stripe.
 *
 * ⚠️ Load-bearing under direct charges (F-15). A Connect event carries
 * `event.account`, and the objects it describes live on THAT account — a bare
 * `retrieve` against the platform account raises `No such payment_intent`. The
 * failure mode is the bad kind: Stripe reports the payment as succeeded, the
 * resident sees a receipt, and the ledger never records it, because the webhook
 * threw on a lookup rather than on the payment.
 *
 * Returns `undefined` for a platform-account event so the same call sites keep
 * working for anything not routed through a connected account.
 */
function connectRequestOptions(event: Stripe.Event): { stripeAccount: string } | undefined {
  return event.account ? { stripeAccount: event.account } : undefined;
}

/** Whether this PaymentIntent's payment is already on the ledger. */
async function hasPaymentEntry(tx: ScopedClient, paymentIntentId: string): Promise<boolean> {
  const rows = await tx.selectFrom<{ id: number }>(
    ledgerEntries,
    { id: ledgerEntries.id },
    and(
      eq(ledgerEntries.entryType, 'payment'),
      eq(ledgerEntries.sourceType, 'payment'),
      eq(ledgerEntries.sourceId, paymentIntentId),
    ),
  );
  return rows.length > 0;
}

async function handlePaymentIntentSucceeded(
  event: Stripe.Event,
  {
    returned = false,
    beforeRefund = false,
  }: {
    /** Recorded only now, because a refund of it came back. */
    returned?: boolean;
    /**
     * Recorded only now, because a refund of it arrived first (its own success
     * event failed, or is late). Recorded even when refunded in full, so the
     * refund has the payment to stand against, and the charge-refunded handler
     * then reopens the charge.
     */
    beforeRefund?: boolean;
  } = {},
): Promise<void> {
  const stripe = getStripeClient();
  const requestOptions = connectRequestOptions(event);
  const stripePaymentIntent = event.data.object as Stripe.PaymentIntent;
  const freshIntent = await stripe.paymentIntents.retrieve(
    stripePaymentIntent.id,
    undefined,
    requestOptions,
  );
  const metadata = freshIntent.metadata ?? {};
  const communityId = parseMetadataInt(metadata, 'communityId');
  const payableType = parsePayableType(metadata);
  const payableId = payableType ? parsePayableId(metadata, payableType) : null;
  const unitId = parseMetadataInt(metadata, 'unitId');
  const payerUserId = parseMetadataString(metadata, 'userId');

  if (!communityId || !payableType || !payableId || !unitId || !payerUserId) {
    logFinanceWebhookEvent('warn', 'Skipping payment_intent.succeeded due to missing metadata', {
      eventId: event.id,
      eventType: event.type,
      communityId: communityId ?? null,
      payableType,
      payableId,
      errorCode: FINANCE_WEBHOOK_ERROR_CODES.MISSING_REQUIRED_METADATA,
      category: 'validation',
      metricName: 'finance_webhook_event',
      outcome: 'skipped',
      payloadSnippet: {
        paymentIntentId: stripePaymentIntent.id,
        hasCommunityId: Boolean(communityId),
        hasPayableType: Boolean(payableType),
        hasPayableId: Boolean(payableId),
        hasUnitId: Boolean(unitId),
        hasUserId: Boolean(payerUserId),
      },
    });
    return;
  }

  if (!(await eventAccountOwnsCommunity(event, communityId))) {
    return;
  }

  // Out-of-order defense: if the latest charge is already fully refunded, a delayed
  // payment_intent.succeeded event must not flip the line item back to paid.
  const latestChargeId = typeof freshIntent.latest_charge === 'string'
    ? freshIntent.latest_charge
    : freshIntent.latest_charge?.id ?? null;

  let stripeFeeActualCents: number | undefined;
  let latestCharge: Stripe.Charge | null = null;
  if (latestChargeId) {
    latestCharge = await stripe.charges.retrieve(
      latestChargeId,
      { expand: ['balance_transaction'] },
      requestOptions,
    );
    if (latestCharge.amount_refunded >= latestCharge.amount && !beforeRefund) {
      // The refund may be our own automatic one, made by an earlier delivery of
      // this event that then failed to tell the managers.
      await settleSurplusPayment(communityId, freshIntent.id);
      return;
    }
    // Record actual Stripe processing fee for admin reporting
    const balanceTxn = latestCharge.balance_transaction;
    if (typeof balanceTxn === 'object' && balanceTxn !== null && 'fee' in balanceTxn) {
      stripeFeeActualCents = (balanceTxn as Stripe.BalanceTransaction).fee;
    }
  }

  const payable = await getPayableById(communityId, payableType, payableId);
  if (!payable) {
    logFinanceWebhookEvent('warn', 'Skipping payment_intent.succeeded; payable not found', {
      eventId: event.id,
      eventType: event.type,
      communityId,
      payableType,
      payableId,
      errorCode: FINANCE_WEBHOOK_ERROR_CODES.PAYABLE_NOT_FOUND,
      category: 'reconciliation',
      metricName: 'finance_webhook_event',
      outcome: 'skipped',
      payloadSnippet: { paymentIntentId: freshIntent.id, unitId },
    });
    return;
  }

  const convenienceFeeCents = parseMetadataInt(metadata, 'convenienceFeeCents') ?? 0;
  const paymentMethod = parseMetadataString(metadata, 'paymentMethod') as 'card' | 'us_bank_account' | null;
  const paymentAmount = freshIntent.amount_received > 0 ? freshIntent.amount_received : freshIntent.amount;

  // Set inside the transaction, read after it commits.
  const outcome: {
    alreadyRecorded: boolean;
    supersededIntentId: string | null;
    surplus: SurplusReason | null;
  } = {
    alreadyRecorded: false,
    surplus: null,
    supersededIntentId: null,
  };
  const processed = await runFinanceEventWrites(communityId, event, async (tx) => {
    // Locked first: two success events for one charge must not both see it owed.
    const locked = await lockPayable(tx, payable);
    const status = locked?.status ?? null;
    if (await hasPaymentEntry(tx, freshIntent.id)) {
      outcome.alreadyRecorded = true;
      logFinanceWebhookEvent('info', 'Payment already recorded under another event; skipping', {
        eventId: event.id,
        eventType: event.type,
        communityId,
        payableType,
        payableId,
        errorCode: FINANCE_WEBHOOK_ERROR_CODES.DUPLICATE_EVENT,
        category: 'idempotency',
        metricName: 'finance_webhook_event',
        outcome: 'duplicate',
        payloadSnippet: { paymentIntentId: freshIntent.id },
      });
      return;
    }

    // The charge is already settled, so this money pays for nothing. It was
    // really taken, so it is posted like any payment, marked for refund, and
    // the charge (and any fine behind it) is left exactly as it was.
    const surplus: SurplusReason | null =
      status === 'paid' ? 'duplicate' : status === 'waived' ? 'charge_cancelled' : null;

    outcome.surplus = surplus;
    if (surplus) {
      logFinanceWebhookEvent('error', 'Payment received for a charge that was already settled', {
        eventId: event.id,
        eventType: event.type,
        communityId,
        payableType,
        payableId,
        category: 'reconciliation',
        metricName: 'finance_surplus_payment',
        outcome: 'success',
        reason: surplus,
        payloadSnippet: { paymentIntentId: freshIntent.id, amountCents: paymentAmount },
      });
    } else if (locked && locked.paymentIntentId !== freshIntent.id) {
      outcome.supersededIntentId = locked.paymentIntentId;
    }

    if (!surplus && payable.payableType === 'assessment_line_item') {
      await tx.update(
        assessmentLineItems,
        {
          status: 'paid',
          paidAt: new Date(),
          paymentIntentId: freshIntent.id,
        },
        eq(assessmentLineItems.id, payable.payableId),
      );
    } else if (!surplus) {
      await tx.update(
        rentObligations,
        { status: 'paid', paymentIntentId: freshIntent.id },
        eq(rentObligations.id, payable.payableId),
      );
    }

    await postLedgerEntry(tx, {
      entryType: 'payment',
      amountCents: -Math.abs(paymentAmount),
      description:
        surplus === 'duplicate'
          ? `Second payment received for payable #${payable.payableId}; refund due`
          : surplus === 'charge_cancelled'
            ? `Payment received for canceled payable #${payable.payableId}; refund due`
            : `Payment received for payable #${payable.payableId}`,
      sourceType: 'payment',
      sourceId: freshIntent.id,
      unitId,
      userId: payerUserId,
      metadata: {
        payableType,
        payableId,
        payableSourceType: payable.payableSourceType,
        payableSourceId: payable.payableSourceId,
        lineItemId: payable.payableId,
        assessmentLineItemId: payable.payableId,
        assessmentId: payable.assessmentId ?? undefined,
        stripePaymentIntentId: freshIntent.id,
        stripeFeeActualCents,
        paymentMethod: paymentMethod ?? undefined,
        ...(surplus ? { refundDue: true, surplusReason: surplus } : {}),
      },
      createdByUserId: payerUserId,
    });
    if (surplus) {
      await recordSurplusPayment(tx, communityId, {
        payableType,
        payableId,
        unitId,
        paymentIntentId: freshIntent.id,
        stripeAccountId: event.account ?? null,
        payerUserId,
        amountCents: paymentAmount,
        stripeFeeCents: stripeFeeActualCents ?? null,
        reason: surplus,
      }, returned);
    }

    if (payable.payableType === 'rent_obligation' && payable.leaseId) {
      await tx.insert(rentPayments, {
        leaseId: payable.leaseId,
        obligationId: payable.payableId,
        unitId,
        residentId: payerUserId,
        amountCents: paymentAmount,
        paymentMethod: paymentMethod ?? null,
        externalReference: freshIntent.id,
        notes: surplus
          ? 'Recorded via Stripe webhook; the charge was already settled, refund due'
          : 'Recorded via Stripe webhook',
      });
    }

    // Post a separate convenience fee ledger entry when the owner paid a fee
    if (convenienceFeeCents > 0) {
      await postLedgerEntry(tx, {
        entryType: 'fee',
        amountCents: convenienceFeeCents,
        description: 'Convenience fee for online payment',
        sourceType: 'payment',
        sourceId: freshIntent.id,
        unitId,
        userId: payerUserId,
        metadata: {
          payableType,
          payableId,
          payableSourceType: payable.payableSourceType,
          payableSourceId: payable.payableSourceId,
          lineItemId: payable.payableId,
          assessmentLineItemId: payable.payableId,
          stripePaymentIntentId: freshIntent.id,
          convenienceFeeCents,
          paymentMethod: paymentMethod ?? undefined,
        },
        createdByUserId: payerUserId,
      });
    }

    // Rent obligation ids live in another table and can equal a fine's line item id.
    if (!surplus && payable.payableType === 'assessment_line_item') {
      await markViolationFinePaidForLineItem(tx, payable.payableId, payerUserId);
    }
  });
  if (processed && outcome.surplus) {
    captureMessage('finance_surplus_payment', {
      level: 'warning',
      extra: { communityId, payableType, payableId, reason: outcome.surplus },
    });
  }
  // No receipt for a payment that was refunded in full before it was recorded.
  const refundedInFull = latestCharge !== null && latestCharge.amount_refunded >= latestCharge.amount;
  if (processed && !outcome.alreadyRecorded && !refundedInFull) {
    // Fire-and-forget payment confirmation email — never block webhook processing
    sendPaymentConfirmationEmail(
      communityId,
      payerUserId,
      paymentAmount,
      {
        assessmentId: payable.assessmentId,
        unitId: payable.unitId,
        dueDate: payable.dueDate,
      },
      describePaymentForReceipt(latestCharge, freshIntent.id, paymentMethod),
    ).catch(() => {
      // Swallowed intentionally — email failure must not block webhook
    });
  }

  // The charge was settled by an intent the row did not name (one opened before
  // it kept a single live intent), so the one it did name may still be open.
  if (outcome.supersededIntentId) {
    const superseded = outcome.supersededIntentId;
    await cancelOpenIntent(stripe, superseded, event.account ?? null).catch((err: unknown) => {
      console.warn('[finance] could not cancel a superseded PaymentIntent', {
        communityId,
        paymentIntentId: superseded,
        error: formatErrorForLog(err),
      });
    });
  }

  // On every delivery, processed or not, and last: if it fails the event fails,
  // Stripe redelivers, the fence skips the writes and only this is retried.
  await settleSurplusPayment(communityId, freshIntent.id);
}

async function handleChargeRefunded(event: Stripe.Event): Promise<void> {
  const stripe = getStripeClient();
  const requestOptions = connectRequestOptions(event);
  const charge = event.data.object as Stripe.Charge;
  const freshCharge = await stripe.charges.retrieve(
    charge.id,
    { expand: ['payment_intent'] },
    requestOptions,
  );
  const paymentIntent = typeof freshCharge.payment_intent === 'string'
    ? await stripe.paymentIntents.retrieve(freshCharge.payment_intent, undefined, requestOptions)
    : freshCharge.payment_intent;

  const metadata = paymentIntent?.metadata ?? {};
  const communityId = parseMetadataInt(metadata, 'communityId');
  const payableType = parsePayableType(metadata);
  const payableId = payableType ? parsePayableId(metadata, payableType) : null;
  const unitId = parseMetadataInt(metadata, 'unitId');
  const payerUserId = parseMetadataString(metadata, 'userId');
  if (!communityId || !payableType || !payableId || !unitId || !payerUserId) {
    logFinanceWebhookEvent('warn', 'Skipping charge.refunded due to missing metadata', {
      eventId: event.id,
      eventType: event.type,
      communityId: communityId ?? null,
      payableType,
      payableId,
      errorCode: FINANCE_WEBHOOK_ERROR_CODES.MISSING_REQUIRED_METADATA,
      category: 'validation',
      metricName: 'finance_webhook_event',
      outcome: 'skipped',
      payloadSnippet: {
        chargeId: charge.id,
        hasCommunityId: Boolean(communityId),
        hasPayableType: Boolean(payableType),
        hasPayableId: Boolean(payableId),
        hasUnitId: Boolean(unitId),
        hasUserId: Boolean(payerUserId),
      },
    });
    return;
  }

  if (!(await eventAccountOwnsCommunity(event, communityId))) {
    return;
  }

  const payable = await getPayableById(communityId, payableType, payableId);
  if (!payable) {
    logFinanceWebhookEvent('warn', 'Skipping charge.refunded; payable not found', {
      eventId: event.id,
      eventType: event.type,
      communityId,
      payableType,
      payableId,
      errorCode: FINANCE_WEBHOOK_ERROR_CODES.PAYABLE_NOT_FOUND,
      category: 'reconciliation',
      metricName: 'finance_webhook_event',
      outcome: 'skipped',
      payloadSnippet: { chargeId: charge.id, unitId },
    });
    return;
  }

  // Use the event snapshot for deterministic behavior — not the fresh retrieve,
  // which may include refunds from concurrent events.
  const isFullRefund = charge.amount_refunded >= charge.amount;

  // Compute the INCREMENTAL refund amount for this event, not the cumulative total.
  // Stripe's charge.amount_refunded is cumulative — using it directly overcredits on
  // the second+ partial refund. previous_attributes.amount_refunded gives us the
  // prior cumulative so we can compute the delta.
  const prevAttrs = (event.data as unknown as Record<string, unknown>).previous_attributes as
    | Record<string, unknown>
    | undefined;
  const hasPreviousRefunded = typeof prevAttrs?.amount_refunded === 'number';
  const previousRefunded = hasPreviousRefunded ? (prevAttrs!.amount_refunded as number) : 0;
  const incrementalRefundCents = charge.amount_refunded - previousRefunded;

  if (!hasPreviousRefunded && charge.amount_refunded > 0) {
    // previous_attributes should always be present on charge.refunded events.
    // If missing, we fall back to cumulative which is correct for first refund
    // but would overcredit on subsequent refunds. Log so we can investigate.
    logFinanceWebhookEvent('warn', 'Refund previous_attributes.amount_refunded missing', {
      eventId: event.id,
      eventType: event.type,
      communityId,
      payableType,
      payableId,
      errorCode: FINANCE_WEBHOOK_ERROR_CODES.REFUND_PREVIOUS_ATTRIBUTES_MISSING,
      category: 'reconciliation',
      metricName: 'finance_webhook_refund_delta',
      outcome: 'failure',
      payloadSnippet: {
        chargeId: charge.id,
        cumulativeAmountRefunded: charge.amount_refunded,
      },
    });
  }

  if (incrementalRefundCents <= 0) {
    // Defensive: if delta is zero or negative (shouldn't happen), log and skip
    // rather than post a nonsensical amount or modify line item state with bad data.
    logFinanceWebhookEvent('error', 'Skipping charge.refunded due to invalid incremental refund amount', {
      eventId: event.id,
      eventType: event.type,
      communityId,
      payableType,
      payableId,
      errorCode: FINANCE_WEBHOOK_ERROR_CODES.REFUND_INVALID_INCREMENTAL_AMOUNT,
      category: 'reconciliation',
      metricName: 'finance_webhook_refund_delta',
      outcome: 'failure',
      payloadSnippet: {
        chargeId: charge.id,
        incrementalRefundCents,
        cumulativeAmountRefunded: charge.amount_refunded,
        previousRefunded,
      },
    });
    return;
  }

  const convenienceFeeCents = parseMetadataInt(metadata, 'convenienceFeeCents') ?? 0;

  // A refund of a payment the ledger does not hold yet: Stripe does not order
  // events, and a success event that failed is delivered again later. Posted
  // alone, the refund would bill the unit for money it was given back. So the
  // payment is recorded first, as its own success event would have (under its
  // own fence key, so this event's fence still guards the refund). When the
  // success event comes, it finds the payment recorded and posts nothing.
  if (
    paymentIntent
    && paymentIntent.status === 'succeeded'
    && !(await hasPaymentEntry(createScopedClient(communityId), paymentIntent.id))
  ) {
    await handlePaymentIntentSucceeded(
      {
        ...event,
        id: `${event.id}:payment`,
        type: 'payment_intent.succeeded',
        data: { object: paymentIntent },
      } as Stripe.PaymentIntentSucceededEvent,
      { beforeRefund: true },
    );
  }

  await runFinanceEventWrites(communityId, event, async (tx) => {
    // Only reset payable status AFTER validating the refund amount — avoid modifying
    // state if the event data is corrupt.
    // A charge reopens only if nothing else pays for it: refunding either of two
    // payments leaves the other one standing.
    const status = (await lockPayable(tx, payable))?.status ?? null;
    const reopen =
      isFullRefund
      && status !== 'waived'
      && !(await hasOtherStandingPayment(tx, payable, paymentIntent?.id ?? null));
    if (reopen) {
      if (payable.payableType === 'assessment_line_item') {
        await tx.update(
          assessmentLineItems,
          {
            status: 'pending',
            paidAt: null,
          },
          eq(assessmentLineItems.id, payable.payableId),
        );
        // A fine billed by this line item is owed again with it.
        await reopenViolationFineForLineItem(tx, payable.payableId, payerUserId);
      } else {
        await tx.update(
          rentObligations,
          { status: 'pending' },
          eq(rentObligations.id, payable.payableId),
        );
      }
    }

    await postLedgerEntry(tx, {
      entryType: 'refund',
      amountCents: Math.abs(incrementalRefundCents),
      description: `Refund posted for payable #${payable.payableId}.`,
      sourceType: 'payment',
      sourceId: charge.id,
      unitId,
      userId: payerUserId,
      metadata: {
        payableType,
        payableId,
        payableSourceType: payable.payableSourceType,
        payableSourceId: payable.payableSourceId,
        lineItemId: payable.payableId,
        assessmentLineItemId: payable.payableId,
        assessmentId: payable.assessmentId ?? undefined,
        stripePaymentIntentId: paymentIntent?.id,
        stripeChargeId: charge.id,
      },
      createdByUserId: payerUserId,
    });

    if (payable.payableType === 'rent_obligation' && payable.leaseId) {
      await tx.insert(rentPayments, {
        leaseId: payable.leaseId,
        obligationId: payable.payableId,
        unitId,
        residentId: payerUserId,
        amountCents: -Math.abs(incrementalRefundCents),
        paymentMethod: paymentIntent?.payment_method_types?.[0] ?? null,
        externalReference: charge.id,
        notes: `Refund reversal recorded via Stripe webhook (${event.id})`,
      });
    }

    // Reverse the convenience fee ledger entry on full refund so the owner's
    // balance doesn't show a phantom fee charge.
    if (isFullRefund && convenienceFeeCents > 0) {
      await postLedgerEntry(tx, {
        entryType: 'adjustment',
        amountCents: -convenienceFeeCents,
        description: `Convenience fee reversal for refunded payment (payable #${payable.payableId})`,
        sourceType: 'payment',
        sourceId: charge.id,
        unitId,
        userId: payerUserId,
        metadata: {
          payableType,
          payableId,
          payableSourceType: payable.payableSourceType,
          payableSourceId: payable.payableSourceId,
          lineItemId: payable.payableId,
          assessmentLineItemId: payable.payableId,
          stripeChargeId: charge.id,
          convenienceFeeCents,
          reason: 'full_refund_fee_reversal',
        },
        createdByUserId: payerUserId,
      });
    }
  });

  // On every delivery, so a failure here is retried without posting twice.
  // Only for a charge on the payment's own unit, as in `handleRefundChanged`.
  if (paymentIntent && payable.unitId === unitId) {
    await syncRefundedPayment(communityId, {
      payableType,
      payableId,
      unitId,
      paymentIntentId: paymentIntent.id,
      stripeAccountId: event.account ?? null,
      payerUserId,
    });
    await announceListedPayment(communityId, paymentIntent.id);
  }
}

/**
 * How long a failed refund is retried while its own `charge.refunded` has not
 * been posted. Stripe does not order events. Past this age that event is taken
 * to have never come, so there is nothing on the ledger to put back.
 */
const REFUND_FAILED_RETRY_WINDOW_SECONDS = 24 * 60 * 60;

/** `refund.updated` / `refund.failed`: what became of a refund the bank had to accept. */
async function handleRefundChanged(event: Stripe.Event): Promise<void> {
  const refund = event.data.object as Stripe.Refund;
  const paymentIntentId =
    typeof refund.payment_intent === 'string' ? refund.payment_intent : refund.payment_intent?.id;
  if (!paymentIntentId) return;
  const paymentIntent = await getStripeClient().paymentIntents.retrieve(
    paymentIntentId,
    undefined,
    connectRequestOptions(event),
  );
  const metadata = paymentIntent.metadata ?? {};
  const communityId = parseMetadataInt(metadata, 'communityId');
  const payableType = parsePayableType(metadata);
  const payableId = payableType ? parsePayableId(metadata, payableType) : null;
  const unitId = parseMetadataInt(metadata, 'unitId');
  // Not one of ours, like any other charge on an association's own account.
  if (!communityId || !payableType || !payableId || !unitId) return;
  if (!(await eventAccountOwnsCommunity(event, communityId))) return;
  // Whoever owns the connected account can edit this metadata, and what follows
  // can settle the charge it names: it must be a charge on the payment's own unit.
  const payable = await getPayableById(communityId, payableType, payableId);
  if (payable?.unitId !== unitId) return;

  const { failed, behind, unrecorded } = await handleRefundOutcome(
    communityId,
    {
      payableType,
      payableId,
      unitId,
      paymentIntentId,
      stripeAccountId: event.account ?? null,
      payerUserId: parseMetadataString(metadata, 'userId'),
    },
    refund.id,
  );
  // Its success event was answered while nothing of it was held, and will not
  // come again. Now something is, so it is recorded as that event would have.
  if (unrecorded) {
    await handlePaymentIntentSucceeded(
      {
        ...event,
        type: 'payment_intent.succeeded',
        data: { object: paymentIntent },
      } as Stripe.PaymentIntentSucceededEvent,
      { returned: true },
    );
  }
  if (failed) await announceListedPayment(communityId, paymentIntentId);
  if (behind && Date.now() / 1000 - event.created < REFUND_FAILED_RETRY_WINDOW_SECONDS) {
    throw new Error(`Refund ${refund.id} failed before it was posted to the ledger; retrying the event`);
  }
}

interface DisputeContext {
  dispute: Stripe.Dispute;
  chargeId: string;
  communityId: number;
  unitId: number;
  payerUserId: string;
  payableType: PayableType | null;
  payableId: number | null;
  paymentIntentId: string | undefined;
}

/**
 * Re-reads a dispute and the PaymentIntent behind it, and returns the payment's
 * metadata. Shared by `charge.dispute.created` and `charge.dispute.closed`.
 * Returns null (after logging) when the event cannot be tied to a community.
 */
async function resolveDisputeContext(event: Stripe.Event): Promise<DisputeContext | null> {
  const stripe = getStripeClient();
  const requestOptions = connectRequestOptions(event);
  const dispute = event.data.object as Stripe.Dispute;
  const freshDispute = await stripe.disputes.retrieve(dispute.id, undefined, requestOptions);
  const chargeId = typeof freshDispute.charge === 'string' ? freshDispute.charge : null;
  if (!chargeId) {
    logFinanceWebhookEvent('warn', `Skipping ${event.type} because dispute charge is missing`, {
      eventId: event.id,
      eventType: event.type,
      errorCode: FINANCE_WEBHOOK_ERROR_CODES.DISPUTE_CHARGE_ID_MISSING,
      category: 'validation',
      metricName: 'finance_webhook_event',
      outcome: 'skipped',
      payloadSnippet: { disputeId: dispute.id },
    });
    return null;
  }

  const freshCharge = await stripe.charges.retrieve(
    chargeId,
    { expand: ['payment_intent'] },
    requestOptions,
  );
  const paymentIntent = typeof freshCharge.payment_intent === 'string'
    ? await stripe.paymentIntents.retrieve(freshCharge.payment_intent, undefined, requestOptions)
    : freshCharge.payment_intent;

  const metadata = paymentIntent?.metadata ?? {};
  const communityId = parseMetadataInt(metadata, 'communityId');
  const payableType = parsePayableType(metadata);
  const payableId = payableType ? parsePayableId(metadata, payableType) : null;
  const unitId = parseMetadataInt(metadata, 'unitId');
  const payerUserId = parseMetadataString(metadata, 'userId');
  if (!communityId || !unitId || !payerUserId) {
    logFinanceWebhookEvent('warn', `Skipping ${event.type} due to missing metadata`, {
      eventId: event.id,
      eventType: event.type,
      communityId: communityId ?? null,
      payableType,
      payableId,
      errorCode: FINANCE_WEBHOOK_ERROR_CODES.MISSING_REQUIRED_METADATA,
      category: 'validation',
      metricName: 'finance_webhook_event',
      outcome: 'skipped',
      payloadSnippet: {
        disputeId: dispute.id,
        chargeId,
        hasCommunityId: Boolean(communityId),
        hasUnitId: Boolean(unitId),
        hasUserId: Boolean(payerUserId),
      },
    });
    return null;
  }

  return {
    dispute: freshDispute,
    chargeId,
    communityId,
    unitId,
    payerUserId,
    payableType,
    payableId,
    paymentIntentId: paymentIntent?.id,
  };
}

/** Why a bank sent a payment back, in the resident's words. Stripe's own message is for developers. */
const BANK_FAILURE_REASONS: Readonly<Record<string, string>> = {
  insufficient_funds: 'the account did not have enough money',
  account_closed: 'the account is closed',
  no_account: 'the bank could not find the account',
  debit_not_authorized: 'the account holder told the bank it was not authorized',
  bank_account_restricted: 'the account does not allow this kind of payment',
};

/**
 * A bank (ACH) payment the bank sent back, days after the resident paid.
 *
 * Nothing was posted to the ledger (that waits for `payment_intent.succeeded`),
 * so the charge is simply open again and the intent can be paid once more.
 * What was missing is anyone being told: the resident thinks they paid, and the
 * managers see a charge go from "processing" back to unpaid.
 *
 * Card failures are left alone: a card is declined while the resident is still
 * in the payment form, which shows the reason there and then.
 *
 * The in-app notices are keyed by intent and failed charge, so a redelivery
 * adds none; if one cannot be saved the event is retried. The email is sent
 * once per event, after the fence.
 */
async function handleBankPaymentFailed(event: Stripe.Event): Promise<void> {
  const intent = event.data.object as Stripe.PaymentIntent;
  const failure = intent.last_payment_error;
  if (failure?.payment_method?.type !== 'us_bank_account') return;
  // Only a debit the bank sent back has a charge (Stripe leaves
  // `last_payment_error.charge` empty for one; checked against a test-mode
  // event, 2026-12-02). A failure while the resident is still in the form, or a
  // bank account that never passed verification, has none and needs no notice.
  const failedCharge =
    typeof intent.latest_charge === 'string' ? intent.latest_charge : intent.latest_charge?.id;
  if (!failedCharge) return;

  const metadata = intent.metadata ?? {};
  const communityId = parseMetadataInt(metadata, 'communityId');
  const payableType = parsePayableType(metadata);
  const payableId = payableType ? parsePayableId(metadata, payableType) : null;
  const payerUserId = parseMetadataString(metadata, 'userId');
  if (!communityId || !payableType || !payableId || !payerUserId) {
    logFinanceWebhookEvent('warn', 'Skipping payment_intent.payment_failed due to missing metadata', {
      eventId: event.id,
      eventType: event.type,
      communityId: communityId ?? null,
      payableType,
      payableId,
      errorCode: FINANCE_WEBHOOK_ERROR_CODES.MISSING_REQUIRED_METADATA,
      category: 'validation',
      metricName: 'finance_webhook_event',
      outcome: 'skipped',
      payloadSnippet: { paymentIntentId: intent.id },
    });
    return;
  }
  if (!(await eventAccountOwnsCommunity(event, communityId))) return;

  const payable = await getPayableById(communityId, payableType, payableId);
  if (!payable) {
    logFinanceWebhookEvent('warn', 'Skipping payment_intent.payment_failed; payable not found', {
      eventId: event.id,
      eventType: event.type,
      communityId,
      payableType,
      payableId,
      errorCode: FINANCE_WEBHOOK_ERROR_CODES.PAYABLE_NOT_FOUND,
      category: 'reconciliation',
      metricName: 'finance_webhook_event',
      outcome: 'skipped',
      payloadSnippet: { paymentIntentId: intent.id },
    });
    return;
  }
  // Paid another way since (Stripe does not order events, and this one may be a
  // retry): "the charge is still open" would be untrue.
  if (payable.status === 'paid' || payable.status === 'waived') return;
  // Only a member of this community is told about it.
  const scoped = createScopedClient(communityId);
  const membership = await scoped.selectFrom<{ id: number }>(
    userRoles,
    { id: userRoles.id },
    eq(userRoles.userId, payerUserId),
  );
  if (membership.length === 0) return;

  const [labelled] = await withUnitLabels(scoped, [{ unitId: payable.unitId }]);
  const unitLabel = labelled?.unitLabel ?? `Unit #${payable.unitId}`;
  const amount = `$${centsToDollars(intent.amount)}`;
  const due = formatDateOnly(payable.dueDate);
  const reason = failure.code ? BANK_FAILURE_REASONS[failure.code] : undefined;
  const because = reason ? ` because ${reason}` : '';
  const paymentsPage = `/communities/${communityId}/payments`;
  // One notice per failed debit: the same intent can be paid, and fail, again.
  const attemptKey = `${intent.id}:${failedCharge}`;

  const resident = await createNotificationsForEvent(
    communityId,
    {
      category: 'system',
      title: 'Your bank payment did not go through',
      body: `Your ${amount} bank payment for the charge due ${due} was returned by your bank${because}. The charge is still open. You can pay it again by card or bank.`,
      actionUrl: paymentsPage,
      sourceType: 'bank_payment_failed',
      sourceId: attemptKey,
      priority: 'high',
    },
    { type: 'specific_user', userId: payerUserId },
  );
  const managers = await createNotificationsForEvent(
    communityId,
    {
      category: 'system',
      title: 'A bank payment did not go through',
      body: `The ${amount} bank payment from ${unitLabel} for the charge due ${due} was returned by the bank${because}. The charge is open again, and the resident has been told.`,
      actionUrl: paymentsPage,
      sourceType: 'bank_payment_failed',
      sourceId: attemptKey,
      priority: 'high',
    },
    'community_admins',
  );
  if (resident.failed || managers.failed) {
    throw new Error('A failed bank payment notice could not be saved; retrying the event');
  }

  // A redelivery stops here, so the resident is emailed once.
  if (!(await runFinanceEventWrites(communityId, event, async () => {}))) return;
  try {
    await queueNotification(
      communityId,
      {
        type: 'resident_notice',
        topic: 'payment',
        title: 'Your bank payment did not go through',
        description: `Your ${amount} bank payment for the charge due ${due} was returned by your bank${because}. The charge is still open. You can pay it again by card or bank.`,
        severity: 'warning',
        recordId: String(payable.payableId),
      },
      { type: 'specific_user', userId: payerUserId },
    );
  } catch (err) {
    console.warn('[finance] failed bank payment email not sent', {
      communityId,
      paymentIntentId: intent.id,
      error: formatErrorForLog(err),
    });
  }
}

async function handleChargeDisputeCreated(event: Stripe.Event): Promise<void> {
  const ctx = await resolveDisputeContext(event);
  if (!ctx) return;
  if (!(await eventAccountOwnsCommunity(event, ctx.communityId))) return;

  const { dispute, chargeId, payableType, payableId } = ctx;
  await runFinanceEventWrites(ctx.communityId, event, async (tx) => {
    await postLedgerEntry(tx, {
      entryType: 'fee',
      amountCents: Math.abs(dispute.amount),
      description: `Dispute opened (${dispute.reason})`,
      sourceType: 'payment',
      sourceId: dispute.id,
      unitId: ctx.unitId,
      userId: ctx.payerUserId,
      metadata: {
        payableType: payableType ?? undefined,
        payableId: payableId ?? undefined,
        lineItemId: payableType === 'assessment_line_item' ? payableId ?? undefined : undefined,
        stripeChargeId: chargeId,
        stripePaymentIntentId: ctx.paymentIntentId,
        stripeDisputeId: dispute.id,
        notes: `Dispute reason: ${dispute.reason}`,
      },
      createdByUserId: ctx.payerUserId,
    });
  });
  // On every delivery; the notice's own key stops a second one.
  if (ctx.paymentIntentId) {
    await notifyDisputedRefund(ctx.communityId, ctx.paymentIntentId, dispute.id);
  }
}

/**
 * Dispute statuses that mean the association keeps the disputed money:
 * it won, or a payment inquiry closed without becoming a chargeback.
 * `lost` leaves the opening entry standing, which is correct: the payment was
 * taken back. Anything else (`prevented`, or an unexpected status) is logged
 * and left for a person to reconcile, because a prevented dispute can arrive
 * with its own refund and reversing here would credit the resident twice.
 */
const DISPUTE_STATUSES_THAT_RESTORE_PAYMENT: ReadonlySet<string> = new Set(['won', 'warning_closed']);

/**
 * How long a `charge.dispute.closed` with no opening entry is retried before it
 * is given up on. Stripe does not order events, so the close can arrive before
 * `charge.dispute.created` has committed (or while it waits on its own retry).
 * Throwing rolls the fence back and makes Stripe redeliver the close later.
 * Past this age the opening is taken to be one that was never recorded, and the
 * close is skipped rather than retried forever.
 */
const DISPUTE_OPENING_RETRY_WINDOW_SECONDS = 24 * 60 * 60;

export class DisputeOpeningNotYetRecorded extends Error {
  constructor(readonly disputeId: string) {
    super(`Dispute ${disputeId} closed before its opening entry was recorded; retrying`);
    this.name = 'DisputeOpeningNotYetRecorded';
  }
}

/**
 * `charge.dispute.created` posts the disputed amount back onto the resident's
 * balance. When the association wins, that charge must be reversed, or the
 * resident is shown a debt they already paid.
 */
async function handleChargeDisputeClosed(event: Stripe.Event): Promise<void> {
  const ctx = await resolveDisputeContext(event);
  if (!ctx) return;
  if (!(await eventAccountOwnsCommunity(event, ctx.communityId))) return;

  const { dispute, chargeId, payableType, payableId } = ctx;
  if (!DISPUTE_STATUSES_THAT_RESTORE_PAYMENT.has(dispute.status)) {
    logFinanceWebhookEvent('info', 'Dispute closed without restoring the payment; opening entry stands', {
      eventId: event.id,
      eventType: event.type,
      communityId: ctx.communityId,
      payableType,
      payableId,
      category: 'reconciliation',
      metricName: 'finance_webhook_event',
      outcome: 'skipped',
      reason: `dispute_status_${dispute.status}`,
      payloadSnippet: { disputeId: dispute.id, chargeId },
    });
    return;
  }

  await runFinanceEventWrites(ctx.communityId, event, async (tx) => {
    // Reverse exactly what `charge.dispute.created` posted, and only once.
    const entries = await tx.selectFrom<{
      id: number;
      entryType: LedgerEntryType;
      amountCents: number;
      metadata: Record<string, unknown>;
    }>(
      ledgerEntries,
      {
        metadata: ledgerEntries.metadata,
        id: ledgerEntries.id,
        entryType: ledgerEntries.entryType,
        amountCents: ledgerEntries.amountCents,
      },
      and(eq(ledgerEntries.sourceType, 'payment'), eq(ledgerEntries.sourceId, dispute.id)),
    );
    const opening = entries.find((entry) => entry.entryType === 'fee');
    const alreadyReversed = entries.some((entry) => entry.entryType === 'adjustment');
    const eventAgeSeconds = Date.now() / 1000 - event.created;
    if (!opening && !alreadyReversed && eventAgeSeconds < DISPUTE_OPENING_RETRY_WINDOW_SECONDS) {
      throw new DisputeOpeningNotYetRecorded(dispute.id);
    }
    if (!opening || alreadyReversed) {
      logFinanceWebhookEvent('warn', 'Dispute closed but there is no unreversed opening entry to reverse', {
        eventId: event.id,
        eventType: event.type,
        communityId: ctx.communityId,
        payableType,
        payableId,
        errorCode: FINANCE_WEBHOOK_ERROR_CODES.DISPUTE_OPENING_ENTRY_MISSING,
        category: 'reconciliation',
        metricName: 'finance_webhook_event',
        outcome: 'skipped',
        payloadSnippet: {
          disputeId: dispute.id,
          hasOpeningEntry: Boolean(opening),
          alreadyReversed,
        },
      });
      return;
    }

    await postLedgerEntry(tx, {
      entryType: 'adjustment',
      amountCents: -Math.abs(opening.amountCents),
      description: dispute.status === 'won'
        ? 'Dispute won; disputed payment restored'
        : 'Payment inquiry closed; disputed payment restored',
      sourceType: 'payment',
      sourceId: dispute.id,
      unitId: ctx.unitId,
      userId: ctx.payerUserId,
      metadata: {
        payableType: payableType ?? undefined,
        payableId: payableId ?? undefined,
        lineItemId: payableType === 'assessment_line_item' ? payableId ?? undefined : undefined,
        stripeChargeId: chargeId,
        // Only what the opening says too: one recorded before it named its
        // payment must not be answered by a reversal that does.
        ...(opening.metadata?.['stripeDisputeId']
          ? { stripePaymentIntentId: ctx.paymentIntentId, stripeDisputeId: dispute.id }
          : {}),
        originalEntryId: opening.id,
        notes: `Dispute closed: ${dispute.status}`,
      },
      createdByUserId: ctx.payerUserId,
    });
  });
}

export async function processFinanceStripeEvent(event: Stripe.Event): Promise<void> {
  if (!STRIPE_FINANCE_EVENT_TYPES.has(event.type)) {
    return;
  }

  try {
    switch (event.type) {
      case 'payment_intent.succeeded':
        await handlePaymentIntentSucceeded(event);
        break;
      case 'payment_intent.payment_failed':
        await handleBankPaymentFailed(event);
        break;
      case 'charge.refunded':
        await handleChargeRefunded(event);
        break;
      case 'refund.updated':
      case 'refund.failed':
        await handleRefundChanged(event);
        break;
      case 'charge.dispute.created':
        await handleChargeDisputeCreated(event);
        break;
      case 'charge.dispute.closed':
        await handleChargeDisputeClosed(event);
        break;
      default:
        break;
    }
  } catch (err) {
    logFinanceWebhookEvent('error', 'Unhandled finance webhook processing error', {
      eventId: event.id,
      eventType: event.type,
      errorCode: FINANCE_WEBHOOK_ERROR_CODES.UNHANDLED_EVENT_PROCESSING_ERROR,
      category: 'processing',
      metricName: 'finance_webhook_event',
      outcome: 'failure',
      errorMessage: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}

export async function listLedgerForCommunity(
  communityId: number,
  params: {
    unitId?: number;
    startDate?: string;
    endDate?: string;
    entryType?: LedgerEntryType;
    limit?: number;
  },
) {
  const scoped = createScopedClient(communityId);
  const entries = await listLedgerEntries(scoped, params);
  // The ledger table shows "Unit 1B", not the unit's row id. Community-level
  // entries (no unit) pass through unlabelled.
  const labelled = await withUnitLabels(
    scoped,
    entries.flatMap((entry) => (entry.unitId === null ? [] : [{ unitId: entry.unitId }])),
  );
  const labelByUnitId = new Map(labelled.map((row) => [row.unitId, row.unitLabel]));
  return entries.map((entry) =>
    entry.unitId === null ? entry : { ...entry, unitLabel: labelByUnitId.get(entry.unitId) },
  );
}

export async function getLedgerBalanceForUnit(
  communityId: number,
  unitId: number,
): Promise<number> {
  const scoped = createScopedClient(communityId);
  return getUnitLedgerBalance(scoped, unitId);
}

export async function listActorUnitIdsForFinance(
  communityId: number,
  actorUserId: string,
): Promise<number[]> {
  const scoped = createScopedClient(communityId);
  const unitIds = await listActorUnitIds(scoped, actorUserId);
  return [...unitIds].sort((a, b) => a - b);
}

export function resolveStatementDateRange(
  startDateRaw: string | null,
  endDateRaw: string | null,
): { startDate?: string; endDate?: string } {
  const now = new Date();
  const defaultStart = format(addDays(now, -90), 'yyyy-MM-dd');
  const defaultEnd = format(now, 'yyyy-MM-dd');

  const startDate = startDateRaw ? parseDateOnly(startDateRaw, 'startDate') : defaultStart;
  const endDate = endDateRaw ? parseDateOnly(endDateRaw, 'endDate') : defaultEnd;

  if (startDate > endDate) {
    throw new BadRequestError('startDate must be less than or equal to endDate');
  }

  return { startDate, endDate };
}
