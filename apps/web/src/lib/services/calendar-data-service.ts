import {
  assessmentLineItems,
  assessments,
  createScopedClient,
  meetings,
  units,
} from '@propertypro/db';
import { and, asc, gte, inArray, lt, lte } from '@propertypro/db/filters';
import { listActorUnitIds } from '@/lib/units/actor-units';
import type { AssessmentLineItemStatus } from '@/lib/services/finance-service';
import { formatMeetingTitle } from '@/lib/utils/format-meeting-title';

export interface CalendarMeetingRecord {
  [key: string]: unknown;
  id: number;
  title: string;
  meetingType: string;
  startsAt: Date;
  endsAt: Date | null;
  location: string;
  /** When the meeting notice was posted; null until it is (D16). */
  noticePostedAt: Date | null;
  /** Either one makes the notice 14 days, even for a board meeting. */
  considersSpecialAssessment: boolean;
  considersUseRuleChange: boolean;
}

export interface AggregateAssessmentDueRecord {
  assessmentId: number;
  dueDate: string;
  assessmentTitle: string;
  unitCount: number;
  pendingCount: number;
  totalAmountCents: number;
}

export interface OwnerAssessmentDueRecord {
  lineItemId: number;
  assessmentId: number;
  dueDate: string;
  assessmentTitle: string;
  amountCents: number;
  status: AssessmentLineItemStatus;
  unitLabel: string;
}

interface AssessmentLineItemRow {
  [key: string]: unknown;
  id: number;
  assessmentId: number | null;
  unitId: number;
  amountCents: number;
  dueDate: string;
  status: AssessmentLineItemStatus;
  lateFeeCents: number;
}

interface AssessmentRow {
  [key: string]: unknown;
  id: number;
  title: string;
}

interface UnitLabelRow {
  [key: string]: unknown;
  id: number;
  unitNumber: string;
  building: string | null;
}

function formatUnitLabel(row: UnitLabelRow): string {
  return row.building ? `${row.building} ${row.unitNumber}` : row.unitNumber;
}

const OPEN_ASSESSMENT_STATUSES: readonly AssessmentLineItemStatus[] = ['pending', 'overdue'];

function summarizeAggregateAssessmentDueRecords(
  lineItems: readonly AssessmentLineItemRow[],
  assessmentTitleById: ReadonlyMap<number, string>,
): AggregateAssessmentDueRecord[] {
  const buckets = new Map<string, AggregateAssessmentDueRecord & { unitIds: Set<number> }>();

  for (const row of lineItems) {
    if (typeof row.assessmentId !== 'number') {
      continue;
    }

    const key = `${row.assessmentId}:${row.dueDate}`;
    const current = buckets.get(key) ?? {
      assessmentId: row.assessmentId,
      dueDate: row.dueDate,
      assessmentTitle: assessmentTitleById.get(row.assessmentId) ?? 'Assessment Due',
      unitCount: 0,
      pendingCount: 0,
      totalAmountCents: 0,
      unitIds: new Set<number>(),
    };

    current.unitIds.add(row.unitId);
    current.pendingCount += row.status === 'pending' ? 1 : 0;
    current.totalAmountCents += row.amountCents + row.lateFeeCents;
    buckets.set(key, current);
  }

  return [...buckets.values()]
    .map((entry) => ({
      assessmentId: entry.assessmentId,
      dueDate: entry.dueDate,
      assessmentTitle: entry.assessmentTitle,
      unitCount: entry.unitIds.size,
      pendingCount: entry.pendingCount,
      totalAmountCents: entry.totalAmountCents,
    }))
    .sort((left, right) =>
      left.dueDate.localeCompare(right.dueDate)
      || left.assessmentTitle.localeCompare(right.assessmentTitle),
    );
}

/**
 * Meetings whose `startsAt` falls in `[range.startUtc, range.endUtcExclusive)`.
 * The range is REQUIRED (PAG-05): every caller reads a bounded calendar
 * window, and the type keeps a future caller from reading every meeting the
 * community ever held.
 */
export async function listCommunityCalendarMeetings(
  communityId: number,
  range: { startUtc: Date; endUtcExclusive: Date },
): Promise<CalendarMeetingRecord[]> {
  const scoped = createScopedClient(communityId);
  const whereClause = and(
    gte(meetings.startsAt, range.startUtc),
    lt(meetings.startsAt, range.endUtcExclusive),
  );

  const rows = await scoped
    .selectFrom<CalendarMeetingRecord>(
      meetings,
      {
        id: meetings.id,
        title: meetings.title,
        meetingType: meetings.meetingType,
        startsAt: meetings.startsAt,
        endsAt: meetings.endsAt,
        location: meetings.location,
        noticePostedAt: meetings.noticePostedAt,
        considersSpecialAssessment: meetings.considersSpecialAssessment,
        considersUseRuleChange: meetings.considersUseRuleChange,
      },
      whereClause,
    )
    .orderBy(asc(meetings.startsAt), asc(meetings.id));

  return rows.map((row) => ({
    ...row,
    title: formatMeetingTitle(row.title),
  }));
}

export async function listAggregateAssessmentDueRecords(
  communityId: number,
  range?: { start: string; end: string },
): Promise<AggregateAssessmentDueRecord[]> {
  const scoped = createScopedClient(communityId);
  const filters = [
    inArray(assessmentLineItems.status, [...OPEN_ASSESSMENT_STATUSES]),
  ];

  if (range) {
    filters.push(gte(assessmentLineItems.dueDate, range.start));
    filters.push(lte(assessmentLineItems.dueDate, range.end));
  }

  const lineItems = await scoped.selectFrom<AssessmentLineItemRow>(
    assessmentLineItems,
    {
      id: assessmentLineItems.id,
      assessmentId: assessmentLineItems.assessmentId,
      unitId: assessmentLineItems.unitId,
      amountCents: assessmentLineItems.amountCents,
      dueDate: assessmentLineItems.dueDate,
      status: assessmentLineItems.status,
      lateFeeCents: assessmentLineItems.lateFeeCents,
    },
    filters.length === 1 ? filters[0] : and(...filters),
  );

  if (lineItems.length === 0) {
    return [];
  }

  const assessmentIds = [
    ...new Set(
      lineItems
        .map((row) => row.assessmentId)
        .filter((value): value is number => typeof value === 'number'),
    ),
  ];
  const assessmentRows = assessmentIds.length === 0
    ? []
    : await scoped.selectFrom<AssessmentRow>(
        assessments,
        {
          id: assessments.id,
          title: assessments.title,
        },
        inArray(assessments.id, assessmentIds),
      );
  const assessmentTitleById = new Map(
    assessmentRows.map((row) => [row.id, row.title]),
  );
  return summarizeAggregateAssessmentDueRecords(lineItems, assessmentTitleById);
}

export async function listOwnerAssessmentDueRecords(
  communityId: number,
  actorUserId: string,
  range?: { start: string; end: string },
): Promise<OwnerAssessmentDueRecord[]> {
  const scoped = createScopedClient(communityId);
  const actorUnitIds = await listActorUnitIds(scoped, actorUserId);

  if (actorUnitIds.length === 0) {
    return [];
  }

  const filters = [
    inArray(assessmentLineItems.unitId, actorUnitIds),
    inArray(assessmentLineItems.status, [...OPEN_ASSESSMENT_STATUSES]),
  ];

  if (range) {
    filters.push(gte(assessmentLineItems.dueDate, range.start));
    filters.push(lte(assessmentLineItems.dueDate, range.end));
  }

  const lineItems = await scoped
    .selectFrom<AssessmentLineItemRow>(
      assessmentLineItems,
      {
        id: assessmentLineItems.id,
        assessmentId: assessmentLineItems.assessmentId,
        unitId: assessmentLineItems.unitId,
        amountCents: assessmentLineItems.amountCents,
        dueDate: assessmentLineItems.dueDate,
        status: assessmentLineItems.status,
        lateFeeCents: assessmentLineItems.lateFeeCents,
      },
      filters.length === 1 ? filters[0] : and(...filters),
    )
    .orderBy(asc(assessmentLineItems.dueDate), asc(assessmentLineItems.id));

  if (lineItems.length === 0) {
    return [];
  }

  const assessmentIds = [
    ...new Set(
      lineItems
        .map((row) => row.assessmentId)
        .filter((value): value is number => typeof value === 'number'),
    ),
  ];
  const [assessmentRows, unitRows] = await Promise.all([
    assessmentIds.length === 0
      ? Promise.resolve([] as AssessmentRow[])
      : scoped.selectFrom<AssessmentRow>(
          assessments,
          {
            id: assessments.id,
            title: assessments.title,
          },
          inArray(assessments.id, assessmentIds),
        ),
    scoped.selectFrom<UnitLabelRow>(
      units,
      {
        id: units.id,
        unitNumber: units.unitNumber,
        building: units.building,
      },
      inArray(units.id, actorUnitIds),
    ),
  ]);

  const assessmentTitleById = new Map(
    assessmentRows.map((row) => [row.id, row.title]),
  );
  const unitLabelById = new Map(
    unitRows.map((row) => [row.id, formatUnitLabel(row)]),
  );

  return lineItems.map((row) => ({
    lineItemId: row.id,
    assessmentId: row.assessmentId ?? 0,
    dueDate: row.dueDate,
    assessmentTitle: row.assessmentId
      ? assessmentTitleById.get(row.assessmentId) ?? 'Assessment Due'
      : 'Assessment Due',
    amountCents: row.amountCents + row.lateFeeCents,
    status: row.status,
    unitLabel: unitLabelById.get(row.unitId) ?? `Unit ${row.unitId}`,
  }));
}
