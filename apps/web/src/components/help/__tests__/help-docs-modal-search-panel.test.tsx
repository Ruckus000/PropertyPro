import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { HelpDocsModalSearchPanel } from '@/components/help/help-docs-modal-search-panel';

const searchMock = vi.fn();
const featuredMock = vi.fn();
vi.mock('@/hooks/use-help', () => ({
  useHelpSearch: (...args: unknown[]) => searchMock(...args),
  useFeaturedArticles: (...args: unknown[]) => featuredMock(...args),
}));

const contextual = Array.from({ length: 6 }, (_, i) => ({
  category: 'documents',
  slug: `doc-article-${i}`,
  title: `Doc article ${i}`,
  description: 'desc',
}));

function setup(props: Partial<Parameters<typeof HelpDocsModalSearchPanel>[0]> = {}) {
  searchMock.mockReturnValue({ data: undefined, isFetching: false });
  featuredMock.mockReturnValue({ data: [] });
  const onPickArticle = vi.fn();
  render(
    <HelpDocsModalSearchPanel
      communityId={1}
      query=""
      contextualArticles={contextual}
      readSlugs={new Set(['doc-article-0'])}
      onPickArticle={onPickArticle}
      {...props}
    />,
  );
  return { onPickArticle };
}

describe('HelpDocsModalSearchPanel', () => {
  it('lists all contextual matches behind a show-more toggle', () => {
    setup();
    expect(screen.getByText(/Help for this page · 6 articles/)).toBeInTheDocument();
    expect(screen.queryByText('Doc article 5')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Show 2 more/ }));
    expect(screen.getByText('Doc article 5')).toBeInTheDocument();
  });

  it('marks read articles with a checkmark', () => {
    setup();
    expect(screen.getByLabelText('Read')).toBeInTheDocument();
  });

  it('renders FAQ search results (previously dropped)', () => {
    searchMock.mockReturnValue({
      data: {
        articles: [],
        faqs: [{ id: 1, question: 'When are assessments posted?', answer: 'On the 1st.' }],
      },
      isFetching: false,
    });
    featuredMock.mockReturnValue({ data: [] });
    render(
      <HelpDocsModalSearchPanel
        communityId={1}
        query="assessments"
        contextualArticles={[]}
        readSlugs={null}
        onPickArticle={vi.fn()}
      />,
    );
    expect(screen.getByText('When are assessments posted?')).toBeInTheDocument();
  });

  it('shows featured fallback when contextual list is empty and not searching', () => {
    searchMock.mockReturnValue({ data: undefined, isFetching: false });
    featuredMock.mockReturnValue({
      data: [{ category: 'getting-started', slug: 'welcome', title: 'Welcome', description: 'Get started' }],
    });
    render(
      <HelpDocsModalSearchPanel
        communityId={1}
        query=""
        contextualArticles={[]}
        readSlugs={null}
        onPickArticle={vi.fn()}
      />,
    );
    expect(screen.getByText('Featured for you')).toBeInTheDocument();
    expect(screen.getByText('Welcome')).toBeInTheDocument();
  });

  it('does NOT show featured fallback when contextual articles are present', () => {
    featuredMock.mockReturnValue({
      data: [{ category: 'getting-started', slug: 'welcome', title: 'Welcome', description: 'Get started' }],
    });
    setup();
    expect(screen.queryByText('Featured for you')).toBeNull();
  });

  it('clicking a contextual row calls onPickArticle (in-modal open, never navigation)', () => {
    const { onPickArticle } = setup();
    fireEvent.click(screen.getByRole('button', { name: /Doc article 1/ }));
    expect(onPickArticle).toHaveBeenCalledWith('documents', 'doc-article-1');
  });

  it('clicking a search-result row calls onPickArticle with its category and slug', () => {
    searchMock.mockReturnValue({
      data: {
        articles: [{ category: 'documents', slug: 'uploading-documents', title: 'Uploading documents', description: 'How to upload' }],
        faqs: [],
      },
      isFetching: false,
    });
    featuredMock.mockReturnValue({ data: [] });
    const onPickArticle = vi.fn();
    render(
      <HelpDocsModalSearchPanel
        communityId={1}
        query="upload"
        contextualArticles={[]}
        readSlugs={null}
        onPickArticle={onPickArticle}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Uploading documents/ }));
    expect(onPickArticle).toHaveBeenCalledWith('documents', 'uploading-documents');
  });

  it('shows article search results with read checkmark', () => {
    searchMock.mockReturnValue({
      data: {
        articles: [{ category: 'documents', slug: 'uploading-documents', title: 'Uploading documents', description: 'How to upload' }],
        faqs: [],
      },
      isFetching: false,
    });
    featuredMock.mockReturnValue({ data: [] });
    render(
      <HelpDocsModalSearchPanel
        communityId={1}
        query="upload"
        contextualArticles={[]}
        readSlugs={new Set(['uploading-documents'])}
        onPickArticle={vi.fn()}
      />,
    );
    expect(screen.getByText('Uploading documents')).toBeInTheDocument();
    expect(screen.getByLabelText('Read')).toBeInTheDocument();
  });

  describe('loading, error and empty states', () => {
    const refetch = vi.fn();
    const renderPanel = (
      props: Partial<Parameters<typeof HelpDocsModalSearchPanel>[0]> = {},
    ) =>
      render(
        <HelpDocsModalSearchPanel
          communityId={1}
          query=""
          contextualArticles={[]}
          readSlugs={null}
          onPickArticle={vi.fn()}
          {...props}
        />,
      );

    it('search: skeleton while pending, never the empty line', () => {
      searchMock.mockReturnValue({ data: undefined, isFetching: true, isPending: true, isError: false });
      featuredMock.mockReturnValue({ data: [] });
      renderPanel({ query: 'assess' });
      expect(screen.getByRole('status', { name: 'Searching' })).toBeInTheDocument();
      expect(screen.queryByText(/Nothing matches/)).toBeNull();
    });

    it('search: a failed search says so and Try again refetches', () => {
      refetch.mockClear();
      searchMock.mockReturnValue({ data: undefined, isFetching: false, isPending: false, isError: true, refetch });
      featuredMock.mockReturnValue({ data: [] });
      renderPanel({ query: 'assess' });
      expect(screen.getByText("We couldn't run that search.")).toBeInTheDocument();
      expect(screen.queryByText(/Nothing matches/)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(refetch).toHaveBeenCalledTimes(1);
    });

    it('search: truly empty results still say nothing matches', () => {
      searchMock.mockReturnValue({
        data: { articles: [], faqs: [] },
        isFetching: false,
        isPending: false,
        isError: false,
      });
      featuredMock.mockReturnValue({ data: [] });
      renderPanel({ query: 'zzzz' });
      expect(screen.getByText(/Nothing matches/)).toBeInTheDocument();
    });

    it('featured: skeleton while pending, not "haven\'t been written yet"', () => {
      searchMock.mockReturnValue({ data: undefined, isFetching: false });
      featuredMock.mockReturnValue({ data: undefined, isPending: true, isError: false });
      renderPanel();
      expect(screen.getByRole('status', { name: 'Loading suggested guides' })).toBeInTheDocument();
      expect(screen.queryByText(/haven't been written yet/)).toBeNull();
    });

    it('featured: a failed read says so and Try again refetches', () => {
      refetch.mockClear();
      searchMock.mockReturnValue({ data: undefined, isFetching: false });
      featuredMock.mockReturnValue({ data: undefined, isPending: false, isError: true, refetch });
      renderPanel();
      expect(screen.getByText("We couldn't load suggested guides.")).toBeInTheDocument();
      expect(screen.queryByText(/haven't been written yet/)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(refetch).toHaveBeenCalledTimes(1);
    });

    it('featured: only a successful empty read says the articles are not written yet', () => {
      searchMock.mockReturnValue({ data: undefined, isFetching: false });
      featuredMock.mockReturnValue({ data: [], isPending: false, isError: false });
      renderPanel();
      expect(screen.getByText(/haven't been written yet/)).toBeInTheDocument();
    });

    it('contextual: skeleton while pending, no featured fallback or empty line', () => {
      searchMock.mockReturnValue({ data: undefined, isFetching: false });
      featuredMock.mockReturnValue({ data: [], isPending: false, isError: false });
      renderPanel({ contextualStatus: { isPending: true, isError: false, refetch } });
      expect(screen.getByRole('status', { name: 'Loading help for this page' })).toBeInTheDocument();
      expect(screen.queryByText(/haven't been written yet/)).toBeNull();
    });

    it('contextual: a failed lookup says so, retries, and does not fall silently to featured', () => {
      refetch.mockClear();
      searchMock.mockReturnValue({ data: undefined, isFetching: false });
      featuredMock.mockReturnValue({
        data: [{ category: 'getting-started', slug: 'welcome', title: 'Welcome', description: 'd' }],
        isPending: false,
        isError: false,
      });
      renderPanel({ contextualStatus: { isPending: false, isError: true, refetch } });
      expect(screen.getByText("We couldn't load help for this page.")).toBeInTheDocument();
      expect(screen.queryByText('Featured for you')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(refetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('Browse all help', () => {
    it('is a plain link to the help center for this community, and marks the close as navigation', () => {
      searchMock.mockReturnValue({ data: undefined, isFetching: false });
      featuredMock.mockReturnValue({ data: [] });
      const onBrowseAll = vi.fn();
      render(
        <HelpDocsModalSearchPanel
          communityId={7}
          query=""
          contextualArticles={contextual}
          readSlugs={null}
          onPickArticle={vi.fn()}
          onBrowseAll={onBrowseAll}
        />,
      );
      const link = screen.getByRole('link', { name: 'Browse all help' });
      expect(link).toHaveAttribute('href', '/help?communityId=7');
      expect(link).not.toHaveAttribute('target');
      fireEvent.click(link);
      expect(onBrowseAll).toHaveBeenCalledTimes(1);
    });
  });
});
