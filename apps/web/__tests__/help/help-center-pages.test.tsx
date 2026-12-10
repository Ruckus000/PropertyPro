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
// Client components that need a query client; not what these tests cover.
vi.mock('@/components/help/article-feedback', () => ({ ArticleFeedback: () => <div data-feedback-stub /> }));
vi.mock('@/components/help/article-view-tracker', () => ({ ArticleViewTracker: () => null }));

const { default: HelpHomePage } = await import('@/app/(help)/help/page');
const { default: HelpTopicPage } = await import('@/app/(help)/help/[category]/page');
const { default: HelpArticlePage } = await import('@/app/(help)/help/[category]/[slug]/page');
const { default: HelpSearchPage } = await import('@/app/(help)/help/search/page');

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
const content = (html: string) => html.slice(html.indexOf('<div class="flex min-w-0 flex-col gap-8">'));

describe('Help Center pages', () => {
  beforeEach(() => {
    membership.current = MANAGER;
    searchFaqs.mockClear();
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
    const grid = doc.querySelector('[class*="cq-lg:grid-cols-"]')!;
    expect(grid).not.toBeNull();
    expect(grid.classList.contains('cq')).toBe(false);
    expect(grid.parentElement?.closest('.cq')).not.toBeNull();
    expect(html).toContain('aria-label="Beside this article"');
    expect(html).toContain('On this page');
    expect(html).toContain('Related articles');
    expect(html).not.toContain("auto-fill,minmax(220px");
    expect(html.indexOf('Legal notice')).toBeLessThan(html.indexOf('data-feedback-stub'));
    expect(doc.querySelectorAll('[aria-label="Legal notice"]')).toHaveLength(1);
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
});
