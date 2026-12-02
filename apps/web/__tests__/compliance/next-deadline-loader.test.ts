/** loadNextDeadline: the size-threshold short-circuit and read-failure behaviour. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { unitCountMock, checklistMock, meetingsMock } = vi.hoisted(() => ({
  unitCountMock: vi.fn(),
  checklistMock: vi.fn(),
  meetingsMock: vi.fn(),
}));

// The dashboard module (home of the meeting window) imports db-backed modules
// at load; none is called here.
vi.mock('@propertypro/db', () => ({ createScopedClient: vi.fn() }));
vi.mock('@/lib/middleware/read-entitlement-guard', () => ({ requireEntitledForAdminRead: vi.fn() }));
vi.mock('@/lib/dashboard/dashboard-queries', () => ({ listDashboardUpcomingHearings: vi.fn() }));
vi.mock('@/lib/violations/common', () => ({ getViolationReadUnitIds: vi.fn() }));
vi.mock('@/lib/services/community-profile-service', () => ({ getCommunityUnitCount: unitCountMock }));
vi.mock('@/lib/compliance/load-checklist-with-status', () => ({
  loadChecklistWithStatus: checklistMock,
}));
vi.mock('@/lib/services/calendar-data-service', () => ({
  listCommunityCalendarMeetings: meetingsMock,
}));

import { loadNextDeadline } from '../../src/lib/compliance/load-next-deadline';

const NOW = new Date('2026-12-01T15:00:00.000Z');
const args = { communityId: 1, communityType: 'condo_718' as const, timeZone: 'America/New_York', now: NOW };

beforeEach(() => {
  vi.clearAllMocks();
  checklistMock.mockResolvedValue([]);
  meetingsMock.mockResolvedValue([]);
});

describe('loadNextDeadline', () => {
  it('below the size threshold: applies false, and neither the checklist nor the meetings are read', async () => {
    unitCountMock.mockResolvedValue(10);
    expect(await loadNextDeadline(args)).toEqual({ applies: false, state: 'quiet', more: 0, item: null });
    expect(checklistMock).not.toHaveBeenCalled();
    expect(meetingsMock).not.toHaveBeenCalled();
  });

  it('at or above the threshold: reads both and applies is true', async () => {
    unitCountMock.mockResolvedValue(30);
    const res = await loadNextDeadline(args);
    expect(res.applies).toBe(true);
    expect(res.state).toBe('quiet'); // an empty checklist never reads as nothing_due
    expect(checklistMock).toHaveBeenCalledWith(1, 'condo_718');
    const bounds = meetingsMock.mock.calls[0]![1];
    expect(bounds.startUtc).toBeInstanceOf(Date);
    expect(bounds.endUtcExclusive.getTime()).toBeGreaterThan(bounds.startUtc.getTime());
  });

  it('an unknown unit count runs the clock', async () => {
    unitCountMock.mockResolvedValue(null);
    expect((await loadNextDeadline(args)).applies).toBe(true);
  });

  it('a meetings read failure throws, never nothing_due', async () => {
    unitCountMock.mockResolvedValue(30);
    meetingsMock.mockRejectedValue(new Error('boom'));
    await expect(loadNextDeadline(args)).rejects.toThrow('boom');
  });

  it('a checklist read failure throws', async () => {
    unitCountMock.mockResolvedValue(30);
    checklistMock.mockRejectedValue(new Error('boom'));
    await expect(loadNextDeadline(args)).rejects.toThrow('boom');
  });
});
