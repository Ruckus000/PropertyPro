/**
 * Page-level branches of settings/account/page.tsx: no community, community
 * resolved, membership refused. The page must render in all three.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';

const { membershipMock, contextMock, selectMock } = vi.hoisted(() => ({
  membershipMock: vi.fn(),
  contextMock: vi.fn(),
  selectMock: vi.fn(),
}));

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock('@propertypro/db', () => ({ users: { id: 'id', phone: 'phone', fullName: 'fullName' } }));
vi.mock('@propertypro/db/filters', () => ({ eq: () => ({}) }));
vi.mock('@propertypro/db/unsafe', () => ({
  createUnscopedClient: () => ({
    select: () => ({ from: () => ({ where: () => ({ limit: selectMock }) }) }),
  }),
}));
vi.mock('@/lib/request/page-auth-context', () => ({
  requirePageAuthenticatedUser: async () => ({ id: 'u1', email: 'a@b.c', user_metadata: {} }),
}));
vi.mock('@/lib/request/page-community-context', () => ({
  requirePageCommunityMembership: membershipMock,
}));
vi.mock('@/lib/tenant/resolve-community-context', () => ({
  resolvePageCommunityContext: contextMock,
}));
vi.mock('@/lib/tenant/community-resolution', () => ({ toUrlSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/settings/settings-menu', () => ({ settingsMenuFor: () => [{ label: 'menu', items: [] }] }));
vi.mock('@/components/settings/account-page', () => ({
  AccountPage: () => null,
}));

import AccountSettingsPage from '../../src/app/(authenticated)/settings/account/page';
import { ForbiddenError } from '../../src/lib/api/errors';

// The page returns an <AccountPage .../> element; its props are what matter.
const run = async () =>
  ((await AccountSettingsPage({ searchParams: Promise.resolve({}) })) as { props: Record<string, unknown> })
    .props;

beforeEach(() => {
  vi.clearAllMocks();
  selectMock.mockResolvedValue([{ phone: '555', fullName: 'Jane' }]);
});

describe('settings/account page', () => {
  it('draws no menu when the visit carries no community', async () => {
    contextMock.mockReturnValue({ communityId: null });
    const props = await run();
    expect(membershipMock).not.toHaveBeenCalled();
    expect(props).toMatchObject({ menu: undefined, fullName: 'Jane' });
  });

  it('draws the menu when the community resolves', async () => {
    contextMock.mockReturnValue({ communityId: 7 });
    membershipMock.mockResolvedValue({ role: 'resident' });
    const props = await run();
    expect(props.menu).toHaveLength(1);
  });

  it('still renders the page, without a menu, when membership is refused', async () => {
    contextMock.mockReturnValue({ communityId: 7 });
    membershipMock.mockRejectedValue(new ForbiddenError('User is not a member of this community'));
    const props = await run();
    expect(props).toMatchObject({ menu: undefined, email: 'a@b.c' });
  });

  it('does not swallow other failures', async () => {
    contextMock.mockReturnValue({ communityId: 7 });
    membershipMock.mockRejectedValue(new Error('NEXT_REDIRECT'));
    await expect(run()).rejects.toThrow('NEXT_REDIRECT');
  });
});
