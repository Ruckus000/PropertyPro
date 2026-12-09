import { subMonths } from 'date-fns';
import {
  communities,
  complianceChecklistItems,
  createScopedClient,
  meetings,
} from '@propertypro/db';
import {
  getComplianceTemplate,
  postingClockApplies,
  type CommunityType,
} from '@propertypro/shared';
import { z } from 'zod';
import { calculatePostingDeadline } from '@/lib/utils/compliance-calculator';
import { NO_MEETING_NOTICE_FLAGS } from '@propertypro/shared';
import { getNoticeLeadDays, type MeetingType } from '@/lib/utils/meeting-calculator';
import type { ResolvedCommunityRecord } from '@/lib/tenant/community-resolution';
import { dateOnlyInTimeZone } from '@/lib/utils/zoned-datetime';
import {
  getLinkedDocumentStatesByIds,
  type LinkedDocumentState,
} from '@/lib/services/documents-service';

export type TransparencyDocumentStatus = 'posted' | 'not_posted' | 'not_required';
export type TransparencyMinutesStatus = 'minutes_posted' | 'minutes_missing' | 'not_expected';

export interface TransparencyDocumentItem {
  templateKey: string;
  title: string;
  statuteReference: string;
  status: TransparencyDocumentStatus;
  postedAt: string | null;
  isConditional: boolean;
}

export interface TransparencyDocumentGroup {
  category: string;
  label: string;
  items: TransparencyDocumentItem[];
}

export interface TransparencyMeetingNotice {
  id: number;
  title: string;
  meetingType: MeetingType;
  startsAt: string;
  noticePostedAt: string | null;
  leadTimeHours: number | null;
  requiredLeadTimeHours: number;
  metRequirement: boolean | null;
}

export interface TransparencyMinutesMonth {
  month: string;
  label: string;
  hasMinutes: boolean;
  status: TransparencyMinutesStatus;
}

export interface TransparencyPageData {
  community: {
    id: number;
    slug: string;
    name: string;
    communityType: CommunityType;
    city: string | null;
    state: string | null;
    logoPath: string | null;
    timezone: string;
  };
  documents: TransparencyDocumentGroup[];
  meetingNotices: {
    meetings: TransparencyMeetingNotice[];
    ownerNoticeDays: number;
    boardNoticeHours: number;
  };
  minutesAvailability: {
    months: TransparencyMinutesMonth[];
    totalMonths: number;
    monthsWithMinutes: number;
  };
  portalStatus: {
    passwordProtected: boolean;
    individualCredentials: boolean;
  };
  metadata: {
    generatedAt: string;
    dataSource: 'PropertyPro Platform';
  };
}

const CATEGORY_LABELS: Record<string, string> = {
  governing_documents: 'Governing Documents',
  financial_records: 'Financial Records',
  meeting_records: 'Meeting Records',
  insurance: 'Insurance & Risk',
  operations: 'Contracts & Operations',
};

const CATEGORY_ORDER = [
  'governing_documents',
  'financial_records',
  'meeting_records',
  'insurance',
  'operations',
] as const;

const transparencyDocumentItemSchema = z.object({
  templateKey: z.string().min(1),
  title: z.string().min(1),
  statuteReference: z.string().min(1),
  status: z.enum(['posted', 'not_posted', 'not_required']),
  postedAt: z.string().datetime().nullable(),
  isConditional: z.boolean(),
});

const transparencyDocumentGroupSchema = z.object({
  category: z.string().min(1),
  label: z.string().min(1),
  items: z.array(transparencyDocumentItemSchema),
});

const transparencyMeetingNoticeSchema = z.object({
  id: z.number().int().positive(),
  title: z.string().min(1),
  meetingType: z.enum(['board', 'annual', 'special', 'budget', 'committee']),
  startsAt: z.string().datetime(),
  noticePostedAt: z.string().datetime().nullable(),
  leadTimeHours: z.number().nullable(),
  requiredLeadTimeHours: z.number().int().nonnegative(),
  metRequirement: z.boolean().nullable(),
});

const transparencyMinutesMonthSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  label: z.string().min(1),
  hasMinutes: z.boolean(),
  status: z.enum(['minutes_posted', 'minutes_missing', 'not_expected']),
});

const transparencyPageDataSchema: z.ZodType<TransparencyPageData> = z.object({
  community: z.object({
    id: z.number().int().positive(),
    slug: z.string().min(1),
    name: z.string().min(1),
    communityType: z.enum(['condo_718', 'hoa_720', 'apartment']),
    city: z.string().nullable(),
    state: z.string().nullable(),
    logoPath: z.string().nullable(),
    timezone: z.string().min(1),
  }),
  documents: z.array(transparencyDocumentGroupSchema),
  meetingNotices: z.object({
    meetings: z.array(transparencyMeetingNoticeSchema),
    ownerNoticeDays: z.number().int().nonnegative(),
    boardNoticeHours: z.number().int().nonnegative(),
  }),
  minutesAvailability: z.object({
    months: z.array(transparencyMinutesMonthSchema),
    totalMonths: z.number().int().positive(),
    monthsWithMinutes: z.number().int().nonnegative(),
  }),
  portalStatus: z.object({
    passwordProtected: z.boolean(),
    individualCredentials: z.boolean(),
  }),
  metadata: z.object({
    generatedAt: z.string().datetime(),
    dataSource: z.literal('PropertyPro Platform'),
  }),
});

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asBoolean(value: unknown): boolean {
  return value === true;
}

function asDate(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value;
  }

  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }

  return null;
}

/**
 * 'YYYY-MM' of `date` on the community's calendar. A board meeting at 8 PM EDT
 * on Sep 30 is already Oct 1 in UTC; keyed in UTC it was credited to October,
 * and "now" rolled the 12-month window forward a month early every night.
 */
function monthKey(date: Date, timezone: string): string {
  return dateOnlyInTimeZone(date, timezone).slice(0, 7);
}

function monthLabel(date: Date): string {
  return date.toLocaleDateString('en-US', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  });
}

function coerceMeetingType(value: unknown): MeetingType {
  if (
    value === 'board'
    || value === 'annual'
    || value === 'special'
    || value === 'budget'
    || value === 'committee'
  ) {
    return value;
  }

  return 'board';
}

function toMeetingNotice(
  row: Record<string, unknown>,
  communityType: CommunityType,
): TransparencyMeetingNotice | null {
  const id = asNumber(row['id']);
  const title = asString(row['title']);
  const startsAt = asDate(row['startsAt']);
  if (!id || !title || !startsAt) {
    return null;
  }

  const meetingType = coerceMeetingType(row['meetingType']);
  const noticePostedAt = asDate(row['noticePostedAt']);
  // The flags raise a board meeting to 14 days. Read them, or this PUBLIC page
  // would call a 48-hour notice compliant for a special-assessment meeting.
  const requiredLeadTimeHours =
    getNoticeLeadDays(meetingType, communityType, {
      considersSpecialAssessment: asBoolean(row['considersSpecialAssessment']),
      considersUseRuleChange: asBoolean(row['considersUseRuleChange']),
    }) * 24;

  // Math.floor, never Math.round: this number decides whether the association's
  // PUBLIC transparency page claims statutory compliance. Rounding 47h31m up to
  // 48 published a false claim for any notice up to 30 minutes short.
  const leadTimeHours = noticePostedAt
    ? Math.floor((startsAt.getTime() - noticePostedAt.getTime()) / 3_600_000)
    : null;

  return {
    id,
    title,
    meetingType,
    startsAt: startsAt.toISOString(),
    noticePostedAt: noticePostedAt ? noticePostedAt.toISOString() : null,
    leadTimeHours,
    requiredLeadTimeHours,
    metRequirement: leadTimeHours == null ? null : leadTimeHours >= requiredLeadTimeHours,
  };
}

/**
 * Which of the last 12 months have minutes on the record.
 *
 * Keyed on the MEETING, not on a document: a month has minutes when a meeting
 * that month carries `minutes_approved_at`, the stamp `markMeetingMinutesPosted`
 * writes at the publish event — the same fact the meetings page, the owed count
 * and the snowbird digest already read.
 *
 * This previously substring-matched "minutes" in a document's title/description/
 * fileName and bucketed by the DOCUMENT's createdAt, which was wrong in the
 * ordinary case: §718.111(12)(g) allows 30 days, so on-time minutes for a
 * September meeting are published in October — and the page then credited
 * October and marked September missing. It also lost the month whenever an
 * author renamed the draft away from the seeded "Minutes — …" title, and
 * counted anything else containing the word ("Draft minutes not yet approved",
 * a violation PDF mentioning "waited 20 minutes").
 *
 * Reading both facts off the same meeting row also makes the three states below
 * coherent: `minutes_posted` now implies a meeting that month by construction.
 * Sourced separately, this function could emit `minutes_posted` for a month in
 * which no meeting took place.
 */
function buildMinutesMonths(
  now: Date,
  meetingRows: ReadonlyArray<Record<string, unknown>>,
  timezone: string,
): TransparencyMinutesMonth[] {
  // The current month on the community's calendar; earlier months are plain
  // UTC first-of-month dates, which carry only a year and month from here on.
  const [currentYear, currentMonth] = monthKey(now, timezone).split('-').map(Number) as [number, number];
  const months: Array<{ key: string; date: Date }> = [];
  for (let offset = 11; offset >= 0; offset -= 1) {
    const monthDate = new Date(Date.UTC(currentYear, currentMonth - 1 - offset, 1));
    months.push({ key: monthKey(monthDate, 'UTC'), date: monthDate });
  }

  const monthSet = new Set(months.map((entry) => entry.key));

  const monthsWithMeetings = new Set<string>();
  const monthsWithMinutes = new Set<string>();
  for (const row of meetingRows) {
    const startsAt = asDate(row['startsAt']);
    if (!startsAt) continue;
    const key = monthKey(startsAt, timezone);
    if (!monthSet.has(key)) continue;

    monthsWithMeetings.add(key);
    if (asDate(row['minutesApprovedAt'])) {
      monthsWithMinutes.add(key);
    }
  }

  return months.map(({ key, date }) => {
    const hasMeeting = monthsWithMeetings.has(key);
    const hasMinutes = monthsWithMinutes.has(key);

    let status: TransparencyMinutesStatus = 'not_expected';
    if (hasMinutes) {
      status = 'minutes_posted';
    } else if (hasMeeting) {
      status = 'minutes_missing';
    }

    return {
      month: key,
      label: monthLabel(date),
      hasMinutes,
      status,
    };
  });
}

/**
 * `postingRequired` is false below the website rule's size threshold
 * (`postingClockApplies`): an unposted item there is "not required", never a
 * public "not yet posted" next to a statute that does not apply.
 */
function buildDocumentGroups(
  rows: ReadonlyArray<Record<string, unknown>>,
  linkedDocuments: ReadonlyMap<number, LinkedDocumentState>,
  postingRequired: boolean,
): TransparencyDocumentGroup[] {
  const grouped = new Map<string, TransparencyDocumentItem[]>();

  for (const [index, row] of rows.entries()) {
    const category = asString(row['category']) ?? 'operations';
    const rowId = asNumber(row['id']);
    const templateKey = asString(row['templateKey']) ?? `${category}-${rowId ?? index + 1}`;
    const title = asString(row['title']) ?? 'Checklist item';
    const statuteReference = asString(row['statuteReference']) ?? 'Florida Statute';
    // A link to a deleted document or a draft is not a posted record: this
    // public page must not say "posted" for something owners cannot open.
    // Same rule as the compliance calculator (`calculateComplianceStatus`).
    const linkedId = asNumber(row['documentId']);
    const linked = linkedId != null ? linkedDocuments.get(linkedId) : undefined;
    const documentId =
      linkedId != null && linked != null && linked.deletedAt == null && !linked.isDraft
        ? linkedId
        : null;
    const postedAt = asDate(row['documentPostedAt']);
    const isConditional = asBoolean(row['isConditional']);

    const status: TransparencyDocumentStatus = documentId != null
      ? 'posted'
      : isConditional || !postingRequired
        ? 'not_required'
        : 'not_posted';

    const item: TransparencyDocumentItem = {
      templateKey,
      title,
      statuteReference,
      status,
      postedAt: documentId != null && postedAt ? postedAt.toISOString() : null,
      isConditional,
    };

    const existing = grouped.get(category) ?? [];
    existing.push(item);
    grouped.set(category, existing);
  }

  return CATEGORY_ORDER
    .filter((category) => grouped.has(category))
    .map((category) => ({
      category,
      label: CATEGORY_LABELS[category] ?? category,
      items: (grouped.get(category) ?? []).sort((a, b) => a.title.localeCompare(b.title)),
    }));
}

export async function ensureTransparencyChecklistInitialized(
  communityId: number,
  communityType: CommunityType,
): Promise<Array<Record<string, unknown>>> {
  const scoped = createScopedClient(communityId);
  const existing = await scoped.query(complianceChecklistItems);

  const template = getComplianceTemplate(communityType);
  if (template.length === 0) {
    return existing;
  }

  const existingKeys = new Set(
    existing.map((row) => asString(row['templateKey'])).filter(Boolean),
  );

  const missingItems = template.filter(
    (item) => !existingKeys.has(item.templateKey),
  );

  if (missingItems.length === 0) {
    return existing;
  }

  const now = new Date();
  const rows = missingItems.map((item) => ({
    templateKey: item.templateKey,
    title: item.title,
    description: item.description,
    category: item.category,
    statuteReference: item.statuteReference,
    deadline: item.deadlineDays ? calculatePostingDeadline(now, item.deadlineDays) : null,
    rollingWindow: item.rollingMonths ? { months: item.rollingMonths } : null,
    isConditional: item.isConditional ?? false,
    documentId: null,
    documentPostedAt: null,
    lastModifiedBy: null,
  }));

  try {
    await scoped.insert(complianceChecklistItems, rows);
  } catch {
    // Ignore duplicate races; canonical state is read after insert attempt.
  }

  return scoped.query(complianceChecklistItems);
}

export async function getTransparencyPageData(
  community: ResolvedCommunityRecord,
): Promise<TransparencyPageData> {
  const scoped = createScopedClient(community.id);
  const [communityRows, checklistRows, meetingRows] = await Promise.all([
    scoped.query(communities),
    ensureTransparencyChecklistInitialized(community.id, community.communityType),
    scoped.query(meetings),
  ]);

  const communityRow = communityRows.find((row) => row['id'] === community.id) ?? null;
  const timezone = asString(communityRow?.['timezone']) ?? community.timezone;

  const now = new Date();
  const cutoff = subMonths(now, 12);
  const filteredMeetingRows = meetingRows.filter((row) => {
    const startsAt = asDate(row['startsAt']);
    return startsAt != null && startsAt >= cutoff && startsAt <= now;
  });

  const meetingNotices = filteredMeetingRows
    .map((row) => toMeetingNotice(row, community.communityType))
    .filter((value): value is TransparencyMeetingNotice => value != null)
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt));

  const minuteMonths = buildMinutesMonths(now, filteredMeetingRows, timezone);
  const linkedDocumentIds = [
    ...new Set(
      checklistRows
        .map((row) => asNumber(row['documentId']))
        .filter((id): id is number => id != null),
    ),
  ];
  const linkedDocuments = await getLinkedDocumentStatesByIds(community.id, linkedDocumentIds);
  const documentsByCategory = buildDocumentGroups(
    checklistRows,
    linkedDocuments,
    postingClockApplies({
      communityType: community.communityType,
      unitCount: asNumber(communityRow?.['unitCount']),
    }),
  );

  const payload: TransparencyPageData = {
    community: {
      id: community.id,
      slug: community.slug,
      name: community.name,
      communityType: community.communityType,
      city: asString(communityRow?.['city']) ?? community.city,
      state: asString(communityRow?.['state']) ?? community.state,
      logoPath: asString(communityRow?.['logoPath']) ?? null,
      timezone,
    },
    documents: documentsByCategory,
    meetingNotices: {
      meetings: meetingNotices,
      ownerNoticeDays: getNoticeLeadDays('annual', community.communityType, NO_MEETING_NOTICE_FLAGS),
      boardNoticeHours: getNoticeLeadDays('board', community.communityType, NO_MEETING_NOTICE_FLAGS) * 24,
    },
    minutesAvailability: {
      months: minuteMonths,
      totalMonths: minuteMonths.length,
      monthsWithMinutes: minuteMonths.filter((month) => month.hasMinutes).length,
    },
    portalStatus: {
      passwordProtected: true,
      individualCredentials: true,
    },
    metadata: {
      generatedAt: new Date().toISOString(),
      dataSource: 'PropertyPro Platform',
    },
  };

  return transparencyPageDataSchema.parse(payload);
}

export interface TransparencySettings {
  enabled: boolean;
  /** Always normalized to a `Date` if set; `null` if never acknowledged. */
  acknowledgedAt: Date | null;
}

/**
 * Coerce a `transparencyAcknowledgedAt` column value (which can come back
 * as a `Date` or as an ISO string depending on the driver) into a `Date | null`.
 * Returns `null` for invalid date strings — same defensive behavior as the
 * pre-A3 inline parsing in `/api/v1/transparency/settings`.
 */
function coerceAcknowledgedAt(raw: unknown): Date | null {
  if (raw instanceof Date) return raw;
  if (typeof raw === 'string') {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/**
 * Read the community's transparency settings. Returns `null` when no
 * community row matches the id (so the route can throw NotFoundError).
 */
export async function getTransparencySettings(
  communityId: number,
): Promise<TransparencySettings | null> {
  const scoped = createScopedClient(communityId);
  const rows = await scoped.query(communities);
  const community = rows.find((row) => row['id'] === communityId);
  if (!community) return null;
  return {
    enabled: community['transparencyEnabled'] === true,
    acknowledgedAt: coerceAcknowledgedAt(community['transparencyAcknowledgedAt']),
  };
}

/**
 * Persist `enabled` + `acknowledgedAt` on the community row. Caller is
 * responsible for fetching the prior settings via `getTransparencySettings`
 * if it needs them (e.g. for `audit.oldValues`) — that lets us avoid an
 * extra SELECT here.
 *
 * Note: only updates the transparency-related columns. Mirrors the pre-A3
 * route's `scoped.update(communities, { transparencyEnabled, ... })` shape.
 */
export async function setTransparencySettings(
  communityId: number,
  next: TransparencySettings,
): Promise<void> {
  const scoped = createScopedClient(communityId);
  await scoped.update(communities, {
    transparencyEnabled: next.enabled,
    transparencyAcknowledgedAt: next.acknowledgedAt,
  });
}
