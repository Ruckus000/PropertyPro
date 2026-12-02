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
  meeting,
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
  { name: 'missed notice row', communityType: 'condo_718', meetings: [], checklist: [row('718_meeting_notices', { id: 10, deadlineDays: -40 })] },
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

const seen = new Set<string>();

describe('findNextStatutoryDeadline agrees with the dashboard and Compliance page', () => {
  for (const scenario of scenarios) {
    it(scenario.name, () => {
      const result = findNextStatutoryDeadline({ ...scenario, now: NOW });
      if (result.state !== 'item') return;
      const item: NextDeadlineItem = result.item;
      seen.add(item.state);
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
