// page-template:exempt — help center reading frame (page-anatomy spec §9)
/**
 * Statute reverse-index page (WS5).
 *
 * Lists every distinct Florida statute / bill reference that appears in any
 * help article frontmatter, sorted by frequency. Each entry links to the
 * detail page at /help/statutes/[ref].
 *
 * The data source is the MDX frontmatter `statutes` array — same field the
 * article detail page renders as a colored pill. The frontmatter schema
 * enforces format at PR time (`§NNN.NNN…` or `HB|SB NNNN`).
 */
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { HelpBreadcrumb, HelpCenterShell } from '@/components/help/center/help-center-shell';
import { HELP_TITLE_LINK } from '@/components/help/center/help-focus';
import { HelpRows } from '@/components/help/center/article-row';
import { guideCount } from '@/lib/help/center';
import { loadHelpCenterPage } from '@/lib/help/center-page';
import { listAllStatutes } from '@/lib/services/help-article-service';

interface StatutesIndexPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function StatutesIndexPage({ searchParams }: StatutesIndexPageProps) {
  const resolvedSearchParams = await searchParams;
  const page = await loadHelpCenterPage(resolvedSearchParams, '/help/statutes');
  const { copy, href } = page;
  // Only statutes the reader has guides for — the detail page would 404 otherwise.
  const statutes = listAllStatutes(page.articles);

  return (
    <HelpCenterShell {...page.shell({ currentPath: '/help/statutes' })}>
      <HelpBreadcrumb
        items={[{ label: `Help for ${copy.labelLower}`, href: href('/help') }, { label: 'Statutes & bills' }]}
      />
      <header className="flex flex-col gap-2 border-b border-edge-strong pb-4">
        <h1 className="m-0 font-display text-3xl font-medium tracking-tight text-content">Statutes &amp; bills</h1>
        <p className="m-0 text-base text-content-secondary">
          Every Florida statute and bill referenced in our guides. Select one to see all articles tagged with it.
        </p>
      </header>
      {statutes.length === 0 ? (
        <p className="m-0 text-base text-content-secondary">No statute references found in the help corpus.</p>
      ) : (
        <HelpRows>
          {statutes.map(({ ref, count }) => (
            <li key={ref} className="flex flex-col gap-1 py-3">
              <Link
                href={href(`/help/statutes/${encodeURIComponent(ref)}`)}
                className={cn(HELP_TITLE_LINK, 'font-mono text-base')}
              >
                {ref}
              </Link>
              <p className="m-0 text-xs text-content-tertiary">{guideCount(count)}</p>
            </li>
          ))}
        </HelpRows>
      )}
    </HelpCenterShell>
  );
}
