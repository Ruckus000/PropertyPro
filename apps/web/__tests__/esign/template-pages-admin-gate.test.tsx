/**
 * The template pages carry the same admin check the other e-sign pages have: a
 * resident who types the URL is sent back to the dashboard, not shown a builder
 * the API would refuse every save from.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';

const { membershipMock } = vi.hoisted(() => ({ membershipMock: vi.fn() }));

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('@/lib/tenant/resolve-community-context', () => ({
  resolvePageCommunityContext: () => ({ communityId: 3 }),
}));
vi.mock('@/lib/tenant/community-resolution', () => ({ toUrlSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/request/page-auth-context', () => ({
  requirePageAuthenticatedUserId: async () => 'user-1',
}));
vi.mock('@/lib/request/page-community-context', () => ({
  requirePageCommunityMembership: membershipMock,
}));
vi.mock('@/components/billing/feature-gate', () => ({
  FeatureGate: ({ children }: { children: unknown }) => children,
}));
vi.mock('@/components/esign/builder/esign-builder', () => ({
  EsignBuilder: () => null,
  EsignBuilderNoCommunity: () => null,
}));
vi.mock('../../src/app/(authenticated)/esign/templates/[id]/template-detail-client', () => ({
  TemplateDetailClient: () => null,
  TemplateDetailInvalid: () => null,
}));

import NewTemplatePage from '../../src/app/(authenticated)/esign/templates/new/page';
import TemplateDetailPage from '../../src/app/(authenticated)/esign/templates/[id]/page';
import EditTemplatePage from '../../src/app/(authenticated)/esign/templates/[id]/edit/page';

const props = { params: Promise.resolve({ id: '5' }), searchParams: Promise.resolve({}) };

const pages: Array<[string, () => Promise<unknown>]> = [
  ['new', () => NewTemplatePage({ searchParams: props.searchParams })],
  ['detail', () => TemplateDetailPage(props)],
  ['edit', () => EditTemplatePage(props)],
];

describe.each(pages)('/esign/templates %s page', (_name, render) => {
  beforeEach(() => vi.clearAllMocks());

  it('sends a resident back to the dashboard', async () => {
    membershipMock.mockResolvedValue({ role: 'resident', communityType: 'condo_718', isUnitOwner: true });
    await expect(render()).rejects.toThrow('REDIRECT:/dashboard?reason=insufficient-permissions');
  });

  it('lets a manager through', async () => {
    membershipMock.mockResolvedValue({ role: 'property_manager', communityType: 'condo_718' });
    await expect(render()).resolves.toBeDefined();
  });
});
