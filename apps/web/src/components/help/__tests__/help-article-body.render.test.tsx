import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { HelpArticleBody } from '@/components/help/help-article-body';
import type { HelpArticleMetadata } from '@/lib/services/help-article-service';

vi.mock('@/components/help/article-view-tracker', () => ({ ArticleViewTracker: () => null }));
vi.mock('@/components/help/article-feedback', () => ({ ArticleFeedback: () => <div data-feedback-stub /> }));

const metadata: HelpArticleMetadata = {
  title: 'Reviewing the compliance dashboard',
  description: 'd',
  category: 'compliance',
  slug: 'reviewing-the-compliance-dashboard',
  section: 'manager',
  communityTypes: ['condo_718', 'hoa_720'],
  boardOnly: false,
  keywords: [],
  tags: [],
  relatedArticles: [],
  featured: false,
  filePath: 'x.mdx',
  statutes: ['§718.111(12)(g)'],
  updatedAt: '2026-05-01',
  readTimeMinutes: 4,
  contentHash: 'h',
  heroMedia: { src: '/help/compliance/r/hero.webp', alt: 'Hero', width: 1440, height: 900 },
};

function renderBody(html: string, overrides: Partial<Parameters<typeof HelpArticleBody>[0]> = {}) {
  const onOpenArticle = vi.fn();
  const onLightboxOpenChange = vi.fn();
  const utils = render(
    <HelpArticleBody
      html={html}
      metadata={metadata}
      related={[]}
      communityId={1}
      onOpenArticle={onOpenArticle}
      onLightboxOpenChange={onLightboxOpenChange}
      {...overrides}
    />,
  );
  return { ...utils, onOpenArticle, onLightboxOpenChange };
}

beforeEach(() => {
  window.matchMedia ??= vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }) as unknown as typeof window.matchMedia;
});

describe('HelpArticleBody', () => {
  it('renders title, chips, hero media, and flat content (no inner card)', () => {
    const { container } = renderBody('<p>body text</p>');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Reviewing the compliance dashboard');
    expect(screen.getByText('4 min read')).toBeInTheDocument();
    expect(container.querySelector('[data-media-frame]')).not.toBeNull();
    // "Flat content" means the ARTICLE BODY is not boxed. The injected legal
    // disclaimer (F-05) is deliberately a card and sits outside the body, so
    // this scopes to the content container rather than the whole subtree — the
    // old blanket query would now fail for a reason unrelated to its intent.
    const body = container.querySelector('[data-help-article-content]');
    expect(body).not.toBeNull();
    expect(body?.querySelector('.rounded-2xl')).toBeNull();
  });

  it('statute chips open in a new tab', () => {
    renderBody('<p>x</p>');
    const link = screen.getByRole('link', { name: /§718\.111/ });
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('statute chips are neutral (hairline, ink) and still link to the statute page', () => {
    renderBody('<p>x</p>');
    const link = screen.getByRole('link', { name: /§718\.111/ });
    expect(link.className).not.toContain('status-brand');
    expect(link.className).toContain('border-edge');
    expect(link.getAttribute('href')).toContain(`/help/statutes/${encodeURIComponent('§718.111(12)(g)')}`);
  });

  it('shows the short notice above the body and the full one after feedback, once each', () => {
    const { container } = renderBody('<p>x</p>');
    const short = container.querySelectorAll('[aria-label="Legal notice (summary)"]');
    const full = container.querySelectorAll('[aria-label="Legal notice"]');
    expect(short).toHaveLength(1);
    expect(full).toHaveLength(1);
    const content = container.querySelector('[data-help-article-content]')!;
    const feedback = container.querySelector('[data-feedback-stub]')!;
    expect(content.compareDocumentPosition(short[0]!) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(feedback.compareDocumentPosition(full[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(short[0]!.textContent).not.toContain('718.111');
    expect(full[0]!.textContent).toContain('718.111');
  });

  it('opens the lightbox when a zoomable image in injected HTML is clicked', async () => {
    const { container, onLightboxOpenChange } = renderBody(
      '<img src="/help/c/s/shot.webp" alt="Shot" data-zoomable data-media-kind="image">',
    );
    // The injected HTML img is the last [data-zoomable]; the first is the hero MediaFrame.
    const zoomables = container.querySelectorAll('[data-zoomable]');
    const injectedImg = zoomables[zoomables.length - 1] as HTMLElement;
    await act(async () => {
      fireEvent.click(injectedImg);
    });
    expect(onLightboxOpenChange).toHaveBeenLastCalledWith(true);
  });

  it('intercepts same-document anchors: scrolls within content, never mutates the hash', () => {
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;
    const { container } = renderBody('<a href="#section-2">jump</a><h2 id="section-2">Two</h2>');
    fireEvent.click(container.querySelector('a[href="#section-2"]')!);
    expect(scrollSpy).toHaveBeenCalled();
    expect(window.location.hash).toBe('');
  });

  describe('a hero clip (above the injected body)', () => {
    const clipMetadata: HelpArticleMetadata = {
      ...metadata,
      heroMedia: {
        src: '/help/compliance/r/hero.mp4',
        poster: '/help/compliance/r/hero-poster.webp',
        alt: 'Hero clip',
        width: 1440,
        height: 900,
      },
    };

    it('plays from its play button', async () => {
      const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
      const { container } = renderBody('<p>x</p>', { metadata: clipMetadata });
      const button = container.querySelector('[data-media-play]') as HTMLElement;
      await act(async () => {
        fireEvent.click(button);
      });
      expect(play).toHaveBeenCalledTimes(1);
      play.mockRestore();
    });

    it('shows a new video when the window swaps one guide for another', () => {
      // A browser does not reload a <video> whose <source> changed.
      const { container, rerender } = renderBody('<p>x</p>', { metadata: clipMetadata });
      const first = container.querySelector('video');
      const other = { ...clipMetadata, heroMedia: { ...clipMetadata.heroMedia!, src: '/help/other/hero.mp4' } };
      rerender(
        <HelpArticleBody html="<p>y</p>" metadata={other} related={[]} communityId={1} onOpenArticle={vi.fn()} />,
      );
      const second = container.querySelector('video');
      expect(second?.querySelector('source')).toHaveAttribute('src', '/help/other/hero.mp4');
      expect(second).not.toBe(first);
    });

    it('starts playing once it is in view', () => {
      const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
      const observed: Element[] = [];
      let callback: IntersectionObserverCallback = () => {};
      const original = window.IntersectionObserver;
      window.IntersectionObserver = class {
        constructor(cb: IntersectionObserverCallback) {
          callback = cb;
        }
        observe(el: Element) {
          observed.push(el);
        }
        disconnect() {}
      } as unknown as typeof IntersectionObserver;
      try {
        const { container } = renderBody('<p>x</p>', { metadata: clipMetadata });
        const video = container.querySelector('video')!;
        expect(observed).toEqual([video]);
        callback([{ target: video, isIntersecting: true } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);
        expect(play).toHaveBeenCalledTimes(1);
      } finally {
        window.IntersectionObserver = original;
        play.mockRestore();
      }
    });
  });

  it('related guides push in-modal instead of navigating', () => {
    const { onOpenArticle } = renderBody('<p>x</p>', {
      related: [{ ...metadata, slug: 'other', title: 'Other guide', heroMedia: undefined }],
    });
    fireEvent.click(screen.getByRole('button', { name: /Other guide/ }));
    expect(onOpenArticle).toHaveBeenCalledWith('compliance', 'other');
  });
});
