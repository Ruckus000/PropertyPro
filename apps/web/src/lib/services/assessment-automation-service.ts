/**
 * Assessment automation service — Phase 1A
 *
 * Three automated operations called by daily/monthly cron endpoints:
 *
 * 1. processOverdueTransitions() — Daily at 06:00 UTC
 *    Moves pending line items past their due date to 'overdue' status.
 *
 * 2. processLateFees() — Daily at 07:00 UTC (after overdue transitions)
 *    Applies late fees to overdue items based on assessment rules.
 *
 * 3. processRecurringAssessments() — Monthly on the 1st at 12:00 UTC
 *    Auto-generates line items for active recurring assessments.
 *
 * All three use createUnscopedClient() because they scan across communities.
 * Each uses createScopedClient() for tenant-scoped mutations.
 */
import {
  assessmentLineItems,
  assessments,
  communities,
  createScopedClient,
  postLedgerEntry,
  units,
  users,
  userRoles,
} from '@propertypro/db';
import { and, eq, inArray, isNull, lt, lte, ne } from '@propertypro/db/filters';
// AUTHZ: Phase 1A: Assessment automation cron — cross-community overdue/late-fee processing
import { createUnscopedClient } from '@propertypro/db/unsafe';
import { assessmentMonthOutOfRange, recurringDueDate } from '@/lib/finance/date-only';
import {
  generateAssessmentLineItemsForCommunity,
  isPaymentSettledOrInFlight,
} from '@/lib/services/finance-service';
import type { AssessmentFrequency } from '@/lib/services/finance-service';
import { formatErrorForLog } from '@propertypro/shared/observability';
import { getBaseUrl } from '@/lib/utils/url';
import { resolveTimezone } from '@/lib/utils/timezone';
import { calendarDaysBetween, dateOnlyInTimeZone } from '@/lib/utils/zoned-datetime';

// ─────────────────────────────────────────────────────────────────────────────
// 1. Overdue status transitions
// ─────────────────────────────────────────────────────────────────────────────

export interface OverdueTransitionSummary {
  communitiesScanned: number;
  itemsTransitioned: number;
  errors: number;
}

/**
 * Restricts a cron run to these communities. The crons are global by design;
 * this exists so an integration test can drive the real cron path for its own
 * community without mutating other test files' rows on the shared test DB.
 */
export interface CronScope {
  onlyCommunityIds?: readonly number[];
}

function inCronScope(communityId: number, scope: CronScope): boolean {
  return scope.onlyCommunityIds === undefined || scope.onlyCommunityIds.includes(communityId);
}

/**
 * Finds all pending line items with due_date < today and transitions them
 * to 'overdue' status. Scans across all non-deleted communities.
 */
export async function processOverdueTransitions(
  now: Date = new Date(),
  scope: CronScope = {},
): Promise<OverdueTransitionSummary> {
  const db = createUnscopedClient();

  const activeCommunities = (
    await db
      .select({ id: communities.id, timezone: communities.timezone })
      .from(communities)
      .where(isNull(communities.deletedAt))
  ).filter((community) => inCronScope(community.id, scope));

  const summary: OverdueTransitionSummary = {
    communitiesScanned: activeCommunities.length,
    itemsTransitioned: 0,
    errors: 0,
  };

  for (const community of activeCommunities) {
    try {
      // Past due means before the community's today, not the server's: at 9pm
      // in Florida the UTC date is already tomorrow, which flipped an
      // installment to overdue on its own due date.
      const today = dateOnlyInTimeZone(now, resolveTimezone(community.timezone));
      const scoped = createScopedClient(community.id);
      const pendingOverdue = await scoped.selectFrom<{
        id: number;
        unitId: number;
        amountCents: number;
        dueDate: string;
      }>(
        assessmentLineItems,
        {
          id: assessmentLineItems.id,
          unitId: assessmentLineItems.unitId,
          amountCents: assessmentLineItems.amountCents,
          dueDate: assessmentLineItems.dueDate,
        },
        and(
          eq(assessmentLineItems.status, 'pending'),
          lt(assessmentLineItems.dueDate, today),
        ),
      );

      for (const item of pendingOverdue) {
        await scoped.update(
          assessmentLineItems,
          { status: 'overdue' },
          eq(assessmentLineItems.id, item.id),
        );
        summary.itemsTransitioned += 1;
      }
    } catch (err) {
      console.error(
        `[assessment-overdue] Failed for community ${community.id}:`,
        err instanceof Error ? err.message : String(err),
      );
      summary.errors += 1;
    }
  }

  return summary;
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Late fee calculation
// ─────────────────────────────────────────────────────────────────────────────

export interface LateFeeSummary {
  communitiesScanned: number;
  feesApplied: number;
  totalFeeCents: number;
  errors: number;
  /**
   * Communities skipped because online payments are disabled for them.
   * Reported rather than silently dropped — a cron that quietly stops doing
   * its job reads as "nothing was overdue".
   */
  communitiesSkippedPaymentsDisabled: number;
}

/**
 * For each overdue line item, checks the parent assessment's late fee
 * configuration and applies fees if:
 * - lateFeeAmountCents > 0
 * - days overdue > lateFeeDaysGrace
 * - late fee hasn't already been applied (lateFeeCents === 0)
 *
 * Late fee is applied once (flat fee per line item), not compounding.
 */
export async function processLateFees(
  now: Date = new Date(),
  scope: CronScope = {},
): Promise<LateFeeSummary> {
  const db = createUnscopedClient();

  const activeCommunities = (
    await db
      .select({ id: communities.id, communitySettings: communities.communitySettings, timezone: communities.timezone })
      .from(communities)
      .where(isNull(communities.deletedAt))
  ).filter((community) => inCronScope(community.id, scope));

  const summary: LateFeeSummary = {
    communitiesScanned: activeCommunities.length,
    feesApplied: 0,
    totalFeeCents: 0,
    errors: 0,
    communitiesSkippedPaymentsDisabled: 0,
  };

  for (const community of activeCommunities) {
    try {
      // Do not accrue late fees while online payments are disabled.
      //
      // Late fees are contractual rather than statutory, but charging a penalty
      // for non-payment while the platform gives the resident no way to pay is
      // indefensible if an owner disputes it — and these are real ledger entries
      // on real accounts, not a display concern. Gated on the same flag as the
      // charge path so the two can never diverge.
      // See docs/audits/2026-08-09-legal-risk-audit.md §2a.
      const settings = community.communitySettings;
      const paymentsEnabled =
        typeof settings === 'object'
        && settings !== null
        && (settings as Record<string, unknown>).assessmentPaymentsEnabled === true;
      if (!paymentsEnabled) {
        summary.communitiesSkippedPaymentsDisabled++;
        continue;
      }

      const scoped = createScopedClient(community.id);
      const communityToday = dateOnlyInTimeZone(now, resolveTimezone(community.timezone));

      // Get overdue items that don't have a late fee yet
      const overdueItems = await scoped.selectFrom<{
        id: number;
        assessmentId: number | null;
        unitId: number;
        dueDate: string;
        lateFeeCents: number;
        paymentIntentId: string | null;
      }>(
        assessmentLineItems,
        {
          id: assessmentLineItems.id,
          assessmentId: assessmentLineItems.assessmentId,
          unitId: assessmentLineItems.unitId,
          dueDate: assessmentLineItems.dueDate,
          lateFeeCents: assessmentLineItems.lateFeeCents,
          paymentIntentId: assessmentLineItems.paymentIntentId,
        },
        and(
          eq(assessmentLineItems.status, 'overdue'),
          eq(assessmentLineItems.lateFeeCents, 0),
        ),
      );

      if (overdueItems.length === 0) continue;

      // Load all assessments for this community to get fee config
      const assessmentRows = await scoped.selectFrom<{
        id: number;
        lateFeeAmountCents: number;
        lateFeeDaysGrace: number;
      }>(
        assessments,
        {
          id: assessments.id,
          lateFeeAmountCents: assessments.lateFeeAmountCents,
          lateFeeDaysGrace: assessments.lateFeeDaysGrace,
        },
      );
      const assessmentMap = new Map(assessmentRows.map((a) => [a.id, a]));

      for (const item of overdueItems) {
        if (!item.assessmentId) continue;
        const assessment = assessmentMap.get(item.assessmentId);
        if (!assessment || assessment.lateFeeAmountCents <= 0) continue;

        // Check grace period, in calendar days of the community's own date
        // (the UTC clock charged a fee up to a day early in the evening).
        const daysOverdue = calendarDaysBetween(item.dueDate, communityToday);
        if (daysOverdue <= assessment.lateFeeDaysGrace) continue;

        // No fee while the resident's payment is on its way: a bank debit takes
        // days to settle and the item stays overdue meanwhile. If Stripe cannot
        // tell us, skip this item only and let tomorrow's run decide.
        // ponytail: one Stripe read per overdue item that has a payment id.
        // Trigger: the late-fee-processor cron takes over 60 s.
        if (item.paymentIntentId) {
          try {
            if (await isPaymentSettledOrInFlight(community.id, item.paymentIntentId)) continue;
          } catch (err) {
            console.error(
              `[late-fee-processor] Could not check payment for line item ${item.id}:`,
              formatErrorForLog(err),
            );
            summary.errors += 1;
            continue;
          }
        }

        // Apply late fee — conditionally. The SELECT above is not a lock: two
        // overlapping runs (a cron retry, a manual re-trigger) can both read this
        // row at lateFeeCents 0. The `late_fee_cents = 0` predicate makes the
        // UPDATE the arbiter, and only the run whose UPDATE matched a row posts
        // the ledger entry, so the fee is charged once. `status = 'overdue'` is
        // re-checked for the same reason: an item paid after the SELECT gets no fee.
        //
        // Not one transaction: the scoped client exposes no transaction API and
        // postLedgerEntry writes through the scoped client. The residual window
        // (process dies between UPDATE and post) under-posts rather than
        // double-posts, and leaves a line item carrying a fee with no ledger row,
        // which is visible and repairable; a double charge is neither.
        const feeCents = assessment.lateFeeAmountCents;
        const updatedRows = await scoped.update(
          assessmentLineItems,
          { lateFeeCents: feeCents },
          and(
            eq(assessmentLineItems.id, item.id),
            eq(assessmentLineItems.status, 'overdue'),
            eq(assessmentLineItems.lateFeeCents, 0),
          ),
        );
        if (updatedRows.length === 0) continue;

        // Post ledger entry for the late fee
        await postLedgerEntry(scoped, {
          entryType: 'fee',
          amountCents: feeCents,
          description: `Late fee applied for overdue assessment (line item #${item.id})`,
          sourceType: 'assessment',
          sourceId: String(item.id),
          unitId: item.unitId,
          createdByUserId: null,
          metadata: {
            lineItemId: item.id,
            assessmentId: item.assessmentId,
            notes: `Late fee: ${daysOverdue} days overdue, grace period: ${assessment.lateFeeDaysGrace} days`,
          },
        });

        summary.feesApplied += 1;
        summary.totalFeeCents += feeCents;
      }
    } catch (err) {
      console.error(
        `[late-fee-processor] Failed for community ${community.id}:`,
        err instanceof Error ? err.message : String(err),
      );
      summary.errors += 1;
    }
  }

  return summary;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Recurring assessment line item generation
// ─────────────────────────────────────────────────────────────────────────────

export interface RecurringAssessmentSummary {
  communitiesScanned: number;
  assessmentsProcessed: number;
  totalInserted: number;
  totalSkipped: number;
  errors: number;
}

/**
 * For each active recurring assessment (monthly, quarterly, annual) across
 * all communities, generates line items for the current period.
 *
 * Quarterly: only generates in months 1, 4, 7, 10.
 * Annual: only generates in month 1 (or the assessment's start month).
 * One-time: skipped (handled manually).
 *
 * The period is the community's month at `now`, decided once here and handed
 * to the generator as an explicit due date, so the cadence gate, the start/end
 * bounds and the charge all use one month. The 12:00 UTC schedule makes that
 * month the UTC month in every US zone; a re-run at another hour still bills
 * the community's own month.
 *
 * Uses the existing generateAssessmentLineItemsForCommunity() which has
 * built-in skip logic for already-generated periods.
 */
export async function processRecurringAssessments(
  now: Date = new Date(),
): Promise<RecurringAssessmentSummary> {
  const db = createUnscopedClient();

  const activeCommunities = await db
    .select({ id: communities.id, timezone: communities.timezone })
    .from(communities)
    .where(isNull(communities.deletedAt));

  const summary: RecurringAssessmentSummary = {
    communitiesScanned: activeCommunities.length,
    assessmentsProcessed: 0,
    totalInserted: 0,
    totalSkipped: 0,
    errors: 0,
  };

  for (const community of activeCommunities) {
    try {
      const scoped = createScopedClient(community.id);
      const periodMonth = dateOnlyInTimeZone(now, resolveTimezone(community.timezone)).slice(0, 7);
      const currentMonth = Number(periodMonth.slice(5, 7));

      // Get active recurring assessments (exclude one_time)
      const activeAssessments = await scoped.selectFrom<{
        id: number;
        frequency: string;
        dueDay: number | null;
        startDate: string;
        endDate: string | null;
        isActive: boolean;
      }>(
        assessments,
        {
          id: assessments.id,
          frequency: assessments.frequency,
          dueDay: assessments.dueDay,
          startDate: assessments.startDate,
          endDate: assessments.endDate,
          isActive: assessments.isActive,
        },
        and(
          eq(assessments.isActive, true),
          ne(assessments.frequency, 'one_time'),
        ),
      );

      for (const assessment of activeAssessments) {
        // Check if this assessment should generate this month
        if (!shouldGenerateThisMonth(assessment.frequency as AssessmentFrequency, currentMonth, assessment.startDate)) {
          continue;
        }

        // Start/end bounds: the same month-inclusive rule the generator enforces
        // (assessmentMonthOutOfRange), checked here first so an out-of-range
        // assessment is skipped quietly rather than counted as a failed 422.
        if (assessmentMonthOutOfRange(assessment, `${periodMonth}-01`)) continue;

        try {
          const result = await generateAssessmentLineItemsForCommunity(
            community.id,
            assessment.id,
            null,
            recurringDueDate(assessment.dueDay, periodMonth),
          );
          summary.assessmentsProcessed += 1;
          summary.totalInserted += result.insertedCount;
          summary.totalSkipped += result.skippedCount;
        } catch (err) {
          console.error(
            `[generate-assessments] Failed for assessment ${assessment.id} in community ${community.id}:`,
            err instanceof Error ? err.message : String(err),
          );
          summary.errors += 1;
        }
      }
    } catch (err) {
      console.error(
        `[generate-assessments] Failed for community ${community.id}:`,
        err instanceof Error ? err.message : String(err),
      );
      summary.errors += 1;
    }
  }

  return summary;
}

function shouldGenerateThisMonth(
  frequency: AssessmentFrequency,
  currentMonth: number,
  startDate: string,
): boolean {
  switch (frequency) {
    case 'monthly':
      return true;
    case 'quarterly': {
      // Generate in months that align with the start month's quarter cycle.
      // The month is read from the string, as billingPeriodFor reads it: a
      // UTC-parsed date read with local getMonth() is the previous month west of UTC.
      const startMonth = Number(startDate.slice(5, 7));
      return (currentMonth - startMonth) % 3 === 0;
    }
    case 'annual': {
      const startMonth = Number(startDate.slice(5, 7));
      return currentMonth === startMonth;
    }
    case 'one_time':
      return false;
    default:
      return false;
  }
}
