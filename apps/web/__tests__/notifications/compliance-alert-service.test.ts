/**
 * Unit tests for the compliance alert service.
 *
 * Tests:
 * - Overdue detection via calculateComplianceStatus (not manual deadline check)
 * - N/A items excluded from overdue count
 * - Rolling-window items with stale/fresh documents
 * - Single digest notification per community (not one per item)
 * - processComplianceAlerts cross-community iteration
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  createScopedClientMock,
  sendNotificationMock,
  createUnscopedClientMock,
  tables,
} = vi.hoisted(() => ({
  createScopedClientMock: vi.fn(),
  sendNotificationMock: vi.fn(),
  createUnscopedClientMock: vi.fn(),
  tables: {
    communities: Symbol('communities'),
    complianceChecklistItems: Symbol('compliance_checklist_items'),
    visitorLog: Symbol('visitor_log'),
    documents: Symbol('documents'),
  },
}));

vi.mock('@propertypro/db', () => ({
  createScopedClient: createScopedClientMock,
  // Loaded transitively via documents-service's deleted-documents read. Both
  // are real values, not spies: nothing here asserts on them.
  MAX_PAGE_SIZE: 100,
  buildSourceTypeFilter: () => ({ __sourceTypeFilter: true }),
  communities: tables.communities,
  complianceChecklistItems: tables.complianceChecklistItems,
  visitorLog: tables.visitorLog,
  documents: tables.documents,
}));

vi.mock('@propertypro/db/filters', () => ({
  and: vi.fn(() => 'and_placeholder'),
  gte: vi.fn(() => 'gte_placeholder'),
  inArray: vi.fn(() => 'inArray_placeholder'),
  isNull: vi.fn(() => 'isNull_placeholder'),
  lte: vi.fn(() => 'lte_placeholder'),
}));

vi.mock('@propertypro/db/unsafe', () => ({
  createUnscopedClient: createUnscopedClientMock,
}));

vi.mock('@/lib/services/notification-service', () => ({
  sendNotification: sendNotificationMock,
}));

const { listMeetingsForComplianceScoringMock } = vi.hoisted(() => ({
  listMeetingsForComplianceScoringMock: vi.fn(),
}));
vi.mock('@/lib/services/meeting-service', () => ({
  listMeetingsForComplianceScoring: listMeetingsForComplianceScoringMock,
}));

import {
  checkAndAlertOverdueItems,
  processComplianceAlerts,
} from '../../src/lib/services/compliance-alert-service';
import { residentNoticePath } from '../../src/lib/services/resident-notice-routes';

const COMMUNITY_ID = 5;
const NOW = new Date('2026-03-15T12:00:00.000Z');
const pastDate = new Date('2026-02-01T00:00:00.000Z').toISOString();
const futureDate = new Date('2026-04-15T00:00:00.000Z').toISOString();
/** Received Jan 1, posted Feb 10: past its own 30-day clock (H-2). */
const LATE_DOCUMENT_42 = {
  id: 42,
  deletedAt: null,
  postedAt: new Date('2026-02-10T00:00:00.000Z').toISOString(),
  receivedAt: new Date('2026-01-01T00:00:00.000Z').toISOString(),
};

/**
 * @param rows            checklist rows returned by `scoped.query`
 * @param documentRows    `documents` rows returned by `scoped.queryWhere`
 *                        (soft-delete-inclusive lookup used to decide whether
 *                        a linked document still counts as satisfying an item)
 */
function setupChecklistMock(
  rows: Array<Record<string, unknown>>,
  documentRows: Array<Record<string, unknown>> = [],
) {
  createScopedClientMock.mockReturnValue({
    query: vi.fn(async () => rows),
    queryWhere: vi.fn(async () => documentRows),
  });
}

describe('checkAndAlertOverdueItems', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sendNotificationMock.mockResolvedValue(1);
    listMeetingsForComplianceScoringMock.mockResolvedValue([]);
  });

  // H-4: the email must agree with the Compliance page, which scores the
  // meeting-notice row from the meetings, not from a linked document.
  describe('the meeting-notice row', () => {
    const noticeRow = {
      templateKey: '718_meeting_notices',
      title: 'Meeting Notices and Agendas',
      description: '',
      deadline: null,
      documentId: 9,
      documentPostedAt: new Date('2026-03-01T00:00:00.000Z').toISOString(),
      rollingWindow: { months: 12 },
      isApplicable: true,
      statuteReference: '§718.111(12)(g)(2)(m)-(n)',
    };
    const missedMeeting = {
      id: 1,
      title: 'Annual Meeting',
      meetingType: 'annual',
      startsAt: new Date('2026-03-10T18:00:00.000Z'),
      noticePostedAt: null,
      considersSpecialAssessment: false,
      considersUseRuleChange: false,
      documentsAttachedAt: [],
    };

    it('alerts on a missed notice even though a document is linked', async () => {
      setupChecklistMock([noticeRow], [{ id: 9, deletedAt: null, postedAt: new Date('2026-03-01') }]);
      listMeetingsForComplianceScoringMock.mockResolvedValue([missedMeeting]);

      const result = await checkAndAlertOverdueItems(COMMUNITY_ID, 'system', NOW, 'condo_718');

      expect(result.overdueCount).toBe(1);
      expect(sendNotificationMock.mock.calls[0]![1].items).toEqual([
        { label: 'Meeting Notices and Agendas', status: 'overdue' },
      ]);
      // The date the notice was due (14 days before 2026-03-10T18:00Z), not
      // the next meeting's deadline — there is none, which used to print
      // "No deadline" on an overdue item.
      expect(sendNotificationMock.mock.calls[0]![1].dueDate).toBe('February 24, 2026');
    });

    it('sends nothing for a notice posted late: recorded, not owed', async () => {
      setupChecklistMock([noticeRow], [{ id: 9, deletedAt: null, postedAt: new Date('2026-03-01') }]);
      listMeetingsForComplianceScoringMock.mockResolvedValue([
        { ...missedMeeting, noticePostedAt: new Date('2026-03-01T12:00:00.000Z') },
      ]);

      const result = await checkAndAlertOverdueItems(COMMUNITY_ID, 'system', NOW, 'condo_718');

      expect(result.overdueCount).toBe(0);
      expect(sendNotificationMock).not.toHaveBeenCalled();
    });

    it('still alerts on a missing notice when a later meeting\'s notice went up late', async () => {
      setupChecklistMock([noticeRow], [{ id: 9, deletedAt: null, postedAt: new Date('2026-03-01') }]);
      listMeetingsForComplianceScoringMock.mockResolvedValue([
        // Earlier meeting: no notice on record at all.
        { ...missedMeeting, id: 2, title: 'Board Meeting', meetingType: 'board', startsAt: new Date('2026-02-20T18:00:00.000Z') },
        // Later meeting: notice posted late. It must not hide the missing one.
        { ...missedMeeting, noticePostedAt: new Date('2026-03-01T12:00:00.000Z') },
      ]);

      const result = await checkAndAlertOverdueItems(COMMUNITY_ID, 'system', NOW, 'condo_718');

      expect(result.overdueCount).toBe(1);
      // The deadline of the notice that is missing (48 hours before Feb 20).
      expect(sendNotificationMock.mock.calls[0]![1].dueDate).toBe('February 18, 2026');
    });

    it('keeps the document rule, and reads no meetings, when the community type is not given', async () => {
      setupChecklistMock([noticeRow], [{ id: 9, deletedAt: null, postedAt: new Date('2026-03-01') }]);

      const result = await checkAndAlertOverdueItems(COMMUNITY_ID, 'system', NOW);

      expect(result.overdueCount).toBe(0);
      expect(listMeetingsForComplianceScoringMock).not.toHaveBeenCalled();
    });
  });

  it('detects overdue items (deadline in past, no document linked)', async () => {
    setupChecklistMock([
      {
        title: 'Annual Budget',
        description: 'Must post annual budget',
        deadline: pastDate,
        documentId: null,
        documentPostedAt: null,
        rollingWindow: null,
        isApplicable: true,
        statuteReference: '§718.112(2)(f)',
      },
    ]);

    const result = await checkAndAlertOverdueItems(COMMUNITY_ID, 'system', NOW);
    expect(result.overdueCount).toBe(1);
    expect(result.notifiedCount).toBe(1);
    expect(sendNotificationMock).toHaveBeenCalledTimes(1);
  });

  it('does not flag items whose document was posted on time', async () => {
    setupChecklistMock([
      {
        title: 'Annual Budget',
        description: 'Must post annual budget',
        deadline: pastDate,
        documentId: 42,
        // Posted BEFORE the deadline — genuinely satisfied.
        documentPostedAt: new Date('2026-01-20T00:00:00.000Z').toISOString(),
        rollingWindow: null,
        isApplicable: true,
        statuteReference: '§718.112(2)(f)',
      },
    ]);

    const result = await checkAndAlertOverdueItems(COMMUNITY_ID, 'system', NOW);
    expect(result.overdueCount).toBe(0);
    expect(result.notifiedCount).toBe(0);
    expect(sendNotificationMock).not.toHaveBeenCalled();
  });

  it('sends no email for a document posted after the deadline: recorded, not owed', async () => {
    // A document posted late keeps `overdue` status (the score still leaves it
    // out of satisfied), but nothing is owed on it any more, so there is nothing
    // to email about every morning (owner decision 2026-12-08, option B).
    // "Late" is the record's own clock: posted more than 30 days after it was
    // received (H-2), here received Jan 1 and posted Feb 10.
    setupChecklistMock(
      [
        {
          title: 'Annual Budget',
          description: 'Must post annual budget',
          deadline: pastDate,
          documentId: 42,
          documentPostedAt: new Date('2026-02-10T00:00:00.000Z').toISOString(),
          rollingWindow: null,
          isApplicable: true,
          statuteReference: '§718.112(2)(f)',
        },
      ],
      [LATE_DOCUMENT_42],
    );

    const result = await checkAndAlertOverdueItems(COMMUNITY_ID, 'system', NOW);
    expect(result.overdueCount).toBe(0);
    expect(result.notifiedCount).toBe(0);
    expect(sendNotificationMock).not.toHaveBeenCalled();
  });

  it('flags items whose linked document has been soft-deleted', async () => {
    // Alert parity: the compliance UI threads documents.deleted_at into the
    // calculator, so the alert path must too — otherwise a soft-deleted
    // document reads as "satisfied" in email while the UI shows it overdue.
    setupChecklistMock(
      [
        {
          title: 'Annual Budget',
          description: 'Must post annual budget',
          deadline: pastDate,
          documentId: 42,
          documentPostedAt: new Date('2026-01-20T00:00:00.000Z').toISOString(),
          rollingWindow: null,
          isApplicable: true,
          statuteReference: '§718.112(2)(f)',
        },
      ],
      [{ id: 42, deletedAt: new Date('2026-03-01T00:00:00.000Z').toISOString() }],
    );

    const result = await checkAndAlertOverdueItems(COMMUNITY_ID, 'system', NOW);
    expect(result.overdueCount).toBe(1);
    expect(result.notifiedCount).toBe(1);
  });

  it('hands the email a punch list of what is owed: a record posted late is not on it', async () => {
    setupChecklistMock(
      [
        { title: 'Annual Budget', description: '', deadline: pastDate, documentId: null, documentPostedAt: null, rollingWindow: null, isApplicable: true, statuteReference: '§718.112(2)(f)' },
        { title: 'Insurance Policy', description: '', deadline: pastDate, documentId: 42, documentPostedAt: new Date('2026-02-10T00:00:00.000Z').toISOString(), rollingWindow: null, isApplicable: true, statuteReference: '§718.111(11)' },
        { title: 'Bylaws', description: '', deadline: pastDate, documentId: 43, documentPostedAt: new Date('2026-01-20T00:00:00.000Z').toISOString(), rollingWindow: null, isApplicable: true, statuteReference: '§718.111(12)' },
      ],
      [LATE_DOCUMENT_42, { id: 43, deletedAt: new Date('2026-03-01T00:00:00.000Z').toISOString() }],
    );

    await checkAndAlertOverdueItems(COMMUNITY_ID, 'system', NOW);

    const event = sendNotificationMock.mock.calls[0]![1] as { items: unknown };
    expect(event.items).toEqual([
      { label: 'Annual Budget', status: 'missing' },
      // Insurance Policy was posted late: recorded, not owed, so not listed.
      // A soft-deleted document leaves the item with nothing posted.
      { label: 'Bylaws', status: 'missing' },
    ]);
    // Checklist items carry no assignee, so no owner is invented.
    expect(JSON.stringify(event.items)).not.toContain('owner');
  });

  it('does not flag items with future deadlines', async () => {
    setupChecklistMock([
      {
        title: 'Annual Budget',
        description: 'Must post annual budget',
        deadline: futureDate,
        documentId: null,
        documentPostedAt: null,
        rollingWindow: null,
        isApplicable: true,
        statuteReference: '§718.112(2)(f)',
      },
    ]);

    const result = await checkAndAlertOverdueItems(COMMUNITY_ID, 'system', NOW);
    expect(result.overdueCount).toBe(0);
    expect(result.notifiedCount).toBe(0);
  });

  it('does not flag items with no deadline and no rolling window', async () => {
    setupChecklistMock([
      {
        title: 'Optional Document',
        description: 'No deadline set',
        deadline: null,
        documentId: null,
        documentPostedAt: null,
        rollingWindow: null,
        isApplicable: true,
        statuteReference: '§718.111(12)(a)',
      },
    ]);

    const result = await checkAndAlertOverdueItems(COMMUNITY_ID, 'system', NOW);
    expect(result.overdueCount).toBe(0);
    expect(result.notifiedCount).toBe(0);
  });

  it('returns zero counts when no checklist items exist', async () => {
    setupChecklistMock([]);

    const result = await checkAndAlertOverdueItems(COMMUNITY_ID, 'system', NOW);
    expect(result.overdueCount).toBe(0);
    expect(result.notifiedCount).toBe(0);
  });

  // Bug 1 fix: N/A items must be excluded
  it('excludes items marked not applicable from overdue count', async () => {
    setupChecklistMock([
      {
        title: 'SIRS Report',
        description: 'Structural integrity reserve study',
        deadline: pastDate,
        documentId: null,
        documentPostedAt: null,
        rollingWindow: null,
        isApplicable: false,
        statuteReference: '§718.112(2)(g)',
      },
    ]);

    const result = await checkAndAlertOverdueItems(COMMUNITY_ID, 'system', NOW);
    expect(result.overdueCount).toBe(0);
    expect(result.notifiedCount).toBe(0);
    expect(sendNotificationMock).not.toHaveBeenCalled();
  });

  // Bug 2 fix: Rolling-window items with stale documents
  it('counts rolling-window item with stale document as overdue', async () => {
    setupChecklistMock([
      {
        title: 'Meeting Minutes',
        description: 'Rolling 12-month minutes',
        deadline: null,
        documentId: 100,
        documentPostedAt: new Date('2025-01-01T00:00:00.000Z').toISOString(), // 14+ months ago
        rollingWindow: { months: 12 },
        isApplicable: true,
        statuteReference: '§718.111(12)(g)(2)(e)',
      },
    ]);

    const result = await checkAndAlertOverdueItems(COMMUNITY_ID, 'system', NOW);
    expect(result.overdueCount).toBe(1);
    expect(sendNotificationMock).toHaveBeenCalledTimes(1);
  });

  // Bug 2 fix: Rolling-window items with fresh documents
  it('does not count rolling-window item with fresh document as overdue', async () => {
    setupChecklistMock([
      {
        title: 'Meeting Minutes',
        description: 'Rolling 12-month minutes',
        deadline: null,
        documentId: 100,
        documentPostedAt: new Date('2026-01-01T00:00:00.000Z').toISOString(), // 2.5 months ago
        rollingWindow: { months: 12 },
        isApplicable: true,
        statuteReference: '§718.111(12)(g)(2)(e)',
      },
    ]);

    const result = await checkAndAlertOverdueItems(COMMUNITY_ID, 'system', NOW);
    expect(result.overdueCount).toBe(0);
    expect(sendNotificationMock).not.toHaveBeenCalled();
  });

  // Spam fix: Single digest per community
  it('sends single digest notification for multiple overdue items', async () => {
    setupChecklistMock([
      {
        title: 'Annual Budget',
        description: 'Budget posting',
        deadline: pastDate,
        documentId: null,
        documentPostedAt: null,
        rollingWindow: null,
        isApplicable: true,
        statuteReference: '§718.112(2)(f)',
      },
      {
        title: 'Financial Report',
        description: 'Annual report',
        deadline: pastDate,
        documentId: null,
        documentPostedAt: null,
        rollingWindow: null,
        isApplicable: true,
        statuteReference: '§718.111(13)',
      },
      {
        title: 'Insurance Policies',
        description: 'Current policies',
        deadline: pastDate,
        documentId: null,
        documentPostedAt: null,
        rollingWindow: null,
        isApplicable: true,
        statuteReference: '§718.111(11)',
      },
    ]);

    const result = await checkAndAlertOverdueItems(COMMUNITY_ID, 'system', NOW);
    expect(result.overdueCount).toBe(3);
    // Single digest — NOT 3 separate calls
    expect(sendNotificationMock).toHaveBeenCalledTimes(1);
  });

  // Digest event includes sourceId and sourceType for proper routing
  it('digest event includes sourceId and sourceType', async () => {
    setupChecklistMock([
      {
        title: 'Annual Budget',
        description: 'Budget posting',
        deadline: pastDate,
        documentId: null,
        documentPostedAt: null,
        rollingWindow: null,
        isApplicable: true,
        statuteReference: '§718.112(2)(f)',
      },
    ]);

    await checkAndAlertOverdueItems(COMMUNITY_ID, 'system', NOW);
    expect(sendNotificationMock).toHaveBeenCalledWith(
      COMMUNITY_ID,
      expect.objectContaining({
        type: 'compliance_alert',
        sourceType: 'compliance',
        sourceId: String(COMMUNITY_ID),
      }),
      'community_admins',
      'system',
    );
  });
});

describe('processComplianceAlerts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sendNotificationMock.mockResolvedValue(1);
  });

  function setupUnscopedMock(
    communityRows: Array<{
      id: number;
      communityType: string;
      timezone: string;
      unitCount?: number | null;
    }>,
    visitorRows: Array<Record<string, unknown>> = [],
  ) {
    // The real select returns `unit_count`; NULL (unknown size) unless a test says otherwise.
    const rows = communityRows.map((row) => ({ unitCount: null, ...row }));
    createUnscopedClientMock.mockReturnValue({
      select: vi.fn(() => ({
        from: vi.fn((table) => ({
          where: vi.fn().mockResolvedValue(
            table === tables.communities ? rows : visitorRows,
          ),
        })),
      })),
    });
  }

  it('iterates only condo/HOA communities, skips apartments', async () => {
    setupUnscopedMock([
      { id: 1, communityType: 'condo_718', timezone: 'America/New_York' },
      { id: 2, communityType: 'hoa_720', timezone: 'America/Chicago' },
      { id: 3, communityType: 'apartment', timezone: 'America/New_York' },
    ]);

    // Each compliance community returns 0 overdue items
    createScopedClientMock.mockReturnValue({
      query: vi.fn(async () => []),
    });

    const summary = await processComplianceAlerts(NOW);
    expect(summary.communitiesProcessed).toBe(2);
    expect(summary.errors).toBe(0);
    // Scoped client should be created for communities 1 and 2 only
    expect(createScopedClientMock).toHaveBeenCalledWith(1);
    expect(createScopedClientMock).toHaveBeenCalledWith(2);
    expect(createScopedClientMock).not.toHaveBeenCalledWith(3);
  });

  it('sends no overdue digest below the website rule’s size threshold', async () => {
    // A 12-unit condo and a 60-parcel HOA: §718.111(12)(g) / §720.303(4)'s
    // posting clock does not run, so an "overdue" email would be false.
    setupUnscopedMock([
      { id: 1, communityType: 'condo_718', timezone: 'America/New_York', unitCount: 12 },
      { id: 2, communityType: 'hoa_720', timezone: 'America/Chicago', unitCount: 60 },
      { id: 3, communityType: 'condo_718', timezone: 'America/New_York', unitCount: 40 },
    ]);
    createScopedClientMock.mockReturnValue({
      query: vi.fn(async () => [
        { id: 7, title: 'Bylaws', statuteReference: '§718.111(12)(g)(2)(b)', deadline: '2026-01-01T00:00:00.000Z', documentId: null, isApplicable: true },
      ]),
    });

    const summary = await processComplianceAlerts(NOW);
    expect(summary.communitiesProcessed).toBe(3);
    expect(createScopedClientMock).not.toHaveBeenCalledWith(1);
    expect(createScopedClientMock).not.toHaveBeenCalledWith(2);
    expect(createScopedClientMock).toHaveBeenCalledWith(3);
    expect(summary.totalOverdue).toBe(1);
  });

  it('limits processing to the requested community ids when provided', async () => {
    setupUnscopedMock([
      { id: 1, communityType: 'condo_718', timezone: 'America/New_York' },
      { id: 2, communityType: 'hoa_720', timezone: 'America/Chicago' },
      { id: 3, communityType: 'apartment', timezone: 'America/New_York' },
    ]);

    createScopedClientMock.mockReturnValue({
      query: vi.fn(async () => []),
    });

    const summary = await processComplianceAlerts(NOW, { communityIds: [2, 3] });
    expect(summary.communitiesProcessed).toBe(1);
    expect(createScopedClientMock).toHaveBeenCalledTimes(1);
    expect(createScopedClientMock).toHaveBeenCalledWith(2);
    expect(createScopedClientMock).not.toHaveBeenCalledWith(1);
    expect(createScopedClientMock).not.toHaveBeenCalledWith(3);
  });

  it('continues processing if one community throws', async () => {
    setupUnscopedMock([
      { id: 1, communityType: 'condo_718', timezone: 'America/New_York' },
      { id: 2, communityType: 'condo_718', timezone: 'America/New_York' },
    ]);

    let callCount = 0;
    createScopedClientMock.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return {
          query: vi.fn(async () => { throw new Error('DB connection failed'); }),
        };
      }
      return {
        query: vi.fn(async () => []),
      };
    });

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const summary = await processComplianceAlerts(NOW);
    expect(summary.communitiesProcessed).toBe(1);
    expect(summary.errors).toBe(1);
    expect(consoleSpy).toHaveBeenCalledTimes(1);
    consoleSpy.mockRestore();
  });

  it('aggregates totals across communities', async () => {
    setupUnscopedMock([
      { id: 1, communityType: 'condo_718', timezone: 'America/New_York' },
      { id: 2, communityType: 'hoa_720', timezone: 'America/Chicago' },
    ]);

    let callCount = 0;
    createScopedClientMock.mockImplementation(() => {
      callCount++;
      return {
        query: vi.fn(async () => {
          if (callCount === 1) {
            // Community 1: 3 overdue items
            return [
              { title: 'Budget', description: '', deadline: pastDate, documentId: null, documentPostedAt: null, rollingWindow: null, isApplicable: true, statuteReference: '§718.112(2)(f)' },
              { title: 'Report', description: '', deadline: pastDate, documentId: null, documentPostedAt: null, rollingWindow: null, isApplicable: true, statuteReference: '§718.111(13)' },
              { title: 'Insurance', description: '', deadline: pastDate, documentId: null, documentPostedAt: null, rollingWindow: null, isApplicable: true, statuteReference: '§718.111(11)' },
            ];
          }
          // Community 2: 2 overdue items
          return [
            { title: 'Covenants', description: '', deadline: pastDate, documentId: null, documentPostedAt: null, rollingWindow: null, isApplicable: true, statuteReference: '§720.303(4)' },
            { title: 'HOA Budget', description: '', deadline: pastDate, documentId: null, documentPostedAt: null, rollingWindow: null, isApplicable: true, statuteReference: '§720.303(6)' },
          ];
        }),
      };
    });

    const summary = await processComplianceAlerts(NOW);
    expect(summary.communitiesProcessed).toBe(2);
    expect(summary.totalOverdue).toBe(5);
    expect(summary.errors).toBe(0);
  });

  it('sends immediate visitor-expiry notifications for expiring passes', async () => {
    setupUnscopedMock(
      [{ id: 1, communityType: 'condo_718', timezone: 'America/New_York' }],
      [{
        communityId: 1,
        id: 77,
        visitorName: 'Casey Guest',
        guestType: 'recurring',
        hostUserId: 'resident-1',
        validUntil: new Date('2026-03-20T16:30:00.000Z'),
      }],
    );

    createScopedClientMock.mockReturnValue({
      query: vi.fn(async () => []),
    });

    const summary = await processComplianceAlerts(NOW);

    expect(summary.communitiesProcessed).toBe(1);
    expect(summary.totalExpiringVisitors).toBe(1);
    expect(summary.totalExpiryNotifications).toBe(1);
    expect(sendNotificationMock).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        // A resident notice, not a compliance alert: the host is a resident,
        // and the compliance page is closed to tenants.
        type: 'resident_notice',
        topic: 'visitor',
        title: 'Casey Guest visitor pass expires soon',
        severity: 'warning',
        recordId: '77',
      }),
      { type: 'specific_user', userId: 'resident-1' },
      undefined,
    );

    const event = sendNotificationMock.mock.calls[0]?.[1] as { topic: 'visitor'; recordId: string };
    expect(event).toBeDefined();
    expect('sourceId' in event).toBe(false);
    expect(residentNoticePath(event.topic, 1, event.recordId)).toBe('/dashboard/visitors?communityId=1');
  });

  it('applies community filtering to expiring visitor notifications', async () => {
    setupUnscopedMock(
      [
        { id: 1, communityType: 'condo_718', timezone: 'America/New_York' },
        { id: 2, communityType: 'hoa_720', timezone: 'America/Chicago' },
      ],
      [
        {
          communityId: 1,
          id: 77,
          visitorName: 'Casey Guest',
          guestType: 'recurring',
          hostUserId: 'resident-1',
          validUntil: new Date('2026-03-20T16:30:00.000Z'),
        },
        {
          communityId: 2,
          id: 88,
          visitorName: 'Robin Guest',
          guestType: 'permanent',
          hostUserId: 'resident-2',
          validUntil: new Date('2026-03-18T10:00:00.000Z'),
        },
      ],
    );

    createScopedClientMock.mockReturnValue({
      query: vi.fn(async () => []),
    });

    const summary = await processComplianceAlerts(NOW, { communityIds: [2] });

    expect(summary.communitiesProcessed).toBe(1);
    expect(summary.totalExpiringVisitors).toBe(1);
    expect(summary.totalExpiryNotifications).toBe(1);
    expect(sendNotificationMock).toHaveBeenCalledTimes(1);
    expect(sendNotificationMock).toHaveBeenCalledWith(
      2,
      expect.objectContaining({
        title: 'Robin Guest visitor pass expires soon',
      }),
      { type: 'specific_user', userId: 'resident-2' },
      undefined,
    );
  });
});
