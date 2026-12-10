/**
 * One help article as a row: ink title link, description, and a line of meta
 * (topic name and/or read time). Rows sit in a `HelpRows` list, separated by
 * hairlines. Shared by the help center's home, topic and search pages.
 */
import type { ReactNode } from 'react';
import Link from 'next/link';
import { RECORD_TITLE_LINK } from '@propertypro/ui/components/shared/record-row';
import { cn } from '@/lib/utils';
import { HELP_FOCUS } from '@/components/help/center/help-center-shell';

export function HelpRows({ children }: { children: ReactNode }) {
  return <ul className="m-0 flex list-none flex-col divide-y divide-edge p-0">{children}</ul>;
}

interface HelpArticleRowProps {
  href: string;
  title: string;
  description: string;
  /** Topic name, shown where the list mixes topics. */
  topicLabel?: string;
  readTimeMinutes?: number;
}

export function HelpArticleRow({ href, title, description, topicLabel, readTimeMinutes }: HelpArticleRowProps) {
  const meta = [topicLabel, readTimeMinutes ? `${readTimeMinutes} min read` : null].filter(Boolean);
  return (
    <li className="flex flex-col gap-1 py-3">
      <Link href={href} className={cn(RECORD_TITLE_LINK, 'text-base', HELP_FOCUS)}>
        {title}
      </Link>
      <p className="m-0 text-sm text-content-secondary">{description}</p>
      {meta.length > 0 ? <p className="m-0 text-xs text-content-tertiary">{meta.join(' · ')}</p> : null}
    </li>
  );
}
