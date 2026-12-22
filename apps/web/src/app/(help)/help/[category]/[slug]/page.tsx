// page-template:exempt — help center reading frame (page-anatomy spec §9)
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { cn } from '@/lib/utils';
import { ArticleFeedback } from '@/components/help/article-feedback';
import { ArticleViewTracker } from '@/components/help/article-view-tracker';
import { HelpArticleDisclaimer } from '@/components/help/help-article-disclaimer';
import { HelpClipRegion } from '@/components/help/help-clip-region';
import { MediaFrame } from '@/components/help/media-frame';
import {
  HELP_FOCUS,
  HelpBreadcrumb,
  HelpCenterShell,
} from '@/components/help/center/help-center-shell';
import { HelpArticleRow, HelpRows } from '@/components/help/center/article-row';
import { TableOfContents } from '@/components/help/mdx-components';
import { extractTableOfContents } from '@/lib/help/toc';
import { HELP_ARTICLE_BODY_CLASS } from '@/components/help/article-body-class';
import { articleHref } from '@/lib/help/center';
import { loadHelpCenterPage } from '@/lib/help/center-page';
import { getHelpCategoryMeta } from '@/lib/help/category-meta';
import { resolveLegacyHelpSlug } from '@/lib/help/legacy-redirects';
import { helpQuery } from '@/lib/help/reader';
import { compileHelpArticle } from '@/lib/help/render-article';
import {
  findArticleForReader,
  getArticleForReader,
  type HelpArticleMetadata,
} from '@/lib/services/help-article-service';

interface HelpArticlePageProps {
  params: Promise<{ category: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const RELATED_LIMIT = 3;
const STATUTE_CHIP_LIMIT = 3;

export default async function HelpArticlePage({ params, searchParams }: HelpArticlePageProps) {
  const [{ category, slug }, resolvedSearchParams] = await Promise.all([params, searchParams]);
  const currentPath = `/help/${category}/${slug}`;
  const page = await loadHelpCenterPage(resolvedSearchParams, currentPath);
  const { context, reader, topics, copy, href } = page;

  const source = getArticleForReader(category, slug, reader);
  if (!source) {
    // Old URLs (the pre-2026-09 corpus) and articles that changed topic.
    const moved = findArticleForReader(resolveLegacyHelpSlug(category, slug, reader.section) ?? slug, reader);
    if (moved) redirect(articleHref(moved, context.communityId, reader));
    notFound();
  }

  const article = source.metadata;
  const content = await compileHelpArticle(source, reader, helpQuery(context.communityId, reader));
  const topic = topics.find((candidate) => candidate.key === article.category);
  const siblings = topic?.articles ?? [];
  const index = siblings.findIndex((candidate) => candidate.slug === article.slug);
  const previous = index > 0 ? siblings[index - 1] : undefined;
  const next = index >= 0 ? siblings[index + 1] : undefined;
  const related = article.relatedArticles
    .map((relatedSlug) => findArticleForReader(relatedSlug, reader))
    .filter((candidate): candidate is HelpArticleMetadata => !!candidate)
    .slice(0, RELATED_LIMIT);
  const categoryLabel = getHelpCategoryMeta(article.category).label;
  const toc = extractTableOfContents(source.rawContent, reader.communityType);
  const statutes = (article.statutes ?? []).slice(0, STATUTE_CHIP_LIMIT);

  return (
    <HelpCenterShell {...page.shell({ currentPath, currentTopic: article.category, currentArticle: article })}>
      <ArticleViewTracker
        communityId={context.communityId}
        articleSlug={article.slug}
        articleCategory={article.category}
      />
      <HelpBreadcrumb
        items={[
          { label: `Help for ${copy.labelLower}`, href: href('/help') },
          { label: categoryLabel, href: href(`/help/${article.category}`) },
        ]}
      />
      {/* `cq` on the wrapper: a container query never matches the container itself. */}
      <div className="cq">
      <div className="grid grid-cols-1 gap-x-8 gap-y-8 cq-md:grid-cols-[minmax(0,1fr)_13rem]">
        <div className="flex min-w-0 flex-col gap-8">
        <HelpClipRegion>
        <article className="flex max-w-[44rem] flex-col gap-5 text-content">
          <header className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-[0.375rem]">
              <span className="text-xs font-semibold uppercase tracking-[0.06em] text-content-secondary">
                {categoryLabel}
              </span>
              {statutes.map((statute) => (
                <Link
                  key={statute}
                  href={href(`/help/statutes/${encodeURIComponent(statute)}`)}
                  aria-label={`All guides that cite ${statute}`}
                  className={cn(
                    'inline-flex h-[1.375rem] items-center whitespace-nowrap rounded-full border border-edge px-2 text-xs font-medium text-content-secondary no-underline hover:bg-surface-hover',
                    HELP_FOCUS,
                  )}
                >
                  {statute}
                </Link>
              ))}
            </div>
            <h1 className="m-0 text-balance text-3xl font-semibold leading-[1.2] tracking-[-0.01em]">
              {article.title}
            </h1>
            <p className="m-0 text-pretty text-base leading-[1.55] text-content-secondary">{article.description}</p>
          </header>

          {article.heroMedia ? (
            <MediaFrame
              src={article.heroMedia.src}
              alt={article.heroMedia.alt}
              caption={article.heroMedia.caption}
              width={article.heroMedia.width}
              height={article.heroMedia.height}
              poster={article.heroMedia.poster}
            />
          ) : null}

          {/* Injected on every article, never authored — see HelpArticleDisclaimer. */}
          <HelpArticleDisclaimer variant="short" />

          <div className={cn(HELP_ARTICLE_BODY_CLASS, 'text-base')}>{content}</div>
        </article>
        </HelpClipRegion>

        <ArticleFeedback communityId={context.communityId} articleSlug={article.slug} articleCategory={article.category} />

        {/* The full notice, naming the statutes, after feedback. */}
        <HelpArticleDisclaimer variant="full" statutes={article.statutes ?? []} />

        {previous || next ? (
          <nav
            aria-label={`More in ${categoryLabel}`}
            className="flex flex-wrap justify-between gap-x-6 gap-y-2 border-t border-edge pt-4 text-sm"
          >
            {previous ? (
              <Link
                href={articleHref(previous, context.communityId, reader)}
                className={cn('rounded-sm font-medium text-content-link no-underline hover:underline', HELP_FOCUS)}
              >
                ← {previous.title}
              </Link>
            ) : (
              <span />
            )}
            {next ? (
              <Link
                href={articleHref(next, context.communityId, reader)}
                className={cn('rounded-sm text-right font-medium text-content-link no-underline hover:underline', HELP_FOCUS)}
              >
                {next.title} →
              </Link>
            ) : null}
          </nav>
        ) : null}
        </div>

        {toc.length > 0 || related.length > 0 ? (
          <aside aria-label="Article contents and related guides" className="flex flex-col gap-6 cq-md:sticky cq-md:top-[5.5rem] cq-md:self-start">
            <TableOfContents items={toc} className="hidden cq-md:flex" />
            {related.length > 0 ? (
              <section aria-labelledby="help-related" className="flex flex-col">
                <h2
                  id="help-related"
                  className="m-0 text-xs font-semibold uppercase tracking-wide text-content-tertiary"
                >
                  Related articles
                </h2>
                <HelpRows>
                  {related.map((candidate) => (
                    <HelpArticleRow
                      key={candidate.slug}
                      href={articleHref(candidate, context.communityId, reader)}
                      title={candidate.title}
                      description={candidate.description}
                      topicLabel={getHelpCategoryMeta(candidate.category).label}
                    />
                  ))}
                </HelpRows>
              </section>
            ) : null}
          </aside>
        ) : null}
      </div>
      </div>
    </HelpCenterShell>
  );
}
