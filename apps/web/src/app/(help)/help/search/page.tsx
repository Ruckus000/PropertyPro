// page-template:exempt — help center reading frame (page-anatomy spec §9)
import Link from 'next/link';
import { captureException } from '@sentry/nextjs';
import { redirect } from 'next/navigation';
import { cn } from '@/lib/utils';
import {
  HELP_FOCUS,
  HelpBreadcrumb,
  HelpCenterShell,
} from '@/components/help/center/help-center-shell';
import { HelpArticleRow, HelpRows } from '@/components/help/center/article-row';
import { articleHref } from '@/lib/help/center';
import { loadHelpCenterPage } from '@/lib/help/center-page';
import { getHelpCategoryMeta } from '@/lib/help/category-meta';
import { resolveHelpViewerTokens } from '@/lib/help/viewer-role';
import { ensureFaqsExist, searchCommunityFaqs } from '@/lib/services/faq-service';
import { searchArticles } from '@/lib/services/help-article-service';

interface HelpSearchPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

export default async function HelpSearchPage({ searchParams }: HelpSearchPageProps) {
  const resolvedSearchParams = await searchParams;
  const page = await loadHelpCenterPage(resolvedSearchParams, '/help/search');
  const { context, reader, articles, copy, href } = page;
  const query = firstParam(resolvedSearchParams.q).trim();

  if (!query) redirect(href('/help'));

  const results = searchArticles(articles, query);
  // The FAQ search reads the community's database; its failure is not "no results".
  let faqs: Array<{ id: number; question: string; answer: string }> = [];
  let failed = false;
  try {
    await ensureFaqsExist(context.communityId);
    ({ hits: faqs } = await searchCommunityFaqs(
      context.communityId,
      query,
      resolveHelpViewerTokens(context.membership),
      10,
    ));
  } catch (error) {
    failed = true;
    // The query is deliberately not logged: it is the reader's own words.
    captureException(error, {
      tags: { page: 'help-search', phase: 'faq_search' },
      extra: { communityId: context.communityId },
    });
  }
  const total = results.length + faqs.length;
  const topicsLink = (
    <Link href={href('/help')} className={cn('rounded-sm font-semibold text-content-link no-underline hover:underline', HELP_FOCUS)}>
      Browse the topics
    </Link>
  );

  return (
    <HelpCenterShell {...page.shell({ currentPath: '/help/search', query })}>
      <HelpBreadcrumb items={[{ label: `Help for ${copy.labelLower}`, href: href('/help') }, { label: 'Search' }]} />
      <h1 className="m-0 border-b border-edge-strong pb-4 font-display text-2xl font-medium tracking-tight text-content">
        <span role="status">
          {total > 0
            ? `${total} result${total === 1 ? '' : 's'} for “${query}”`
            : failed
              ? `We couldn’t search for “${query}”`
              : `No guides match “${query}”`}
        </span>
      </h1>

      {failed ? (
        <p className="m-0 text-base text-content-secondary">
          {total > 0 ? (
            <>Your community’s answers couldn’t be searched. Try again in a moment.</>
          ) : (
            <>
              We couldn’t run that search. Try again in a moment. {topicsLink}.
            </>
          )}
        </p>
      ) : null}

      {results.length > 0 ? (
        <HelpRows>
          {results.map((article) => (
            <HelpArticleRow
              key={article.slug}
              href={articleHref(article, context.communityId, reader)}
              title={article.title}
              description={article.description}
              topicLabel={getHelpCategoryMeta(article.category).label}
              readTimeMinutes={article.readTimeMinutes}
            />
          ))}
        </HelpRows>
      ) : null}

      {faqs.length > 0 ? (
        <section aria-labelledby="help-faq-results" className="flex flex-col gap-1">
          <h2 id="help-faq-results" className="m-0 border-b border-edge-strong pb-2 text-lg font-semibold">
            Answers from your community
          </h2>
          <div className="flex flex-col divide-y divide-edge">
            {faqs.map((faq) => (
              <details key={faq.id} className="py-3">
                <summary className={cn('cursor-pointer rounded-sm text-base font-medium', HELP_FOCUS)}>
                  {faq.question}
                </summary>
                <p className="m-0 mt-2 whitespace-pre-line text-sm text-content-secondary">{faq.answer}</p>
              </details>
            ))}
          </div>
        </section>
      ) : null}

      {total === 0 && !failed ? (
        <p className="m-0 text-base text-content-secondary">
          Try a different word, such as {copy.noResultsSuggestion}. {topicsLink}, or{' '}
          <Link
            href={href('/help/contact')}
            className={cn('rounded-sm font-semibold text-content-link no-underline hover:underline', HELP_FOCUS)}
          >
            contact support
          </Link>
          .
        </p>
      ) : null}
    </HelpCenterShell>
  );
}
