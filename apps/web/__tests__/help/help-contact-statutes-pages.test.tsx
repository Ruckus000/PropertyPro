/**
 * Contact and statutes render inside the help center's reading frame, with
 * the access they had in the app shell. The session is mocked
 * (requireHelpPageContext); the corpus and visibility rules are real.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFeaturesForCommunity, type CommunityType } from '@propertypro/shared';

const { membership, contact } = vi.hoisted(() => ({
  membership: { current: {} as Record<string, unknown> },
  contact: {
    current: { contactName: null, contactEmail: null, contactPhone: null } as Record<string, string | null>,
  },
}));

vi.mock('@/lib/help/page-context', () => ({
  requireHelpPageContext: vi.fn(async () => ({
    userId: 'u1',
    communityId: 2,
    membership: membership.current,
    features: getFeaturesForCommunity(membership.current.communityType as CommunityType),
  })),
}));
vi.mock('@/lib/services/community-contact-service', () => ({
  getCommunityContact: vi.fn(async () => contact.current),
}));

const { default: ContactPage } = await import('@/app/(help)/help/contact/page');
const { default: StatutesPage } = await import('@/app/(help)/help/statutes/page');
const { default: StatuteDetailPage } = await import('@/app/(help)/help/statutes/[ref]/page');
const { listAllStatutes, getArticlesForReader } = await import('@/lib/services/help-article-service');
const { resolveHelpReader } = await import('@/lib/help/reader');

const MANAGER = {
  communityName: 'Sunset Condos',
  role: 'property_manager',
  communityType: 'condo_718',
  isUnitOwner: false,
  designation: null,
  isAdmin: true,
};
const OWNER = { ...MANAGER, role: 'resident', isUnitOwner: true, isAdmin: false };

const sp = Promise.resolve({ communityId: '2' });
const render = async (element: Promise<React.ReactElement>) => renderToStaticMarkup(await element);

describe('Help center: contact and statutes', () => {
  beforeEach(() => {
    membership.current = MANAGER;
    contact.current = { contactName: null, contactEmail: null, contactPhone: null };
  });

  it('contact: renders in the frame with name, mailto and tel rows', async () => {
    contact.current = {
      contactName: 'Dana Reyes',
      contactEmail: 'dana@example.com',
      contactPhone: '(305) 555-0100',
    };
    const html = await render(ContactPage({ searchParams: sp }));
    expect(html).toContain('Back to PropertyPro');
    expect(html).toContain('Management contact');
    expect(html).toContain('Dana Reyes');
    expect(html).toContain('href="mailto:dana@example.com"');
    expect(html).toContain('href="tel:3055550100"');
    expect(html).toContain('(305) 555-0100');
  });

  it('contact: an empty field says Not provided', async () => {
    contact.current = { contactName: 'Dana Reyes', contactEmail: null, contactPhone: null };
    const html = await render(ContactPage({ searchParams: sp }));
    expect(html).toContain('Not provided');
    expect(html).not.toContain('mailto:');
    expect(html).not.toContain('tel:');
  });

  it('contact: none set gives admins an Update contact info link, residents none', async () => {
    let html = await render(ContactPage({ searchParams: sp }));
    expect(html).toContain('Contact information has not been added for this community yet.');
    expect(html).toContain('Update contact info');
    expect(html).toContain('/settings?communityId=2');

    membership.current = OWNER;
    html = await render(ContactPage({ searchParams: sp }));
    expect(html).toContain('Contact information has not been added');
    expect(html).not.toContain('Update contact info');
  });

  it('statutes: mono refs with guide counts, in the frame', async () => {
    const html = await render(StatutesPage({ searchParams: sp }));
    const first = listAllStatutes(getArticlesForReader(resolveHelpReader(MANAGER as never)))[0]!;
    expect(html).toContain('Back to PropertyPro');
    expect(html).toContain('Statutes &amp; bills');
    expect(html).toContain('font-mono');
    expect(html).toContain(first.ref);
    expect(html).toContain(first.count === 1 ? '1 guide<' : `${first.count} guides<`);
    expect(html).toContain(`/help/statutes/${encodeURIComponent(first.ref)}?communityId=2`);
  });

  it('statute detail: N guides cite it, with article rows', async () => {
    const first = listAllStatutes(getArticlesForReader(resolveHelpReader(MANAGER as never)))[0]!;
    const html = await render(
      StatuteDetailPage({ params: Promise.resolve({ ref: encodeURIComponent(first.ref) }), searchParams: sp }),
    );
    expect(html).toContain('Back to PropertyPro');
    expect(html).toContain(first.count === 1 ? '1 guide cites it.' : `${first.count} guides cite it.`);
    expect(html).toContain('?communityId=2');
  });

  it('statute detail: a reference nobody the reader may read cites is not found', async () => {
    await expect(
      StatuteDetailPage({ params: Promise.resolve({ ref: '%C2%A7999.999' }), searchParams: sp }),
    ).rejects.toMatchObject({ digest: expect.stringContaining('NEXT_HTTP_ERROR_FALLBACK;404') });
  });
});
