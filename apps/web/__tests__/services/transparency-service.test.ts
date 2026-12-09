import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  createScopedClientMock,
  queryMock,
  insertMock,
  communitiesTable,
  checklistTable,
  meetingsTable,
  documentsTable,
  getComplianceTemplateMock,
  getLinkedDocumentStatesByIdsMock,
} = vi.hoisted(() => ({
  createScopedClientMock: vi.fn(),
  queryMock: vi.fn(),
  insertMock: vi.fn(),
  communitiesTable: Symbol('communities'),
  checklistTable: Symbol('compliance_checklist_items'),
  meetingsTable: Symbol('meetings'),
  documentsTable: Symbol('documents'),
  getComplianceTemplateMock: vi.fn(),
  getLinkedDocumentStatesByIdsMock: vi.fn(),
}));

// The linked documents' deleted/draft state. Default: every linked document is
// live and posted, which is what the cases below were written against.
vi.mock('@/lib/services/documents-service', () => ({
  getLinkedDocumentStatesByIds: getLinkedDocumentStatesByIdsMock,
}));

vi.mock('@propertypro/db', () => ({
  communities: communitiesTable,
  complianceChecklistItems: checklistTable,
  meetings: meetingsTable,
  documents: documentsTable,
  createScopedClient: createScopedClientMock,
}));

// Spread the real module rather than listing two exports: this service also
// reaches `calculatePostingDeadline` (now single-sourced in @propertypro/shared),
// and a bare factory mock silently turns any un-listed export into `undefined`
// at call time rather than failing at import.
vi.mock('@propertypro/shared', async (importActual) => ({
  ...(await importActual<typeof import('@propertypro/shared')>()),
  getComplianceTemplate: getComplianceTemplateMock,
}));

import {
  ensureTransparencyChecklistInitialized,
  getTransparencyPageData,
} from '../../src/lib/services/transparency-service';

describe('transparency service', () => {
  let checklistRows: Array<Record<string, unknown>>;

  beforeEach(() => {
    vi.clearAllMocks();

    checklistRows = [
      {
        id: 1,
        templateKey: '718_bylaws',
        title: 'Bylaws',
        category: 'governing_documents',
        statuteReference: '§718.111(12)(g)(2)(b)',
        documentId: 10,
        documentPostedAt: new Date('2026-02-01T12:00:00.000Z'),
        isConditional: false,
      },
      {
        id: 2,
        templateKey: '718_insurance',
        title: 'Insurance',
        category: 'insurance',
        statuteReference: '§718.111(11)',
        documentId: null,
        documentPostedAt: null,
        isConditional: false,
      },
      {
        id: 3,
        templateKey: '718_sirs',
        title: 'SIRS',
        category: 'operations',
        statuteReference: '§718.112(2)(g)',
        documentId: null,
        documentPostedAt: null,
        isConditional: true,
      },
    ];

    queryMock.mockImplementation(async (table: unknown) => {
      if (table === communitiesTable) {
        return [{
          id: 1,
          slug: 'sunset-condos',
          name: 'Sunset Condos',
          city: 'Miami',
          state: 'FL',
          logoPath: null,
          timezone: 'America/New_York',
        }];
      }

      if (table === checklistTable) {
        return checklistRows;
      }

      if (table === meetingsTable) {
        return [{
          id: 44,
          title: 'Board Meeting',
          meetingType: 'board',
          startsAt: new Date('2026-02-20T18:00:00.000Z'),
          noticePostedAt: new Date('2026-02-18T14:00:00.000Z'),
        }];
      }

      if (table === documentsTable) {
        return [{
          id: 100,
          title: 'Meeting Minutes March 2026',
          description: 'Approved minutes',
          fileName: 'minutes-2026-03.pdf',
          createdAt: new Date('2026-03-21T10:00:00.000Z'),
          updatedAt: new Date('2026-03-21T10:00:00.000Z'),
        }];
      }

      return [];
    });

    insertMock.mockImplementation(async (_table: unknown, rows: Array<Record<string, unknown>>) => {
      checklistRows = rows.map((row, index) => ({
        id: index + 1,
        communityId: 1,
        ...row,
      }));
      return checklistRows;
    });

    createScopedClientMock.mockReturnValue({
      query: queryMock,
      insert: insertMock,
    });

    getComplianceTemplateMock.mockReturnValue([
      {
        templateKey: '718_bylaws',
        title: 'Bylaws',
        description: 'Bylaws',
        category: 'governing_documents',
        statuteReference: '§718.111(12)(g)(2)(b)',
      },
    ]);

    getLinkedDocumentStatesByIdsMock.mockImplementation(
      async (_communityId: number, ids: readonly number[]) =>
        new Map(ids.map((id) => [id, { deletedAt: null, isDraft: false }])),
    );
  });

  it('maps checklist, meeting, and portal data into transparency output shape', async () => {
    const result = await getTransparencyPageData({
      id: 1,
      slug: 'sunset-condos',
      name: 'Sunset Condos',
      communityType: 'condo_718',
      timezone: 'America/New_York',
      addressLine1: null,
      addressLine2: null,
      city: 'Miami',
      state: 'FL',
      zipCode: null,
    });

    const flattened = result.documents.flatMap((group) => group.items);
    expect(flattened.find((item) => item.templateKey === '718_bylaws')?.status).toBe('posted');
    expect(flattened.find((item) => item.templateKey === '718_insurance')?.status).toBe('not_posted');
    expect(flattened.find((item) => item.templateKey === '718_sirs')?.status).toBe('not_required');

    expect(result.meetingNotices.meetings[0]?.requiredLeadTimeHours).toBe(48);
    expect(result.meetingNotices.meetings[0]?.metRequirement).toBe(true);
    expect(result.minutesAvailability.months).toHaveLength(12);
  });

  it('does not show "not yet posted" below the website rule’s size threshold', async () => {
    // A 12-unit condo: §718.111(12)(g) posting does not apply, so an unposted
    // item is "not required" on this public page. A posted one stays posted.
    const baseQuery = queryMock.getMockImplementation()!;
    queryMock.mockImplementation(async (table: unknown) => {
      const rows = await baseQuery(table);
      return table === communitiesTable
        ? (rows as Array<Record<string, unknown>>).map((row) => ({ ...row, unitCount: 12 }))
        : rows;
    });

    const result = await getTransparencyPageData({
      id: 1,
      slug: 'sunset-condos',
      name: 'Sunset Condos',
      communityType: 'condo_718',
      timezone: 'America/New_York',
      addressLine1: null,
      addressLine2: null,
      city: 'Miami',
      state: 'FL',
      zipCode: null,
    });

    const flattened = result.documents.flatMap((group) => group.items);
    expect(flattened.find((item) => item.templateKey === '718_bylaws')?.status).toBe('posted');
    expect(flattened.find((item) => item.templateKey === '718_insurance')?.status).toBe('not_required');
  });

  it.each([
    ['a draft', { deletedAt: null, isDraft: true }],
    ['a deleted document', { deletedAt: new Date('2026-02-01T00:00:00.000Z'), isDraft: false }],
  ])('does not report a record as posted when its linked file is %s', async (_label, state) => {
    getLinkedDocumentStatesByIdsMock.mockResolvedValue(new Map([[10, state]]));

    const result = await getTransparencyPageData({
      id: 1,
      slug: 'sunset-condos',
      name: 'Sunset Condos',
      communityType: 'condo_718',
      timezone: 'America/New_York',
      addressLine1: null,
      addressLine2: null,
      city: 'Miami',
      state: 'FL',
      zipCode: null,
    });

    const bylaws = result.documents
      .flatMap((group) => group.items)
      .find((item) => item.templateKey === '718_bylaws');
    expect(bylaws?.status).toBe('not_posted');
    expect(bylaws?.postedAt).toBeNull();
  });

  it('does not round a short notice up into compliance', async () => {
    // 47h31m of notice on a board meeting. Math.round() reported this as 48
    // hours and published `metRequirement: true` on the association's public
    // transparency page — a false statutory-compliance claim, for anything up
    // to 30 minutes short of the §718.112(2)(c) 48-hour minimum.
    queryMock.mockImplementation(async (table: unknown) => {
      if (table === communitiesTable) {
        return [{ id: 1, timezone: 'America/New_York', city: 'Miami', state: 'FL', logoPath: null }];
      }
      if (table === checklistTable) return checklistRows;
      if (table === meetingsTable) {
        return [{
          id: 45,
          title: 'Board Meeting',
          meetingType: 'board',
          startsAt: new Date('2026-02-20T18:00:00.000Z'),
          noticePostedAt: new Date('2026-02-18T18:29:00.000Z'),
        }];
      }
      return [];
    });

    const result = await getTransparencyPageData({
      id: 1,
      slug: 'sunset-condos',
      name: 'Sunset Condos',
      communityType: 'condo_718',
      timezone: 'America/New_York',
      addressLine1: null,
      addressLine2: null,
      city: 'Miami',
      state: 'FL',
      zipCode: null,
    });

    const notice = result.meetingNotices.meetings[0];
    expect(notice?.requiredLeadTimeHours).toBe(48);
    expect(notice?.leadTimeHours).toBe(47);
    expect(notice?.metRequirement).toBe(false);
  });

  it('does not publish a 48-hour notice as compliant for a special-assessment board meeting', async () => {
    // §718.112(2)(c)1: a meeting considering a nonemergency special assessment
    // owes 14 days' notice, board meeting or not. This page is public, so a
    // 48-hour notice must read as short, not as met.
    queryMock.mockImplementation(async (table: unknown) => {
      if (table === communitiesTable) {
        return [{ id: 1, timezone: 'America/New_York', city: 'Miami', state: 'FL', logoPath: null }];
      }
      if (table === checklistTable) return checklistRows;
      if (table === meetingsTable) {
        return [{
          id: 46,
          title: 'Board Meeting',
          meetingType: 'board',
          startsAt: new Date('2026-02-20T18:00:00.000Z'),
          noticePostedAt: new Date('2026-02-18T18:00:00.000Z'),
          considersSpecialAssessment: true,
          considersUseRuleChange: false,
        }];
      }
      return [];
    });

    const result = await getTransparencyPageData({
      id: 1,
      slug: 'sunset-condos',
      name: 'Sunset Condos',
      communityType: 'condo_718',
      timezone: 'America/New_York',
      addressLine1: null,
      addressLine2: null,
      city: 'Miami',
      state: 'FL',
      zipCode: null,
    });

    const notice = result.meetingNotices.meetings[0];
    expect(notice?.requiredLeadTimeHours).toBe(14 * 24);
    expect(notice?.leadTimeHours).toBe(48);
    expect(notice?.metRequirement).toBe(false);
  });

  it('initializes checklist rows when none exist yet', async () => {
    checklistRows = [];
    getComplianceTemplateMock.mockReturnValueOnce([
      {
        templateKey: '718_budget',
        title: 'Budget',
        description: 'Budget',
        category: 'financial_records',
        statuteReference: '§718.112(2)(f)',
        deadlineDays: 30,
        isConditional: false,
      },
    ]);

    const rows = await ensureTransparencyChecklistInitialized(1, 'condo_718');

    expect(insertMock).toHaveBeenCalledTimes(1);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.['templateKey']).toBe('718_budget');
  });

  it('handles empty meetings/documents without throwing and returns defaults', async () => {
    checklistRows = [];
    getComplianceTemplateMock.mockReturnValueOnce([]);

    queryMock.mockImplementation(async (table: unknown) => {
      if (table === communitiesTable) {
        return [{
          id: 1,
          slug: 'sunset-condos',
          name: 'Sunset Condos',
          city: 'Miami',
          state: 'FL',
          logoPath: null,
          timezone: 'America/New_York',
        }];
      }

      if (table === checklistTable) {
        return checklistRows;
      }

      if (table === meetingsTable || table === documentsTable) {
        return [];
      }

      return [];
    });

    const result = await getTransparencyPageData({
      id: 1,
      slug: 'sunset-condos',
      name: 'Sunset Condos',
      communityType: 'condo_718',
      timezone: 'America/New_York',
      addressLine1: null,
      addressLine2: null,
      city: 'Miami',
      state: 'FL',
      zipCode: null,
    });

    expect(result.documents).toEqual([]);
    expect(result.meetingNotices.meetings).toEqual([]);
    expect(result.minutesAvailability.totalMonths).toBe(12);
    expect(result.minutesAvailability.monthsWithMinutes).toBe(0);
  });

  // ---------------------------------------------------------------------------
  // Minutes availability.
  //
  // This grid used to decide a month had minutes by substring-matching the word
  // "minutes" in a document's title/description/fileName and bucketing by the
  // DOCUMENT's createdAt. That was wrong in the ordinary case — §718.111(12)(g)
  // allows 30 days, so on-time minutes for a February meeting are published in
  // March, and the page credited March while marking February missing — and it
  // broke whenever an author renamed the draft.
  //
  // It now reads `meetings.minutes_approved_at`, the stamp the publish route
  // writes and calls "the posting event §718.111(12)(g)'s 30-day window
  // measures". The document's title is no longer consulted at all, which is what
  // the last two cases here prove, in both directions.
  // ---------------------------------------------------------------------------
  describe('minutes availability', () => {
    const COMMUNITY = {
      id: 1,
      slug: 'sunset-condos',
      name: 'Sunset Condos',
      communityType: 'condo_718' as const,
      timezone: 'America/New_York',
      addressLine1: null,
      addressLine2: null,
      city: 'Miami',
      state: 'FL',
      zipCode: null,
    };

    /** Pinned so the rolling 12-month window is deterministic: 2025-04 … 2026-03. */
    const NOW = new Date('2026-03-15T12:00:00.000Z');

    function withRows(
      meetingRows: Array<Record<string, unknown>>,
      documentRows: Array<Record<string, unknown>> = [],
    ) {
      queryMock.mockImplementation(async (table: unknown) => {
        if (table === checklistTable) return checklistRows;
        if (table === meetingsTable) return meetingRows;
        if (table === documentsTable) return documentRows;
        return [];
      });
    }

    function monthOf(result: { minutesAvailability: { months: Array<{ month: string; status: string }> } }, key: string) {
      return result.minutesAvailability.months.find((m) => m.month === key);
    }

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(NOW);
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('credits the month of the MEETING when its minutes are stamped', async () => {
      withRows([
        {
          id: 44,
          title: 'Board Meeting',
          meetingType: 'board',
          startsAt: new Date('2026-02-20T18:00:00.000Z'),
          noticePostedAt: new Date('2026-02-18T14:00:00.000Z'),
          // Published in March, within the statute's 30 days — February is the
          // month that must be credited, not March.
          minutesApprovedAt: new Date('2026-03-05T10:00:00.000Z'),
        },
      ]);

      const result = await getTransparencyPageData(COMMUNITY);

      expect(monthOf(result, '2026-02')?.status).toBe('minutes_posted');
      expect(monthOf(result, '2026-03')?.status).toBe('not_expected');
      expect(result.minutesAvailability.monthsWithMinutes).toBe(1);
    });

    // Audit S-04. Months are the community's calendar months, not UTC's. A
    // board meeting at 8 PM EDT on Sep 30 is 00:00 UTC on Oct 1.
    const SEP_30_8PM_EDT = new Date('2026-10-01T00:00:00.000Z');

    it('credits an evening meeting to its local month, not the UTC month it spills into', async () => {
      vi.setSystemTime(new Date('2026-10-15T16:00:00.000Z'));
      withRows([
        {
          id: 45,
          title: 'Board Meeting',
          meetingType: 'board',
          startsAt: SEP_30_8PM_EDT,
          noticePostedAt: new Date('2026-09-28T14:00:00.000Z'),
          minutesApprovedAt: null,
        },
      ]);

      const result = await getTransparencyPageData(COMMUNITY);

      expect(monthOf(result, '2026-09')?.status).toBe('minutes_missing');
      expect(monthOf(result, '2026-10')?.status).toBe('not_expected');
    });

    it('keeps the 12-month window on the local month at night (Sep 30, 10 PM EDT)', async () => {
      vi.setSystemTime(new Date('2026-10-01T02:00:00.000Z'));
      withRows([]);

      const result = await getTransparencyPageData(COMMUNITY);
      const keys = result.minutesAvailability.months.map((m) => m.month);

      expect(keys).toHaveLength(12);
      expect(keys[0]).toBe('2025-10');
      expect(keys[11]).toBe('2026-09');
    });

    it('reports a meeting whose minutes are not stamped as missing', async () => {
      withRows([
        {
          id: 44,
          title: 'Board Meeting',
          meetingType: 'board',
          startsAt: new Date('2026-02-20T18:00:00.000Z'),
          noticePostedAt: new Date('2026-02-18T14:00:00.000Z'),
          minutesApprovedAt: null,
        },
      ]);

      const result = await getTransparencyPageData(COMMUNITY);

      expect(monthOf(result, '2026-02')?.status).toBe('minutes_missing');
      expect(result.minutesAvailability.monthsWithMinutes).toBe(0);
    });

    it('does not credit a month for a document merely titled "minutes"', async () => {
      // The old substring branch would have credited 2026-01 off this document
      // alone. There is no stamped meeting, so nothing is posted.
      withRows(
        [
          {
            id: 44,
            title: 'Board Meeting',
            meetingType: 'board',
            startsAt: new Date('2026-01-20T18:00:00.000Z'),
            noticePostedAt: new Date('2026-01-18T14:00:00.000Z'),
            minutesApprovedAt: null,
          },
        ],
        [
          {
            id: 100,
            title: 'Draft minutes not yet approved',
            description: 'Approved minutes',
            fileName: 'minutes-2026-01.pdf',
            createdAt: new Date('2026-01-21T10:00:00.000Z'),
            updatedAt: new Date('2026-01-21T10:00:00.000Z'),
          },
        ],
      );

      const result = await getTransparencyPageData(COMMUNITY);

      expect(monthOf(result, '2026-01')?.status).toBe('minutes_missing');
      expect(result.minutesAvailability.monthsWithMinutes).toBe(0);
    });

    it('still credits the month when the minutes were renamed away from "Minutes"', async () => {
      withRows(
        [
          {
            id: 44,
            title: 'Board Meeting',
            meetingType: 'board',
            startsAt: new Date('2026-02-20T18:00:00.000Z'),
            noticePostedAt: new Date('2026-02-18T14:00:00.000Z'),
            minutesApprovedAt: new Date('2026-03-05T10:00:00.000Z'),
          },
        ],
        [
          {
            id: 100,
            title: 'February Board Record',
            description: 'Adopted record of the meeting',
            fileName: 'feb-board-record.pdf',
            createdAt: new Date('2026-03-05T10:00:00.000Z'),
            updatedAt: new Date('2026-03-05T10:00:00.000Z'),
          },
        ],
      );

      const result = await getTransparencyPageData(COMMUNITY);

      expect(monthOf(result, '2026-02')?.status).toBe('minutes_posted');
    });

    it('expects nothing of a month with no meeting', async () => {
      withRows([]);

      const result = await getTransparencyPageData(COMMUNITY);

      expect(result.minutesAvailability.months).toHaveLength(12);
      expect(
        result.minutesAvailability.months.every((m) => m.status === 'not_expected'),
      ).toBe(true);
    });
  });
});
