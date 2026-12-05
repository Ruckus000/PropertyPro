/**
 * The E-Sign list and request pages: the gate for a plan that has E-Sign, and
 * a read-only page, with no gate, for one that lost it but still has requests.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isValidElement, type ReactElement } from 'react';

const { membershipMock, accessMock } = vi.hoisted(() => ({
  membershipMock: vi.fn(),
  accessMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock('@/lib/request/page-auth-context', () => ({
  requirePageAuthenticatedUser: async () => ({ id: 'user-1', email: 'pm@example.com' }),
  requirePageAuthenticatedUserId: async () => 'user-1',
}));
vi.mock('@/lib/request/page-community-context', () => ({
  requirePageCommunityMembership: membershipMock,
}));
vi.mock('@/lib/esign/plan-access', () => ({
  resolveEsignPlanAccess: accessMock,
}));
vi.mock('@/components/billing/feature-gate', () => ({ FeatureGate: () => null }));
// The starter list reads a hash of each form's words; the page only passes it on.
vi.mock('@/lib/services/esign/starter-render', () => ({
  listStarterForms: () => [],
  findStarterOfRequest: async () => null,
}));
vi.mock('@/components/esign/esign-page-shell', () => ({ EsignPageShell: () => null }));
vi.mock('@/components/esign/submission-detail', () => ({ SubmissionDetail: () => null }));
vi.mock('@/components/esign/builder/esign-builder', () => ({ EsignBuilder: () => null }));

import EsignPage from '../../src/app/(authenticated)/esign/page';
import SubmissionDetailPage from '../../src/app/(authenticated)/esign/submissions/[id]/page';
import NewSubmissionPage from '../../src/app/(authenticated)/esign/submissions/new/page';
import { FeatureGate } from '@/components/billing/feature-gate';
import { EsignPageShell } from '@/components/esign/esign-page-shell';
import { SubmissionDetail } from '@/components/esign/submission-detail';
import { EsignBuilder } from '@/components/esign/builder/esign-builder';

const search = (extra: Record<string, string> = {}) =>
  Promise.resolve({ communityId: '3', ...extra });

const listPage = () => EsignPage({ searchParams: search() });
const detailPage = () =>
  SubmissionDetailPage({ params: Promise.resolve({ id: '7' }), searchParams: search() });

beforeEach(() => {
  vi.clearAllMocks();
  membershipMock.mockResolvedValue({ role: 'property_manager', communityType: 'condo_718' });
  accessMock.mockResolvedValue('full');
});

describe.each([
  ['list', listPage, EsignPageShell],
  ['request', detailPage, SubmissionDetail],
] as const)('the %s page', (_name, page, Inner) => {
  it('sits behind the gate while the plan has E-Sign', async () => {
    const tree = (await page()) as ReactElement<{ children: ReactElement }>;
    expect(tree.type).toBe(FeatureGate);
    expect(tree.props.children.type).toBe(Inner);
    expect(tree.props.children.props).not.toHaveProperty('canManage', false);
  });

  it('opens without the gate when the plan lost E-Sign but requests are out', async () => {
    accessMock.mockResolvedValue('read');
    const tree = (await page()) as ReactElement<Record<string, unknown>>;
    expect(isValidElement(tree)).toBe(true);
    expect(tree.type).toBe(Inner);
    if (Inner === EsignPageShell) expect(tree.props['canManage']).toBe(false);
  });

  it('still sends a resident away, whatever the plan says', async () => {
    membershipMock.mockResolvedValue({ role: 'resident', communityType: 'condo_718', isUnitOwner: true });
    accessMock.mockResolvedValue('read');
    await expect(page()).rejects.toThrow('REDIRECT:/dashboard?reason=insufficient-permissions');
    expect(accessMock).not.toHaveBeenCalled();
  });
});

describe('the new request page', () => {
  it('hands the builder the request to send again, ahead of a template', async () => {
    const tree = (await NewSubmissionPage({
      searchParams: search({ fromRequestId: '31', templateId: '5' }),
    })) as ReactElement<{ children: ReactElement<Record<string, unknown>> }>;
    const builder = tree.props.children;
    expect(builder.type).toBe(EsignBuilder);
    expect(builder.props['fromRequestId']).toBe(31);
    expect(builder.props).not.toHaveProperty('templateId');
  });

  it.each(['abc', '0', '-2', '1.5', ''])('ignores a malformed request id (%j)', async (bad) => {
    const tree = (await NewSubmissionPage({
      searchParams: search({ fromRequestId: bad, templateId: '5' }),
    })) as ReactElement<{ children: ReactElement<Record<string, unknown>> }>;
    expect(tree.props.children.props).not.toHaveProperty('fromRequestId');
    expect(tree.props.children.props['templateId']).toBe(5);
  });
});
