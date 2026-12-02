/**
 * loadNextDeadline: the size-threshold short-circuit, read-failure behaviour and
 * read-only-ness. The REAL loadChecklistWithStatus runs; only its service reads
 * are mocked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  unitCountMock,
  listChecklistMock,
  linkedStatesMock,
  scoringMeetingsMock,
  meetingsMock,
  tryAutoCompleteMock,
} = vi.hoisted(() => ({
  unitCountMock: vi.fn(),
  listChecklistMock: vi.fn(),
  linkedStatesMock: vi.fn(),
  scoringMeetingsMock: vi.fn(),
  meetingsMock: vi.fn(),
  tryAutoCompleteMock: vi.fn(),
}));

const { deriveSpy } = vi.hoisted(() => ({ deriveSpy: vi.fn() }));
vi.mock('@/lib/compliance/derive-checklist-status', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/compliance/derive-checklist-status')>();
  deriveSpy.mockImplementation(actual.withDerivedStatus);
  return { ...actual, withDerivedStatus: deriveSpy };
});
vi.mock('@/lib/services/community-profile-service', () => ({ getCommunityUnitCount: unitCountMock }));
vi.mock('@/lib/services/compliance-service', () => ({ listComplianceChecklistItems: listChecklistMock }));
vi.mock('@/lib/services/documents-service', () => ({ getLinkedDocumentStatesByIds: linkedStatesMock }));
vi.mock('@/lib/services/meeting-service', () => ({
  listMeetingsForComplianceScoring: scoringMeetingsMock,
}));
vi.mock('@/lib/services/calendar-data-service', () => ({
  listCommunityCalendarMeetings: meetingsMock,
}));
vi.mock('@/lib/services/onboarding-checklist-service', () => ({
  tryAutoComplete: tryAutoCompleteMock,
}));

import { loadNextDeadline } from '../../src/lib/compliance/load-next-deadline';

const NOW = new Date('2026-12-01T15:00:00.000Z');
const args = { communityId: 1, communityType: 'condo_718' as const, timeZone: 'America/New_York', now: NOW };

beforeEach(() => {
  vi.clearAllMocks();
  listChecklistMock.mockResolvedValue([]);
  linkedStatesMock.mockResolvedValue(new Map());
  scoringMeetingsMock.mockResolvedValue([]);
  meetingsMock.mockResolvedValue([]);
});

describe('loadNextDeadline', () => {
  it('below the size threshold: applies false, and neither the checklist nor the meetings are read', async () => {
    unitCountMock.mockResolvedValue(10);
    expect(await loadNextDeadline(args)).toEqual({ applies: false, state: 'quiet', more: 0, item: null });
    expect(listChecklistMock).not.toHaveBeenCalled();
    expect(meetingsMock).not.toHaveBeenCalled();
  });

  it('at or above the threshold: reads both and applies is true', async () => {
    unitCountMock.mockResolvedValue(30);
    const res = await loadNextDeadline(args);
    expect(res.applies).toBe(true);
    expect(res.state).toBe('quiet'); // an empty checklist never reads as nothing_due
    expect(listChecklistMock).toHaveBeenCalledWith(1);
    const bounds = meetingsMock.mock.calls[0]![1];
    expect(bounds.startUtc).toBeInstanceOf(Date);
    expect(bounds.endUtcExclusive.getTime()).toBeGreaterThan(bounds.startUtc.getTime());
  });

  it('an unknown unit count runs the clock', async () => {
    unitCountMock.mockResolvedValue(null);
    expect((await loadNextDeadline(args)).applies).toBe(true);
  });

  it('one clock decides: the loader now is the one the rows are derived against', async () => {
    unitCountMock.mockResolvedValue(30);
    listChecklistMock.mockResolvedValue([
      { id: 1, templateKey: 'budget', title: 'Budget', documentId: null, isApplicable: true },
    ]);
    await loadNextDeadline(args);
    expect(deriveSpy).toHaveBeenCalled();
    for (const call of deriveSpy.mock.calls) expect(call[4]).toBe(NOW);
  });

  it('a meetings read failure throws, never nothing_due', async () => {
    unitCountMock.mockResolvedValue(30);
    meetingsMock.mockRejectedValue(new Error('boom'));
    await expect(loadNextDeadline(args)).rejects.toThrow('boom');
  });

  it('a checklist read failure throws', async () => {
    unitCountMock.mockResolvedValue(30);
    listChecklistMock.mockRejectedValue(new Error('boom'));
    await expect(loadNextDeadline(args)).rejects.toThrow('boom');
  });

  it('is read-only: it never completes an onboarding step, even with rows present', async () => {
    unitCountMock.mockResolvedValue(30);
    listChecklistMock.mockResolvedValue([
      { id: 1, templateKey: 'budget', title: 'Budget', documentId: null, isApplicable: true },
    ]);
    await loadNextDeadline(args);
    expect(tryAutoCompleteMock).not.toHaveBeenCalled();
  });
});
