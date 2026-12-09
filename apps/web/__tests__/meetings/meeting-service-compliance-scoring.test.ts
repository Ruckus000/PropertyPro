/**
 * `listMeetingsForComplianceScoring`: the meetings, their notice-rule flags,
 * and when each document was attached. The meeting-notice row's 7-day
 * documents rule reads the attachment times, so a loader that dropped them
 * would score every owner meeting's documents as on time.
 */
import { describe, expect, it, vi } from 'vitest';

const { selectFromMock } = vi.hoisted(() => ({ selectFromMock: vi.fn() }));

vi.mock('@propertypro/db', () => ({
  buildDocumentAccessFilter: vi.fn(),
  communities: {},
  documents: {},
  meetingDocuments: { meetingId: 'md.meeting_id', attachedAt: 'md.attached_at' },
  meetings: {
    id: 'meetings.id',
    title: 'meetings.title',
    meetingType: 'meetings.meeting_type',
    startsAt: 'meetings.starts_at',
    noticePostedAt: 'meetings.notice_posted_at',
    minutesApprovedAt: 'meetings.minutes_approved_at',
    minutesDocumentId: 'meetings.minutes_document_id',
    considersSpecialAssessment: 'meetings.considers_special_assessment',
    considersUseRuleChange: 'meetings.considers_use_rule_change',
  },
  createScopedClient: () => ({ selectFrom: selectFromMock }),
}));
vi.mock('@propertypro/db/filters', () => ({
  and: (...c: unknown[]) => ({ __and: c }),
  asc: (c: unknown) => ({ __asc: c }),
  eq: vi.fn(),
  gte: (c: unknown, v: unknown) => ({ __gte: [c, v] }),
  inArray: (c: unknown, v: unknown) => ({ __inArray: [c, v] }),
  isNotNull: vi.fn(),
  isNull: vi.fn(),
  lt: vi.fn(),
}));

import { listMeetingsForComplianceScoring } from '@/lib/services/meeting-service';

const meetingRow = (id: number) => ({
  id,
  title: `Meeting ${id}`,
  meetingType: 'annual',
  startsAt: new Date('2026-11-10T23:00:00.000Z'),
  noticePostedAt: null,
  minutesApprovedAt: null,
  minutesDocumentId: null,
  considersSpecialAssessment: id === 1,
  considersUseRuleChange: false,
});

describe('listMeetingsForComplianceScoring', () => {
  it('selects the flags and attaches each meeting its own attachment times', async () => {
    const a = new Date('2026-11-01T12:00:00.000Z');
    const b = new Date('2026-11-08T12:00:00.000Z');
    selectFromMock.mockReset();
    selectFromMock
      .mockReturnValueOnce({ orderBy: async () => [meetingRow(1), meetingRow(2)] })
      .mockReturnValueOnce(Promise.resolve([
        { meetingId: 1, attachedAt: a },
        { meetingId: 1, attachedAt: b },
      ]));

    const rows = await listMeetingsForComplianceScoring(7, new Date('2025-11-01T00:00:00.000Z'));

    const [, columns] = selectFromMock.mock.calls[0]!;
    expect(columns).toMatchObject({
      considersSpecialAssessment: 'meetings.considers_special_assessment',
      considersUseRuleChange: 'meetings.considers_use_rule_change',
    });
    const [, , where] = selectFromMock.mock.calls[1]!;
    expect(where).toEqual({ __inArray: ['md.meeting_id', [1, 2]] });
    expect(rows.map((row) => [row.id, row.considersSpecialAssessment, row.documentsAttachedAt])).toEqual([
      [1, true, [a, b]],
      [2, false, []],
    ]);
  });

  it('does not query attachments when there are no meetings', async () => {
    selectFromMock.mockReset();
    selectFromMock.mockReturnValueOnce({ orderBy: async () => [] });
    expect(await listMeetingsForComplianceScoring(7, new Date())).toEqual([]);
    expect(selectFromMock).toHaveBeenCalledTimes(1);
  });
});
