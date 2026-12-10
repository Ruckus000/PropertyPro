// page-template:exempt — help center reading frame (page-anatomy spec §9)
import Link from 'next/link';
import { Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  HELP_FOCUS,
  HelpCenterShell,
  HelpSearchHiddenFields,
} from '@/components/help/center/help-center-shell';
import { HelpArticleRow, HelpRows } from '@/components/help/center/article-row';
import { articleHref, guideCount } from '@/lib/help/center';
import { loadHelpCenterPage } from '@/lib/help/center-page';
import { getHelpCategoryMeta } from '@/lib/help/category-meta';
import { getFeaturedForReader } from '@/lib/services/help-article-service';

interface HelpHomePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const TOPIC_PREVIEW = 4;

export default async function HelpHomePage({ searchParams }: HelpHomePageProps) {
  const page = await loadHelpCenterPage(await searchParams, '/help');
  const { context, reader, topics, copy, href } = page;
  const shell = page.shell({ currentPath: '/help', showHeaderSearch: false });
  const popular = getFeaturedForReader(reader, 6);

  return (
    <HelpCenterShell {...shell}>
      <header className="flex flex-col gap-3 border-b border-edge-strong pb-6">
        <p className="m-0 text-xs font-medium uppercase tracking-wide text-content-secondary">{copy.who}</p>
        <h1 className="m-0 text-balance font-display text-3xl font-medium tracking-tight text-content">
          {copy.heroTitle}
        </h1>
        <p className="m-0 max-w-prose text-pretty text-base text-content-secondary">{copy.blurb}</p>
        <form role="search" action="/help/search" method="get" className="relative flex max-w-xl items-center">
          <Search size={18} className="pointer-events-none absolute left-4 text-content-tertiary" aria-hidden="true" />
          <input
            type="search"
            name="q"
            aria-label="Search help"
            placeholder={copy.searchPlaceholder}
            className={cn(
              'h-12 w-full rounded-md border border-edge-control bg-surface-card pl-11 pr-4 text-base text-content placeholder:text-content-placeholder',
              HELP_FOCUS,
            )}
          />
          <HelpSearchHiddenFields scope={shell.searchScope} />
        </form>
      </header>

      {popular.length > 0 ? (
        <section aria-labelledby="help-popular" className="flex flex-col gap-1">
          <h2 id="help-popular" className="m-0 border-b border-edge-strong pb-2 text-lg font-semibold">
            Most-used guides
          </h2>
          <HelpRows>
            {popular.map((article) => (
              <HelpArticleRow
                key={article.slug}
                href={articleHref(article, context.communityId, reader)}
                title={article.title}
                description={article.description}
                topicLabel={getHelpCategoryMeta(article.category).label}
              />
            ))}
          </HelpRows>
        </section>
      ) : null}

      <section aria-labelledby="help-topics" className="flex flex-col gap-3">
        <h2 id="help-topics" className="m-0 text-lg font-semibold">
          All topics
        </h2>
        <div className="cq">
          <div className="grid grid-cols-1 gap-x-8 gap-y-8 cq-md:grid-cols-2">
            {topics.map((topic) => (
              <section key={topic.key} aria-label={topic.label} className="flex flex-col">
                <Link
                  href={href(`/help/${topic.key}`)}
                  className={cn(
                    'flex items-baseline gap-2 rounded-sm border-b border-edge-strong pb-2 text-content no-underline',
                    HELP_FOCUS,
                  )}
                >
                  <span className="flex-1 text-base font-semibold">{topic.label}</span>
                  <span className="text-xs text-content-tertiary">{guideCount(topic.articles.length)}</span>
                </Link>
                <ul className="m-0 flex list-none flex-col divide-y divide-edge p-0">
                  {topic.articles.slice(0, TOPIC_PREVIEW).map((article) => (
                    <li key={article.slug} className="py-2">
                      <Link
                        href={articleHref(article, context.communityId, reader)}
                        className={cn(
                          'rounded-sm text-sm text-content-link no-underline hover:text-content-link-hover hover:underline',
                          HELP_FOCUS,
                        )}
                      >
                        {article.title}
                      </Link>
                    </li>
                  ))}
                </ul>
                {topic.articles.length > TOPIC_PREVIEW ? (
                  <Link
                    href={href(`/help/${topic.key}`)}
                    className={cn(
                      'mt-1 rounded-sm text-sm font-semibold text-content-link no-underline hover:text-content-link-hover hover:underline',
                      HELP_FOCUS,
                    )}
                  >
                    All {topic.articles.length} guides →
                  </Link>
                ) : null}
              </section>
            ))}
          </div>
        </div>
      </section>

      <p className="m-0 flex flex-wrap gap-x-4 gap-y-1 text-sm text-content-secondary">
        <span>Can’t find what you need?</span>
        <Link
          href={`/help/contact?communityId=${context.communityId}`}
          className={cn('font-semibold text-content-link no-underline hover:underline', HELP_FOCUS)}
        >
          Contact support
        </Link>
        {context.membership.isAdmin ? (
          <Link
            href={`/help/manage?communityId=${context.communityId}`}
            className={cn('font-semibold text-content-link no-underline hover:underline', HELP_FOCUS)}
          >
            Manage your community’s FAQs
          </Link>
        ) : null}
      </p>
    </HelpCenterShell>
  );
}
