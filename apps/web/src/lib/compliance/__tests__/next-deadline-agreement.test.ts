/**
 * Whatever findNextStatutoryDeadline returns must also be in the dashboard's
 * attention queue (for a manager and for a board owner), a record must satisfy
 * `needsAttention`, and an overdue record's `status` is overdue.
 */
import { describe, expect, it } from 'vitest';
import type { ChecklistItemData } from '@/components/compliance/compliance-checklist-item';
import { buildAttentionQueue } from '@/lib/dashboard/attention-queue';
import { needsAttention } from '@/lib/utils/compliance-calculator';
import { findNextStatutoryDeadline, type NextDeadlineItem } from '../next-deadline';
import {
  ownerMeetingWithPostBy,
  inDays,
  boardMeetingInHours,
  meeting,
  missedNoticeRow,
  NOW,
  row,
  rowAtMs,
  DAY_MS,
  type MeetingFixture,
} from './next-deadline-fixtures';

interface Scenario {
  name: string;
  checklist: ChecklistItemData[];
  meetings: MeetingFixture[];
  communityType: 'condo_718' | 'hoa_720';
}

const scenarios: Scenario[] = [
  { name: 'overdue record', communityType: 'condo_718', meetings: [], checklist: [row('718_a', { id: 1, deadlineDays: -4 })] },
  {
    name: 'overdue meeting notice',
    communityType: 'condo_718',
    meetings: [ownerMeetingWithPostBy(2, -3)],
    checklist: [row('718_a', { id: 1, deadlineDays: 20 })],
  },
  {
    name: 'yearly record owed',
    communityType: 'condo_718',
    meetings: [],
    checklist: [row('718_budget', { id: 3, doc: { receivedDays: -800, postedDays: -800 } })],
  },
  {
    name: 'rolling record owed',
    communityType: 'condo_718',
    meetings: [],
    checklist: [row('718_rolling', { id: 4, rollingMonths: 12, doc: { postedDays: -500 } })],
  },
  { name: 'record due in 7 days', communityType: 'condo_718', meetings: [], checklist: [rowAtMs('718_a', 5, 7 * DAY_MS)] },
  { name: 'record due in 36 hours', communityType: 'condo_718', meetings: [], checklist: [rowAtMs('718_a', 6, 36 * 3_600_000)] },
  {
    name: 'HOA notice due',
    communityType: 'hoa_720',
    meetings: [meeting({ id: 7, meetingType: 'annual', startsAt: inDays(18) })],
    checklist: [row('720_budget', { id: 8, deadlineDays: -4 })],
  },
  { name: 'posted late', communityType: 'condo_718', meetings: [], checklist: [row('718_a', { id: 9, doc: { receivedDays: -60, postedDays: -20 } })] },
  { name: 'missed notice row', communityType: 'condo_718', meetings: [], checklist: [missedNoticeRow(10)] },
  {
    name: 'condo board meeting in 24 hours, no notice',
    communityType: 'condo_718',
    meetings: [boardMeetingInHours(12, 24)],
    checklist: [row('718_a', { id: 1, doc: { receivedDays: -3, postedDays: -2 } })],
  },
  {
    name: 'HOA board meeting in 24 hours, no notice',
    communityType: 'hoa_720',
    meetings: [boardMeetingInHours(13, 24)],
    checklist: [row('720_a', { id: 1, doc: { receivedDays: -3, postedDays: -2 } })],
  },
  {
    name: 'HOA fresh checklist, every record missing',
    communityType: 'hoa_720',
    meetings: [],
    checklist: [
      row('720_governing_docs', { id: 14, deadlineDays: 20 }),
      row('720_meeting_notices', { id: 15 }),
    ],
  },
  {
    name: 'HOA record missing on a product-default clock, notices not applicable',
    communityType: 'hoa_720',
    meetings: [],
    checklist: [
      row('720_governing_docs', { id: 19, deadlineDays: 20 }),
      row('720_budget', { id: 20, doc: { receivedDays: -5, postedDays: -4 } }),
      row('720_meeting_notices', { id: 21, applicable: false }),
    ],
  },
  {
    name: 'SIRS missing, everything else posted',
    communityType: 'condo_718',
    meetings: [],
    checklist: [row('718_sirs', { id: 16 }), row('718_a', { id: 17, doc: { receivedDays: -3, postedDays: -2 } })],
  },
  {
    name: 'record 8 days out',
    communityType: 'condo_718',
    meetings: [],
    checklist: [row('718_a', { id: 18, deadlineDays: 8 })],
  },
  { name: 'all satisfied', communityType: 'condo_718', meetings: [], checklist: [row('718_a', { id: 11, doc: { receivedDays: -3, postedDays: -2 } })] },
  { name: 'empty', communityType: 'condo_718', meetings: [], checklist: [] },
];

function queueIds(s: Scenario, audience: 'manager' | 'board') {
  return buildAttentionQueue({
    audience,
    communityId: 7,
    communityType: s.communityType,
    designation: audience === 'board' ? 'board_member' : null,
    checklist: s.checklist,
    meetings30d: s.meetings.map((m) => ({ ...m, endsAt: null, location: 'Clubhouse' })),
    hearings: null,
    now: NOW,
    timeZone: 'America/New_York',
  });
}

describe('findNextStatutoryDeadline agrees with the dashboard and Compliance page', () => {
  for (const scenario of scenarios) {
    it(scenario.name, () => {
      const result = findNextStatutoryDeadline({ ...scenario, now: NOW });

      if (result.state === 'item') {
        const item: NextDeadlineItem = result.item;
        const queueId = item.kind === 'record' ? `compliance:${item.id}` : `meeting_notice:${item.id}`;
        for (const audience of ['manager', 'board'] as const) {
          const hit = queueIds(scenario, audience).find((q) => q.id === queueId);
          expect(hit, `${audience} queue holds ${queueId}`).toBeDefined();
          expect(hit?.title).toBe(item.title);
        }
        if (item.kind === 'record') {
          const source = scenario.checklist.find((c) => c.id === item.id)!;
          expect(needsAttention(source, NOW)).toBe(true);
          if (item.state === 'overdue') expect(source.status).toBe('overdue');
        }
        return;
      }

      if (result.state === 'nothing_due') {
        // The converse: the bar says "Nothing due" only when the dashboard
        // would hold nothing owed either.
        const queue = queueIds(scenario, 'manager');
        expect(queue.filter((q) => q.kind === 'compliance')).toEqual([]);
        expect(
          queue.filter((q) => q.kind === 'meeting_notice' && (q.tier === 'critical' || q.tier === 'urgent')),
        ).toEqual([]);
        expect(scenario.checklist.some((c) => needsAttention(c, NOW))).toBe(false);
        return;
      }

      // quiet: something is unsettled, or there is nothing to judge.
      const unsettled = scenario.checklist.some(
        (c) =>
          needsAttention(c, NOW) ||
          !(
            c.status === 'not_applicable' ||
            c.status === 'satisfied' ||
            (c.clock?.basis === 'statute' && c.clock.state === 'open')
          ),
      );
      expect(unsettled || scenario.checklist.length === 0).toBe(true);
    });
  }

  it('the fixture set produces at least one of each item state', () => {
    const states = new Set(
      scenarios.flatMap((s) => {
        const r = findNextStatutoryDeadline({ ...s, now: NOW });
        return r.state === 'item' ? [r.item.state] : [];
      }),
    );
    expect([...states].sort()).toEqual(['due', 'overdue', 'owed_now']);
    // and the other two answers
    const answers = new Set(scenarios.map((s) => findNextStatutoryDeadline({ ...s, now: NOW }).state));
    expect([...answers].sort()).toEqual(['item', 'nothing_due', 'quiet']);
    // and both kinds
    const kinds = new Set(
      scenarios.flatMap((s) => {
        const r = findNextStatutoryDeadline({ ...s, now: NOW });
        return r.state === 'item' ? [r.item.kind] : [];
      }),
    );
    expect([...kinds].sort()).toEqual(['meeting_notice', 'record']);
  });
});

describe('findNextStatutoryDeadline — apartment community', () => {
  it('names no meeting notice for an apartment, where a condo names an overdue one', () => {
    const meetings = [ownerMeetingWithPostBy(2, -3)];
    const args = { checklist: [], meetings, now: NOW };
    expect(findNextStatutoryDeadline({ ...args, communityType: 'condo_718' }).item?.kind).toBe('meeting_notice');
    expect(findNextStatutoryDeadline({ ...args, communityType: 'apartment' }).item).toBeNull();
  });
});
