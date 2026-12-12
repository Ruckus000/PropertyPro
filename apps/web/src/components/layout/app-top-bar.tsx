'use client';

/**
 * AppTopBar — the shell's one top bar, 3.75rem including its rule so it meets the
 * sidebar header's rule. One bar at every width, by CSS alone (both the menu and
 * the collapse button are in the DOM; the one that does not apply is display:none):
 *
 *   xl and up       collapse button · search · deadline · help · bell · profile
 *   md to xl        menu button · search · deadline · help · bell · profile
 *   below md        menu button · community name · search icon · bell · profile
 */
import type { ReactNode, RefObject } from 'react';
import { usePathname } from 'next/navigation';
import { CircleHelp, Menu, PanelLeft, Search } from 'lucide-react';
import type { CommunityRole } from '@propertypro/shared';
import { useHelpWidget } from '@/components/help/help-widget-provider';
import { NotificationBell } from '@/components/notifications/notification-bell';
import { isPmPortfolioPath } from './nav-config';
import { ProfileMenu } from './profile-menu';
import { useSidebar } from './sidebar-context';

interface AppTopBarProps {
  userName: string | null;
  userEmail: string | null;
  communityId: number | null;
  communityName: string | null;
  role: CommunityRole | null;
  isUnitOwner: boolean;
  designation: string | null;
  plan: string | null;
  onSearchOpen?: () => void;
  /** The drawer's opener; the shell returns focus here when the drawer closes. */
  menuButtonRef: RefObject<HTMLButtonElement | null>;
  /** The collapse button; takes focus when the drawer closes with the menu button hidden (viewport widened to xl). */
  collapseButtonRef?: RefObject<HTMLButtonElement | null>;
  /** "Next deadline", between search and Help from `md` up. */
  deadline?: ReactNode;
}

const iconButton =
  'items-center justify-center rounded-sm text-content-tertiary transition-colors duration-quick hover:bg-surface-muted hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus';

export function AppTopBar({
  userName,
  userEmail,
  communityId,
  communityName,
  role,
  isUnitOwner,
  designation,
  plan,
  onSearchOpen,
  menuButtonRef,
  collapseButtonRef,
  deadline,
}: AppTopBarProps) {
  const { expanded, toggleExpanded, mobileOpen, setMobileOpen } = useSidebar();
  const pathname = usePathname();
  const { toggle: toggleHelp, available: helpAvailable } = useHelpWidget();
  const phoneName = isPmPortfolioPath(pathname ?? '')
    ? 'All communities'
    : communityId === null
      ? 'PropertyPro'
      : (communityName ?? 'PropertyPro');

  return (
    <header data-print-hide className="flex h-[3.75rem] shrink-0 items-center border-b border-edge-strong bg-surface-card px-2 md:gap-3 md:px-6">
      <button
        type="button"
        ref={collapseButtonRef}
        onClick={toggleExpanded}
        aria-expanded={expanded}
        aria-label={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
        className={`${iconButton} -ml-2 mr-2 hidden size-8 shrink-0 xl:flex`}
      >
        <PanelLeft size={18} aria-hidden="true" />
      </button>
      <button
        type="button"
        ref={menuButtonRef}
        onClick={() => setMobileOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={mobileOpen}
        aria-label="Open navigation"
        className={`${iconButton} flex size-11 shrink-0 md:-ml-2 md:mr-2 md:size-8 xl:hidden`}
      >
        <Menu size={20} aria-hidden="true" />
      </button>

      <span className="min-w-0 flex-1 truncate font-display font-semibold text-content md:hidden">{phoneName}</span>

      <div role="search" className="flex min-w-0 flex-none md:min-w-[12rem] md:max-w-[24rem] md:flex-[1_1_12rem]">
        <button
          type="button"
          onClick={onSearchOpen}
          className="flex size-11 min-w-0 items-center justify-center gap-2 rounded-sm border border-transparent bg-surface-card px-0 text-sm text-content-secondary transition-colors duration-quick hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus md:h-8 md:w-full md:justify-start md:border-edge-control md:px-2"
          aria-label="Search documents, residents, meetings"
        >
          <Search size={16} aria-hidden="true" className="shrink-0" />
          <span className="hidden min-w-0 flex-1 truncate text-left md:block">
            Search documents, residents, meetings...
          </span>
          <kbd className="hidden shrink-0 text-xs font-medium text-content-tertiary md:inline-flex">⌘K</kbd>
        </button>
      </div>

      {deadline ? <div className="hidden min-w-0 md:flex md:empty:hidden">{deadline}</div> : null}

      <div className="ml-auto flex shrink-0 items-center md:gap-2">
        {helpAvailable && (
          <button
            type="button"
            onClick={toggleHelp}
            className={`${iconButton} hidden size-8 md:flex`}
            aria-label="Open help"
            title="Help (?)"
          >
            <CircleHelp size={18} aria-hidden="true" />
          </button>
        )}
        <NotificationBell communityId={communityId} />
        <ProfileMenu
          userName={userName}
          userEmail={userEmail}
          communityId={communityId}
          role={role}
          isUnitOwner={isUnitOwner}
          designation={designation}
          plan={plan}
        />
      </div>
    </header>
  );
}
