/**
 * Direct election links must explain the attorney-review gate without weakening
 * the API gate. The page is deliberately a read-only friendly state; routes
 * still enforce requireElectionsEnabled for every election operation.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  getEffectiveFeaturesForPageMock,
  requirePageAuthenticatedUserIdMock,
  requirePageCommunityMembershipMock,
  requirePermissionMock,
  boardElectionsPanelMock,
  boardElectionsPendingMock,
  redirectMock,
} = vi.hoisted(() => ({
  getEffectiveFeaturesForPageMock: vi.fn(),
  requirePageAuthenticatedUserIdMock: vi.fn(),
  requirePageCommunityMembershipMock: vi.fn(),
  requirePermissionMock: vi.fn(),
  boardElectionsPanelMock: vi.fn(() => null),
  boardElectionsPendingMock: vi.fn(() => null),
  redirectMock: vi.fn(),
}));

vi.mock('@/lib/middleware/plan-guard', () => ({
  getEffectiveFeaturesForPage: getEffectiveFeaturesForPageMock,
}));

vi.mock('@/lib/request/page-auth-context', () => ({
  requirePageAuthenticatedUserId: requirePageAuthenticatedUserIdMock,
}));

vi.mock('@/lib/request/page-community-context', () => ({
  requirePageCommunityMembership: requirePageCommunityMembershipMock,
}));

// Real canActAsBoard: the page must pass exactly the API's board predicate.
vi.mock('@/lib/db/access-control', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/access-control')>()),
  requirePermission: requirePermissionMock,
}));

vi.mock('@/components/board/board-elections-panel', () => ({
  BoardElectionsPanel: boardElectionsPanelMock,
}));

vi.mock('@/components/board/board-elections-pending', () => ({
  BoardElectionsPending: boardElectionsPendingMock,
}));

vi.mock('next/navigation', () => ({
  redirect: redirectMock,
}));

import BoardElectionsPage from '../../../src/app/(authenticated)/communities/[id]/board/elections/page';

describe('BoardElectionsPage', () => {
  const membership = {
    userId: 'user-1',
    communityId: 42,
    communityType: 'condo_718',
    electionsAttorneyReviewed: false,
    isAdmin: true,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    requirePageAuthenticatedUserIdMock.mockResolvedValue('user-1');
    requirePageCommunityMembershipMock.mockResolvedValue(membership);
    getEffectiveFeaturesForPageMock.mockResolvedValue({ hasVoting: true });
  });

  // The explanation's words and the "Go to polls" href are now painted by
  // BoardElectionsPending, so they are asserted in
  // __tests__/board/board-pages.test.tsx; here the page must hand that
  // component the right community and never reach the elections panel.
  it('shows the attorney-review state for a community whose review is incomplete', async () => {
    const page = await BoardElectionsPage({ params: Promise.resolve({ id: '42' }) });

    expect(page.type).toBe(boardElectionsPendingMock);
    expect(page.props).toEqual({ communityId: 42 });
    expect(requirePermissionMock).not.toHaveBeenCalled();
    expect(boardElectionsPanelMock).not.toHaveBeenCalled();
  });

  it('redirects a non-voting community to the available Board polls page', async () => {
    const redirectSignal = new Error('NEXT_REDIRECT');
    getEffectiveFeaturesForPageMock.mockResolvedValue({ hasVoting: false });
    requirePageCommunityMembershipMock.mockResolvedValue({
      ...membership,
      communityType: 'apartment',
    });
    redirectMock.mockImplementation(() => {
      throw redirectSignal;
    });

    await expect(BoardElectionsPage({ params: Promise.resolve({ id: '42' }) })).rejects.toBe(
      redirectSignal,
    );
    expect(redirectMock).toHaveBeenCalledWith('/communities/42/board/polls');
    expect(requirePermissionMock).not.toHaveBeenCalled();
    expect(boardElectionsPanelMock).not.toHaveBeenCalled();
  });

  it('reads features for the plan, not just the community type', async () => {
    // A condo on Essentials: hasVoting by type, but not by plan. The API 403s
    // (requireElectionsEnabled), so the page must not offer elections either.
    const redirectSignal = new Error('NEXT_REDIRECT');
    getEffectiveFeaturesForPageMock.mockResolvedValue({ hasVoting: false });
    redirectMock.mockImplementation(() => {
      throw redirectSignal;
    });

    await expect(BoardElectionsPage({ params: Promise.resolve({ id: '42' }) })).rejects.toBe(
      redirectSignal,
    );
    expect(getEffectiveFeaturesForPageMock).toHaveBeenCalledWith(42, 'condo_718');
    expect(redirectMock).toHaveBeenCalledWith('/communities/42/board/polls');
  });

  it('keeps the existing election panel and permission gate once attorney review is complete', async () => {
    requirePageCommunityMembershipMock.mockResolvedValue({
      ...membership,
      electionsAttorneyReviewed: true,
    });

    const page = await BoardElectionsPage({ params: Promise.resolve({ id: '42' }) });

    expect(requirePermissionMock).toHaveBeenCalledWith(
      expect.objectContaining({ communityId: 42 }),
      'elections',
      'read',
    );
    expect(page.type).toBe(boardElectionsPanelMock);
    expect(page.props).toMatchObject({ communityId: 42, isAdmin: true, canAdminister: true, userId: 'user-1' });
  });

  it('lets a resident with a board seat run elections, but not revoke others’ proxies', async () => {
    // ADR-006 §2a: requireElectionsAdminRole admits board seats, so the page
    // offers the admin controls (canAdminister); proxy revoke stays on isAdmin.
    requirePageCommunityMembershipMock.mockResolvedValue({
      ...membership,
      role: 'resident',
      isAdmin: false,
      designation: 'board_member',
      electionsAttorneyReviewed: true,
    });

    const page = await BoardElectionsPage({ params: Promise.resolve({ id: '42' }) });

    expect(page.props).toMatchObject({ isAdmin: false, canAdminister: true });
  });
});
