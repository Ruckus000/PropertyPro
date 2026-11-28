'use client';

/**
 * The Community Board's shared frame. The layout checks the gates and wraps its
 * children in `BoardProvider`; each tab page then renders `BoardFrame`, which
 * is the page's `PageLayout` (title, one description, the page's own action)
 * with the Polls / Forum / Elections tabs in the layout's `tabs` slot.
 *
 * The forum thread page is a detail page and does not use this frame.
 */
import { createContext, useContext } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { MessagesSquare } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/shared/page-header';

interface BoardContextValue {
  communityId: number;
  electionsEnabled: boolean;
  /**
   * The plan and community type have elections but attorney review is not
   * complete. Not the same as !electionsEnabled: an apartment, or a plan
   * without voting, will never get elections, so it is not promised them.
   */
  electionsPendingReview: boolean;
}

const BoardContext = createContext<BoardContextValue | null>(null);

export function BoardProvider({
  communityId,
  electionsEnabled,
  electionsPendingReview,
  children,
}: BoardContextValue & { children: React.ReactNode }) {
  return (
    <BoardContext.Provider value={{ communityId, electionsEnabled, electionsPendingReview }}>
      {children}
    </BoardContext.Provider>
  );
}

function useBoardContext(): BoardContextValue {
  const value = useContext(BoardContext);
  if (!value) {
    // A tab page outside the layout would otherwise hide the Elections tab
    // without saying why.
    throw new Error('Board pages must render inside BoardProvider (the board layout).');
  }
  return value;
}

const BOARD_TABS = [
  {
    id: 'polls',
    label: 'Polls',
    href: (communityId: number) => `/communities/${communityId}/board/polls`,
  },
  {
    id: 'forum',
    label: 'Forum',
    href: (communityId: number) => `/communities/${communityId}/board/forum`,
  },
  {
    id: 'elections',
    label: 'Elections',
    href: (communityId: number) => `/communities/${communityId}/board/elections`,
  },
] as const;

export function isBoardTabActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

// The same underline tabs the Visitors page uses: the selected one is marked by
// an ink underline, heavier text and aria-current, not by a solid fill.
const TAB_BASE =
  'inline-flex min-h-11 items-center border-b-2 px-3 py-2 text-sm font-medium transition-colors duration-quick md:min-h-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus';
const TAB_ACTIVE = 'border-content font-semibold text-content';
const TAB_IDLE = 'border-transparent text-content-tertiary hover:text-content';

export function BoardTabs({
  communityId,
  electionsEnabled,
}: {
  communityId: number;
  electionsEnabled: boolean;
}) {
  const pathname = usePathname();
  const tabs = BOARD_TABS.filter((tab) => tab.id !== 'elections' || electionsEnabled);
  return (
    <nav
      className="flex flex-wrap items-center gap-1 border-b border-edge-strong"
      aria-label="Board sections"
    >
      {tabs.map((tab) => {
        const href = tab.href(communityId);
        const active = isBoardTabActive(pathname, href);
        return (
          <Link
            key={tab.id}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={cn(TAB_BASE, active ? TAB_ACTIVE : TAB_IDLE)}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

interface BoardFrameProps {
  /** 'rows' for the forum, 'cards' for polls and elections. */
  records: 'rows' | 'cards';
  /** One sentence for this tab. */
  description: string;
  /** The tab's own primary action, if it has one. */
  actions?: React.ReactNode;
  /** The Elections tab says why it is gated in its own body, so it skips the note. */
  omitPendingNote?: boolean;
  children: React.ReactNode;
}

const PENDING_NOTE = 'Elections appear after attorney review is complete.';

export function BoardFrame({
  records,
  description,
  actions,
  omitPendingNote = false,
  children,
}: BoardFrameProps) {
  const { communityId, electionsEnabled, electionsPendingReview } = useBoardContext();
  // While elections wait on attorney review the page says so; with elections
  // live, or never coming (apartment, no voting on the plan), it says nothing.
  const text = electionsPendingReview && !omitPendingNote ? `${description} ${PENDING_NOTE}` : description;
  return (
    <PageLayout
      template="list"
      records={records}
      header={
        <PageHeader title="Community Board" icon={<MessagesSquare />} description={text} actions={actions} />
      }
      tabs={<BoardTabs communityId={communityId} electionsEnabled={electionsEnabled} />}
    >
      {children}
    </PageLayout>
  );
}
