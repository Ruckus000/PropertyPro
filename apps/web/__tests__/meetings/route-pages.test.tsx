/**
 * The three meeting routes that are not list pages: /meetings sends a caller
 * with no community to the picker, and the minutes author page renders the
 * focus wrappers with the meeting id.
 */
import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { redirectMock, ctxMock } = vi.hoisted(() => ({
  redirectMock: vi.fn(),
  ctxMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({ redirect: redirectMock }));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('@/lib/tenant/resolve-community-context', () => ({ resolvePageCommunityContext: ctxMock }));
vi.mock('@/lib/request/page-auth-context', () => ({
  requirePageAuthenticatedUserId: vi.fn(async () => 'u1'),
}));
vi.mock('@/lib/request/page-community-context', () => ({
  requirePageCommunityMembership: vi.fn(async () => ({ role: 'property_manager' })),
}));
vi.mock('@/lib/db/access-control', () => ({ requirePermission: vi.fn() }));
vi.mock('@/components/documents/author/author-pages', () => ({
  AuthorMessagePage: (p: unknown) => ({ type: 'AuthorMessagePage', props: p }),
  AuthorNewPage: (p: unknown) => ({ type: 'AuthorNewPage', props: p }),
}));

vi.mock('@/lib/tenant/community-resolution', () => ({ toUrlSearchParams: () => new URLSearchParams() }));

import MeetingsRedirectPage from '../../src/app/(authenticated)/meetings/page';
import AuthorMeetingMinutesPage from '../../src/app/(authenticated)/communities/[id]/meetings/[meetingId]/minutes/author/page';
import { AuthorMessagePage, AuthorNewPage } from '@/components/documents/author/author-pages';
import { requirePageAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership } from '@/lib/request/page-community-context';
import { requirePermission } from '@/lib/db/access-control';

describe('/meetings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Next's redirect() throws; the mock must too, or the page falls through.
    redirectMock.mockImplementation((url: string) => {
      throw new Error(`NEXT_REDIRECT ${url}`);
    });
  });

  it('sends a caller with no community to the picker', async () => {
    ctxMock.mockReturnValue({ communityId: null });
    await expect(MeetingsRedirectPage({ searchParams: Promise.resolve({}) })).rejects.toThrow('NEXT_REDIRECT');
    expect(redirectMock).toHaveBeenCalledWith('/select-community');
  });

  it('opens the community meetings otherwise', async () => {
    ctxMock.mockReturnValue({ communityId: 7 });
    await expect(MeetingsRedirectPage({ searchParams: Promise.resolve({}) })).rejects.toThrow('NEXT_REDIRECT');
    expect(redirectMock).toHaveBeenCalledWith('/communities/7/meetings');
  });
});

describe('minutes author page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('invalid meeting id renders the message with the minutes title', async () => {
    const el = (await AuthorMeetingMinutesPage({
      params: Promise.resolve({ id: '3', meetingId: 'x' }),
    })) as React.ReactElement<{ message: string; title: string }>;
    expect(el.type).toBe(AuthorMessagePage);
    expect(el.props).toMatchObject({ message: 'Invalid meeting ID.', title: 'Author minutes' });
    expect(requirePageAuthenticatedUserId).not.toHaveBeenCalled();
  });

  it('create path passes targetMeetingId', async () => {
    const el = (await AuthorMeetingMinutesPage({
      params: Promise.resolve({ id: '3', meetingId: '12' }),
    })) as React.ReactElement<Record<string, unknown>>;
    expect(el.type).toBe(AuthorNewPage);
    expect(el.props).toMatchObject({ communityId: 3, targetMeetingId: 12, title: 'Author minutes' });
    expect(requirePermission).toHaveBeenCalledWith({ role: 'property_manager' }, 'documents', 'write');
    const order = (m: { mock: { invocationCallOrder: number[] } }) => m.mock.invocationCallOrder[0]!;
    expect(order(vi.mocked(requirePageAuthenticatedUserId))).toBeLessThan(
      order(vi.mocked(requirePageCommunityMembership)),
    );
    expect(order(vi.mocked(requirePageCommunityMembership))).toBeLessThan(order(vi.mocked(requirePermission)));
  });
});
