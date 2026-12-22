/**
 * The Help Center pages render for each readership against the real corpus:
 * the right section, topics, type bar and article chrome. The session is
 * mocked (requireHelpPageContext); everything else — content, visibility,
 * MDX — is real.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFeaturesForCommunity, type CommunityType } from '@propertypro/shared';

const { membership } = vi.hoisted(() => ({
  membership: {
    current: {} as Record<string, unknown>,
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
const { searchFaqs } = vi.hoisted(() => ({
  searchFaqs: vi.fn(async (..._args: unknown[]) => ({
    hits: [] as Array<{ id: number; question: string; answer: string }>,
    totalRowCount: 0,
  })),
}));
vi.mock('@/lib/services/faq-service', () => ({
  ensureFaqsExist: vi.fn(async () => {}),
  searchCommunityFaqs: searchFaqs,
}));
const { captureException } = vi.hoisted(() => ({ captureException: vi.fn() }));
vi.mock('@sentry/nextjs', () => ({ captureException }));
const { getCommunityContact } = vi.hoisted(() => ({
  getCommunityContact: vi.fn(async () => ({ contactName: null, contactEmail: null, contactPhone: null }) as Record<string, string | null>),
}));
vi.mock('@/lib/services/community-contact-service', () => ({ getCommunityContact }));
// Client components that need a query client; not what these tests cover.
vi.mock('@/components/help/article-feedback', () => ({ ArticleFeedback: () => <div data-feedback-stub /> }));
vi.mock('@/components/help/article-view-tracker', () => ({ ArticleViewTracker: () => null }));

const { default: HelpHomePage } = await import('@/app/(help)/help/page');
const { default: HelpTopicPage } = await import('@/app/(help)/help/[category]/page');
const { default: HelpArticlePage } = await import('@/app/(help)/help/[category]/[slug]/page');
const { default: HelpSearchPage } = await import('@/app/(help)/help/search/page');
const { default: HelpContactPage } = await import('@/app/(help)/help/contact/page');
const { default: StatutesIndexPage } = await import('@/app/(help)/help/statutes/page');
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
const BOARD_OWNER = { ...OWNER, designation: 'board_member' };

const params = <T extends Record<string, string>>(value: T) => Promise.resolve(value);
const render = async (element: Promise<React.ReactElement>) => renderToStaticMarkup(await element);
// The page's own content: the shell's header and sidebar sit before this column.
const content = (html: string) => html.slice(html.indexOf('<main id="main-content"'));

describe('Help Center pages', () => {
  beforeEach(() => {
    membership.current = MANAGER;
    searchFaqs.mockClear();
    captureException.mockClear();
    getCommunityContact.mockReset();
    getCommunityContact.mockResolvedValue({ contactName: null, contactEmail: null, contactPhone: null });
  });

  it('home: manager hero, most-used guides, topics and the type bar', async () => {
    const html = await render(HelpHomePage({ searchParams: params({ communityId: '2' }) }));
    expect(html).toContain('How can we help you run Sunset Condos?');
    expect(html).toContain('Most-used guides');
    expect(html).toContain('Help for property managers');
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('Showing help for condominiums.');
    expect(html).toContain('Manage your community’s FAQs');
  });

  it('home: residents get no type bar and no FAQ management link', async () => {
    membership.current = OWNER;
    const html = await render(HelpHomePage({ searchParams: params({ communityId: '2' }) }));
    expect(html).toContain('How can we help?');
    expect(html).toContain('Help for residents');
    expect(html).not.toContain('role="radiogroup"');
    expect(html).not.toContain('Manage your community’s FAQs');
  });

  it('a board-designated owner reads resident help, plus the board-only guides', async () => {
    membership.current = BOARD_OWNER;
    const html = await render(HelpHomePage({ searchParams: params({ communityId: '2' }) }));
    expect(html).toContain('Help for residents');
    expect(html).not.toContain('role="radiogroup"');

    const election = await render(
      HelpArticlePage({
        params: params({ category: 'board', slug: 'run-election' }),
        searchParams: params({ communityId: '2' }),
      }),
    );
    expect(election).toContain('Run a board election');

    membership.current = OWNER;
    await expect(
      HelpArticlePage({
        params: params({ category: 'board', slug: 'run-election' }),
        searchParams: params({ communityId: '2' }),
      }),
    ).rejects.toMatchObject({ digest: expect.stringContaining('NEXT_HTTP_ERROR_FALLBACK;404') });
  });

  it('home: a manager previewing apartments sees the preview bar and apartment topics', async () => {
    const html = await render(HelpHomePage({ searchParams: params({ communityId: '2', type: 'apartment' }) }));
    expect(html).toContain('Previewing help for apartment communities. Your community is a condominium.');
    expect(html).toContain('>Leases<');
    expect(html).toContain('type=apartment');
  });

  it('topic: lists the section’s guides with step counts', async () => {
    const html = await render(
      HelpTopicPage({ params: params({ category: 'documents' }), searchParams: params({ communityId: '2' }) }),
    );
    expect(html).toContain('<h1');
    expect(html).toMatch(/\d+ guides? for property managers/);
    expect(html).toContain('/help/documents/upload-document?communityId=2');
    expect(html).toContain('aria-current="page"');
  });

  it('article: the reader’s own version, with topic navigation and the legal notice', async () => {
    membership.current = OWNER;
    const html = await render(
      HelpArticlePage({
        params: params({ category: 'documents', slug: 'find-documents' }),
        searchParams: params({ communityId: '2' }),
      }),
    );
    expect(html).toContain('Help for residents');
    expect(html).toContain('<ol role="list"');
    expect(html).toContain('aria-label="Legal notice"');
  });

  it('article: a reading column with On this page and Related in the margin, legal notice above the body', async () => {
    membership.current = MANAGER;
    const html = await render(
      HelpArticlePage({
        params: params({ category: 'documents', slug: 'upload-document' }),
        searchParams: params({ communityId: '2' }),
      }),
    );
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const grid = doc.querySelector('[class*="cq-md:grid-cols-"]')!;
    expect(grid).not.toBeNull();
    expect(grid.classList.contains('cq')).toBe(false);
    expect(grid.parentElement?.closest('.cq')).not.toBeNull();
    expect(html).toContain('aria-label="Article contents and related guides"');
    expect(html).toContain('On this page');
    expect(html).toContain('Related articles');
    expect(html).not.toContain("auto-fill,minmax(220px");
    expect(doc.querySelectorAll('[aria-label="Legal notice (summary)"]')).toHaveLength(1);
    expect(doc.querySelectorAll('[aria-label="Legal notice"]')).toHaveLength(1);
    const at = (needle: string) => html.indexOf(needle);
    expect(at('aria-label="Legal notice (summary)"')).toBeLessThan(at('<ol role="list"'));
    expect(at('aria-label="Legal notice"')).toBeGreaterThan(at('data-feedback-stub'));
  });

  it('article: a featured guide opens with its clip, under the title and above the legal notice', async () => {
    membership.current = MANAGER;
    const html = await render(
      HelpArticlePage({
        params: params({ category: 'documents', slug: 'upload-document' }),
        searchParams: params({ communityId: '2' }),
      }),
    );
    const doc = new DOMParser().parseFromString(content(html), 'text/html');
    const video = doc.querySelector('article video[data-media-kind="clip"]');
    expect(video).not.toBeNull();
    expect(video!.querySelector('source')?.getAttribute('src')).toBe('/help/manager/documents/upload-document/hero.mp4');
    expect(video!.getAttribute('poster')).toBe('/help/manager/documents/upload-document/hero-poster.webp');
    // Inert markup: playback belongs to HelpClipRegion, which honours reduced motion.
    expect(video!.hasAttribute('autoplay')).toBe(false);
    expect(video!.closest('[data-help-clips]')).not.toBeNull();
    const at = (needle: string) => html.indexOf(needle);
    expect(at('hero.mp4')).toBeGreaterThan(at('<h1'));
    expect(at('hero.mp4')).toBeLessThan(at('aria-label="Legal notice (summary)"'));
  });

  it('article: an old URL redirects to the reader’s replacement', async () => {
    await expect(
      HelpArticlePage({
        params: params({ category: 'documents', slug: 'uploading-documents' }),
        searchParams: params({ communityId: '2' }),
      }),
    ).rejects.toMatchObject({ digest: expect.stringContaining('/help/documents/upload-document?communityId=2') });
  });

  it('article: another section’s article is not found', async () => {
    membership.current = OWNER;
    await expect(
      HelpArticlePage({
        params: params({ category: 'documents', slug: 'upload-document' }),
        searchParams: params({ communityId: '2' }),
      }),
    ).rejects.toMatchObject({ digest: expect.stringContaining('NEXT_HTTP_ERROR_FALLBACK;404') });
  });

  it('search: results for the reader, and a way out when nothing matches', async () => {
    const hits = await render(HelpSearchPage({ searchParams: params({ communityId: '2', q: 'upload' }) }));
    expect(hits).toMatch(/\d+ results? for “upload”/);
    const none = await render(HelpSearchPage({ searchParams: params({ communityId: '2', q: 'zzzzqx' }) }));
    expect(none).toContain('No guides match “zzzzqx”');
    expect(none).toMatch(/contact support/i);
  });

  it('home: rules and rows, no boxes; topics are groups with a heading link and count', async () => {
    const html = await render(HelpHomePage({ searchParams: params({ communityId: '2' }) }));
    expect(html).toMatch(/<h1[^>]*>How can we help you run Sunset Condos\?<\/h1>/);
    expect(content(html)).not.toMatch(/rounded-(md|lg) border border-edge bg-/);
    expect(html).toMatch(/border-edge-strong/);
    expect(html).toMatch(/\d+ guides?/);
    expect(html).toContain('<li');
    expect(html).toMatch(/All \d+ guides/);
  });

  it('topic: rows with title, description and read time, no box', async () => {
    const html = await render(
      HelpTopicPage({ params: params({ category: 'documents' }), searchParams: params({ communityId: '2' }) }),
    );
    expect(content(html)).not.toMatch(/rounded-(md|lg) border border-edge bg-/);
    expect(html).toMatch(/\d+ min read/);
    expect(html).toContain('/help/documents/upload-document?communityId=2');
  });

  it('search: results as rows, FAQ answers, one-line no-results, and a failure sentence', async () => {
    searchFaqs.mockResolvedValueOnce({ hits: [{ id: 1, question: 'Pool hours?', answer: '9 to 9' }], totalRowCount: 1 });
    const hits = await render(HelpSearchPage({ searchParams: params({ communityId: '2', q: 'upload' }) }));
    expect(content(hits)).not.toMatch(/rounded-(md|lg) border border-edge bg-/);
    expect(hits).toContain('Answers from your community');
    expect(hits).toContain('Pool hours?');

    const none = await render(HelpSearchPage({ searchParams: params({ communityId: '2', q: 'zzzzqx' }) }));
    expect(content(none)).not.toMatch(/rounded-(md|lg) border border-edge bg-/);
    expect(none).toContain('/help?communityId=2');

    searchFaqs.mockRejectedValueOnce(new Error('db down'));
    const failed = await render(HelpSearchPage({ searchParams: params({ communityId: '2', q: 'zzzzqx' }) }));
    expect(failed).toContain('We couldn’t run that search');
    expect(failed).not.toContain('No guides match');
  });

  it('shell: the help pages sit in one main landmark', async () => {
    const html = await render(HelpHomePage({ searchParams: params({ communityId: '2' }) }));
    expect(html.match(/<main\b/g)).toHaveLength(1);
    expect(html).toContain('<main id="main-content"');
  });

  it('article: the contents leave out OnlyFor sections the reader does not see', async () => {
    const article = (slug: string, category: string) =>
      render(HelpArticlePage({ params: params({ category, slug }), searchParams: params({ communityId: '2' }) }));
    const toc = (html: string) => new DOMParser().parseFromString(html, 'text/html').querySelector('nav[aria-label="Article contents"]')?.textContent ?? '';
    membership.current = OWNER; // condo resident
    const condo = toc(await article('find-documents', 'documents'));
    expect(condo).toContain('Records not posted yet');
    expect(condo).not.toContain('Apartment communities');
    membership.current = { ...OWNER, communityType: 'apartment' };
    const apartment = toc(await article('find-documents', 'documents'));
    expect(apartment).toContain('Apartment communities');
    expect(apartment).not.toContain('Records not posted yet');
  });

  it('article: previous shows without a next, as plain links', async () => {
    const reader = resolveHelpReader(MANAGER as never, undefined);
    const byTopic = new Map<string, Array<{ slug: string }>>();
    for (const a of getArticlesForReader(reader)) byTopic.set(a.category, [...(byTopic.get(a.category) ?? []), a]);
    const [category, list] = [...byTopic].find(([, l]) => l.length > 1)!;
    const last = list[list.length - 1]!;
    const html = await render(
      HelpArticlePage({ params: params({ category, slug: last.slug }), searchParams: params({ communityId: '2' }) }),
    );
    expect(html).toMatch(/aria-label="More in [^"]+"/);
    expect(html).toContain('←');
    expect(html).not.toContain('Next in');
  });

  it('statutes and contact links keep the preview type', async () => {
    const index = await render(StatutesIndexPage({ searchParams: params({ communityId: '2', type: 'hoa_720' }) }));
    expect(index).toMatch(/href="\/help\/statutes\/[^"]+\?communityId=2&amp;type=hoa_720"/);
    const none = await render(HelpSearchPage({ searchParams: params({ communityId: '2', q: 'zzzzqx', type: 'hoa_720' }) }));
    expect(none).toContain('/help/contact?communityId=2&amp;type=hoa_720');
    const home = await render(HelpHomePage({ searchParams: params({ communityId: '2', type: 'hoa_720' }) }));
    expect(home).toContain('/help/contact?communityId=2&amp;type=hoa_720');
  });

  it('search: a rejected FAQ search is captured once, without the query', async () => {
    searchFaqs.mockRejectedValueOnce(new Error('db down'));
    await render(HelpSearchPage({ searchParams: params({ communityId: '2', q: 'zzzzqx' }) }));
    expect(captureException).toHaveBeenCalledTimes(1);
    const [, ctx] = captureException.mock.calls[0]!;
    expect(ctx).toMatchObject({ tags: { page: 'help-search', phase: 'faq_search' }, extra: { communityId: 2 } });
    expect(JSON.stringify(ctx)).not.toContain('zzzzqx');
  });

  it('search: hits plus a failed FAQ read keep the count and say only the answers failed', async () => {
    searchFaqs.mockRejectedValueOnce(new Error('db down'));
    const html = await render(HelpSearchPage({ searchParams: params({ communityId: '2', q: 'upload' }) }));
    expect(html).toMatch(/\d+ results? for “upload”/);
    expect(html).toContain('Your community’s answers couldn’t be searched. Try again in a moment.');
    expect(html).not.toContain('We couldn’t run that search');
    expect(html).toMatch(/<h1[^>]*><span role="status">/);
  });

  it('contact: a phone with an extension dials the main number, junk stays plain text, blanks count as none', async () => {
    getCommunityContact.mockResolvedValue({ contactName: 'Pat', contactEmail: null, contactPhone: '305-555-0100 x12' });
    const ext = await render(HelpContactPage({ searchParams: params({ communityId: '2' }) }));
    expect(ext).toContain('href="tel:3055550100"');
    expect(ext).toContain('305-555-0100 x12');

    getCommunityContact.mockResolvedValue({ contactName: 'Pat', contactEmail: null, contactPhone: 'N/A' });
    const junk = await render(HelpContactPage({ searchParams: params({ communityId: '2' }) }));
    expect(junk).toContain('N/A');
    expect(junk).not.toContain('tel:');

    getCommunityContact.mockResolvedValue({ contactName: '   ', contactEmail: ' ', contactPhone: '   ' });
    const blank = await render(HelpContactPage({ searchParams: params({ communityId: '2' }) }));
    expect(blank).toContain('Contact information has not been added');
  });

  it('statute detail: a manager-only statute is not found for a resident', async () => {
    const manager = listAllStatutes(getArticlesForReader(resolveHelpReader(MANAGER as never, undefined))).map((s) => s.ref);
    const owner = new Set(listAllStatutes(getArticlesForReader(resolveHelpReader(OWNER as never, undefined))).map((s) => s.ref));
    const only = manager.filter((ref) => !owner.has(ref));
    membership.current = OWNER;
    if (only.length > 0) {
      await expect(
        StatuteDetailPage({ params: params({ ref: encodeURIComponent(only[0]!) }), searchParams: params({ communityId: '2' }) }),
      ).rejects.toMatchObject({ digest: expect.stringContaining('NEXT_HTTP_ERROR_FALLBACK;404') });
    } else {
      const html = await render(StatutesIndexPage({ searchParams: params({ communityId: '2' }) }));
      for (const ref of manager.filter((r) => !owner.has(r))) expect(html).not.toContain(encodeURIComponent(ref));
    }
  });
});
