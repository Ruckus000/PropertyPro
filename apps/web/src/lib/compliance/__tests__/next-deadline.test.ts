import { describe, expect, it } from 'vitest';
import { findNextStatutoryDeadline } from '../next-deadline';
import {
  boardMeetingInHours,
  missedNoticeRow,
  ownerMeetingWithPostBy,
  DAY_MS,
  inDays,
  meeting,
  NOW,
  row,
  rowAtMs,
  type MeetingFixture,
} from './next-deadline-fixtures';
import type { ChecklistItemData } from '@/components/compliance/compliance-checklist-item';

const find = (
  checklist: ChecklistItemData[],
  meetings: MeetingFixture[] = [],
  communityType: 'condo_718' | 'hoa_720' | 'apartment' = 'condo_718',
) => findNextStatutoryDeadline({ checklist, meetings, communityType, now: NOW });

const QUIET = { state: 'quiet', more: 0, item: null };
const NOTHING = { state: 'nothing_due', more: 0, item: null };

describe('fixtures are the real derived shape', () => {
  it('produces the clock states the rule reads', () => {
    expect(row('718_bylaws', { id: 1, deadlineDays: -3 }).clock?.state).toBe('overdue');
    expect(row('718_bylaws', { id: 1, deadlineDays: 3 }).clock?.state).toBe('open');
    expect(row('718_budget', { id: 1, doc: { postedDays: -800, receivedDays: -800 } }).clock?.state).toBe('out_of_window');
    expect(row('718_bylaws', { id: 1, doc: { postedDays: -20, receivedDays: -60 } })).toMatchObject({
      status: 'overdue',
      clock: { state: 'met_late' },
    });
  });
});

describe('findNextStatutoryDeadline', () => {
  it('names the oldest overdue record first', () => {
    const result = find([
      row('718_a', { id: 1, deadlineDays: -2, title: 'Newer miss' }),
      row('718_b', { id: 2, deadlineDays: -9, title: 'Oldest miss' }),
    ]);
    expect(result).toEqual({
      state: 'item',
      more: 1,
      item: { kind: 'record', id: 2, title: 'Oldest miss', state: 'overdue', dueAt: inDays(-9).toISOString() },
    });
  });

  it('puts a meeting past its post-by ahead of a later overdue record', () => {
    const result = find(
      [row('718_a', { id: 1, deadlineDays: -1 })],
      [ownerMeetingWithPostBy(5, -5)],
    );
    expect(result.item).toMatchObject({
      kind: 'meeting_notice',
      id: 5,
      title: 'Post notice for Meeting 5',
      state: 'overdue',
      dueAt: inDays(-5).toISOString(),
    });
    expect(result.more).toBe(1);
  });

  // Recorded, not owed (owner decision 2026-12-08): nothing is left to do on it.
  it('does not offer a record posted late (status overdue, clock met_late) and says nothing is due', () => {
    const late = row('718_a', { id: 1, doc: { receivedDays: -60, postedDays: -20 } });
    expect(late.status).toBe('overdue');
    expect(find([late])).toEqual(NOTHING);
  });

  it('gives owed_now with no date for a yearly record over a year old', () => {
    const result = find([row('718_budget', { id: 1, title: 'Budget', doc: { receivedDays: -800, postedDays: -800 } })]);
    expect(result).toEqual({
      state: 'item',
      more: 0,
      item: { kind: 'record', id: 1, title: 'Budget', state: 'owed_now', dueAt: null },
    });
  });

  it('gives owed_now with no date for a rolling-window record older than its window', () => {
    const rolling = row('718_rolling', { id: 2, title: 'Rolling', rollingMonths: 12, doc: { postedDays: -500 } });
    expect(rolling.clock?.state).toBe('out_of_window');
    expect(find([rolling]).item).toEqual({
      kind: 'record',
      id: 2,
      title: 'Rolling',
      state: 'owed_now',
      dueAt: null,
    });
  });

  it('counts a deadline at exactly 7 days as due', () => {
    const result = find([rowAtMs('718_a', 1, 7 * DAY_MS)]);
    expect(result.item).toMatchObject({ state: 'due', id: 1 });
  });

  it('does not count a deadline at 7 days plus 1 ms, and says nothing due', () => {
    expect(find([rowAtMs('718_a', 1, 7 * DAY_MS + 1)])).toEqual(NOTHING);
  });

  it('lets overdue hide due', () => {
    const result = find([
      row('718_a', { id: 1, deadlineDays: 2 }),
      row('718_b', { id: 2, deadlineDays: -1 }),
    ]);
    expect(result.item).toMatchObject({ id: 2, state: 'overdue' });
    expect(result.more).toBe(0);
  });

  it('gives quiet for an HOA product_default row that is overdue', () => {
    const hoa = row('720_budget', { id: 1, deadlineDays: -4 });
    expect(hoa.clock).toMatchObject({ state: 'overdue', basis: 'product_default' });
    expect(find([hoa], [], 'hoa_720')).toEqual(QUIET);
  });

  it('names an HOA meeting notice that is due, whatever its records say', () => {
    const result = find(
      [row('720_budget', { id: 1, deadlineDays: -4 })],
      [meeting({ id: 9, meetingType: 'annual', startsAt: inDays(20) })],
      'hoa_720',
    );
    expect(result.item).toMatchObject({
      kind: 'meeting_notice',
      id: 9,
      state: 'due',
      dueAt: inDays(6).toISOString(),
    });
  });

  it('gives quiet for a missed meeting-notice checklist row', () => {
    const missed = missedNoticeRow(1);
    expect(missed).toMatchObject({ status: 'overdue', clock: { state: 'overdue', basis: 'statute' } });
    expect(find([missed])).toEqual(QUIET);
  });

  it('ignores a meeting that has already started with no notice', () => {
    const started = meeting({ id: 3, startsAt: inDays(-1) });
    const satisfied = row('718_a', { id: 1, doc: { receivedDays: -2, postedDays: -1 } });
    expect(find([satisfied], [started])).toEqual(NOTHING);
    // with the notice row in the list the real outcome is quiet, never an item
    expect(find([satisfied, missedNoticeRow(2)], [started])).toEqual(QUIET);
  });

  it('ignores a meeting whose notice is posted', () => {
    const posted = meeting({ id: 3, startsAt: inDays(1), noticePostedAt: inDays(-3) });
    expect(find([row('718_a', { id: 1, doc: { receivedDays: -2, postedDays: -1 } })], [posted])).toEqual(NOTHING);
  });

  it('names a board meeting starting in 24 hours with no notice as overdue, condo and HOA', () => {
    for (const type of ['condo_718', 'hoa_720'] as const) {
      const result = find([], [boardMeetingInHours(4, 24)], type);
      expect(result.item).toMatchObject({
        kind: 'meeting_notice',
        id: 4,
        state: 'overdue',
        dueAt: new Date(NOW.getTime() - 24 * 3_600_000).toISOString(),
      });
    }
  });

  it('counts a notice exactly at its post-by as due, one millisecond later as overdue', () => {
    const atPostBy = find([], [boardMeetingInHours(4, 48)]);
    expect(atPostBy.item).toMatchObject({ id: 4, state: 'due' });
    const after = findNextStatutoryDeadline({
      checklist: [],
      meetings: [boardMeetingInHours(4, 48)],
      communityType: 'condo_718',
      now: new Date(NOW.getTime() + 1),
    });
    expect(after.item).toMatchObject({ id: 4, state: 'overdue' });
  });

  it('gives quiet when an HOA checklist was just generated and every record is missing', () => {
    // Product-default clocks 20 days out, and the notice row has no clock at all.
    const rows = [
      row('720_governing_docs', { id: 1, deadlineDays: 20 }),
      row('720_budget', { id: 2, deadlineDays: 20 }),
      row('720_meeting_notices', { id: 3 }),
    ];
    expect(rows[2]!.clock?.state).toBe('no_clock');
    expect(find(rows, [], 'hoa_720')).toEqual(QUIET);
  });

  it('gives quiet for an HOA record missing on a product-default clock 20 days out, with nothing else unsettled', () => {
    const missing = row('720_governing_docs', { id: 1, deadlineDays: 20 });
    expect(missing).toMatchObject({ status: 'unsatisfied', clock: { state: 'open', basis: 'product_default' } });
    const posted = row('720_budget', { id: 2, doc: { receivedDays: -5, postedDays: -4 } });
    // Not unsatisfied, so it cannot be what quiets the result.
    const notices = row('720_meeting_notices', { id: 3, applicable: false });
    expect(notices.status).toBe('not_applicable');
    expect(find([missing, posted, notices], [], 'hoa_720')).toEqual(QUIET);
  });

  it.each(['718_sirs', '718_inspection_reports', '718_video_recordings', '718_bids', '718_monthly_statements', '720_monthly_statements'])(
    'gives quiet when %s is applicable and missing with no clock, everything else posted',
    (key) => {
      const missing = row(key, { id: 1 });
      expect(missing).toMatchObject({ status: 'unsatisfied', clock: { state: 'no_clock' } });
      const posted = row('718_bylaws', { id: 2, doc: { receivedDays: -5, postedDays: -4 } });
      expect(find([missing, posted], [], key.startsWith('720') ? 'hoa_720' : 'condo_718')).toEqual(QUIET);
    },
  );

  it('gives quiet for a meeting-notices row with no clock, everything else posted', () => {
    const notices = row('718_meeting_notices', { id: 1 });
    expect(notices.clock?.state).toBe('no_clock');
    const posted = row('718_bylaws', { id: 2, doc: { receivedDays: -5, postedDays: -4 } });
    expect(find([notices, posted])).toEqual(QUIET);
  });

  it('gives quiet for a board action with no date', () => {
    const action = row('718_affidavits', { id: 1 });
    expect(action).toMatchObject({ status: 'unsatisfied', clock: { state: 'no_clock' } });
    expect(find([action])).toEqual(QUIET);
  });

  it('gives quiet for an empty checklist', () => {
    expect(find([])).toEqual(QUIET);
  });

  it('gives nothing_due when every row is satisfied', () => {
    expect(
      find([
        row('718_a', { id: 1, doc: { receivedDays: -5, postedDays: -4 } }),
        row('718_b', { id: 2, doc: { receivedDays: -5, postedDays: -4 } }),
      ]),
    ).toEqual(NOTHING);
  });

  it('gives nothing_due for a deadline 8 days out and nothing else', () => {
    expect(find([row('718_a', { id: 1, deadlineDays: 8 })])).toEqual(NOTHING);
  });

  it('ignores a not-applicable row', () => {
    const na = row('718_a', { id: 1, deadlineDays: -10, applicable: false });
    expect(na.status).toBe('not_applicable');
    expect(find([na, row('718_b', { id: 2, doc: { receivedDays: -5, postedDays: -4 } })])).toEqual(NOTHING);
  });

  it('counts twenty ties as more: 19 and names the first by title, then id', () => {
    const rows = Array.from({ length: 20 }, (_, i) => {
      const n = 20 - i; // ids descend while titles ascend with n
      return row('718_a', { id: 100 + i, deadlineDays: -3, title: `Record ${String(n).padStart(2, '0')}` });
    });
    const result = find(rows);
    expect(result.more).toBe(19);
    expect(result.item).toMatchObject({ title: 'Record 01', id: 119 });
  });

  it('breaks an equal title by id', () => {
    const result = find([
      row('718_a', { id: 8, deadlineDays: -3, title: 'Same' }),
      row('718_b', { id: 3, deadlineDays: -3, title: 'Same' }),
    ]);
    expect(result.item).toMatchObject({ id: 3 });
  });

  it('does not mutate its inputs', () => {
    const checklist = [row('718_a', { id: 1, deadlineDays: -3 }), row('718_b', { id: 2, deadlineDays: -9 })];
    const meetings = [ownerMeetingWithPostBy(5, -5), ownerMeetingWithPostBy(4, 3)];
    const before = JSON.stringify({ checklist, meetings });
    find(checklist, meetings);
    expect(JSON.stringify({ checklist, meetings })).toBe(before);
  });
});
