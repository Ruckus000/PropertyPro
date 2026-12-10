// page-template:exempt — help center reading frame (page-anatomy spec §9)
/**
 * Statute detail page — every article tagged with a given Florida statute
 * or bill reference. Links from the article-detail statute pills (made
 * clickable in WS5) and from /help/statutes index.
 *
 * The [ref] param is URL-decoded automatically by Next.js. We re-encode in
 * outbound links so the §-prefixed references survive a round-trip.
 */
import { notFound } from 'next/navigation';
import { HelpBreadcrumb, HelpCenterShell } from '@/components/help/center/help-center-shell';
import { HelpArticleRow, HelpRows } from '@/components/help/center/article-row';
import { articleHref } from '@/lib/help/center';
import { loadHelpCenterPage } from '@/lib/help/center-page';
import { getHelpCategoryMeta } from '@/lib/help/category-meta';
import { findArticlesByStatute } from '@/lib/services/help-article-service';

interface StatuteDetailPageProps {
  params: Promise<{ ref: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function StatuteDetailPage({ params, searchParams }: StatuteDetailPageProps) {
  const [{ ref }, resolvedSearchParams] = await Promise.all([params, searchParams]);
  const decodedRef = decodeURIComponent(ref);
  const page = await loadHelpCenterPage(resolvedSearchParams, `/help/statutes/${ref}`);
  const { context, reader, copy, href } = page;
  const articles = findArticlesByStatute(decodedRef, page.articles);

  if (articles.length === 0) {
    notFound();
  }

  // The type bar points at the index: a type with no citing guides would 404 on this ref.
  return (
    <HelpCenterShell {...page.shell({ currentPath: '/help/statutes' })}>
      <HelpBreadcrumb
        items={[
          { label: `Help for ${copy.labelLower}`, href: href('/help') },
          { label: 'Statutes & bills', href: href('/help/statutes') },
          { label: decodedRef },
        ]}
      />
      <header className="flex flex-col gap-2 border-b border-edge-strong pb-4">
        <h1 className="m-0 font-display text-3xl font-medium tracking-tight text-content">{decodedRef}</h1>
        <p className="m-0 text-base text-content-secondary">
          {articles.length === 1 ? '1 guide cites it.' : `${articles.length} guides cite it.`}
        </p>
      </header>
      <HelpRows>
        {articles.map((article) => (
          <HelpArticleRow
            key={`${article.category}/${article.slug}`}
            href={articleHref(article, context.communityId, reader)}
            title={article.title}
            description={article.description}
            topicLabel={getHelpCategoryMeta(article.category).label}
            readTimeMinutes={article.readTimeMinutes}
          />
        ))}
      </HelpRows>
    </HelpCenterShell>
  );
}
