// page-template:exempt — help center reading frame (page-anatomy spec §9)
import { notFound } from 'next/navigation';
import {
  HelpBreadcrumb,
  HelpCenterShell,
} from '@/components/help/center/help-center-shell';
import { HelpArticleRow, HelpRows } from '@/components/help/center/article-row';
import { articleHref, guideCount } from '@/lib/help/center';
import { loadHelpCenterPage } from '@/lib/help/center-page';

interface HelpTopicPageProps {
  params: Promise<{ category: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function HelpTopicPage({ params, searchParams }: HelpTopicPageProps) {
  const [{ category }, resolvedSearchParams] = await Promise.all([params, searchParams]);
  const page = await loadHelpCenterPage(resolvedSearchParams, `/help/${category}`);
  const { context, reader, topics, copy, href } = page;

  // A topic the reader has nothing in (another section's, or another
  // community type's) is not found, rather than an empty list.
  const topic = topics.find((candidate) => candidate.key === category);
  if (!topic) notFound();

  return (
    <HelpCenterShell {...page.shell({ currentPath: `/help/${category}`, currentTopic: category })}>
      <HelpBreadcrumb items={[{ label: `Help for ${copy.labelLower}`, href: href('/help') }, { label: topic.label }]} />
      <header className="flex flex-col gap-2 border-b border-edge-strong pb-4">
        <h1 className="m-0 font-display text-3xl font-medium tracking-tight text-content">{topic.label}</h1>
        <p className="m-0 text-base text-content-secondary">
          {guideCount(topic.articles.length)} for {copy.labelLower}
        </p>
      </header>
      <HelpRows>
        {topic.articles.map((article) => (
          <HelpArticleRow
            key={article.slug}
            href={articleHref(article, context.communityId, reader)}
            title={article.title}
            description={article.description}
            readTimeMinutes={article.readTimeMinutes}
          />
        ))}
      </HelpRows>
    </HelpCenterShell>
  );
}
