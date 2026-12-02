'use client';

/**
 * AppShell — Authenticated layout shell with sidebar + top bar.
 *
 * Composition:
 *   ┌──────────┬──────────────────────┐
 *   │ Sidebar  │ TopBar               │
 *   │          ├──────────────────────┤
 *   │          │ <main> (scrollable)  │
 *   │          │   {children}         │
 *   │          │                      │
 *   └──────────┴──────────────────────┘
 *
 * One navigation at every width, on every signed-in page (community, PM portfolio
 * and no-community alike): the sidebar from 768px up (its form, rail or full, is
 * CSS inside AppSidebar), and below 768px the drawer. The menu button also opens
 * the drawer from 768 to 1279, where the rail has no labels on touch. The drawer
 * closes on navigation, Escape, the scrim and its Close button, on a path change
 * by other means, and when the viewport reaches 1280px, where the menu button is
 * gone and the full sidebar takes over.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { resolveLifecycleState } from '@propertypro/shared';
import type { CommunityRole, CommunityFeatures, CommunityType } from '@propertypro/shared';
import type { ResourceAccessMap } from '@/lib/db/access-control';
import { AppSidebar } from './app-sidebar';
import { AppTopBar } from './app-top-bar';
import { isPmPortfolioPath } from './nav-config';
import { showsNextDeadline } from './sidebar-model';
import { useNextDeadlineFreshness } from '@/hooks/use-next-deadline';
import { PageContainer, PAGE_GUTTER_X } from './page-container';
import { ShellBreadcrumbs } from './shell-breadcrumbs';
import { PageAsOfProvider } from './page-as-of';
import type { NavState } from './nav-cookie';
import { SidebarProvider, useSidebar } from './sidebar-context';
import { HelpWidgetProvider } from '@/components/help/help-widget-provider';
import { HelpWidget } from '@/components/help/help-widget';
import { HelpDeepLinkHandler } from '@/components/help/help-deep-link-handler';
import { FreeAccessBanner } from '@/components/banners/free-access-banner';
import { SubscriptionBillingBanners } from '@/components/billing/subscription-billing-banners';
import { DemoTrialBanner } from '@/components/demo/DemoTrialBanner';
import type { DemoDetectionResult } from '@/lib/demo/detect-demo-info';
import { isSearchShortcut } from '@/lib/utils/search-shortcut';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';

interface HelpDocsModalProps {
  communityId: number;
  flagEnabled: boolean;
}

const HelpDocsModal = dynamic<HelpDocsModalProps>(
  () => import('@/components/help/help-docs-modal').then((m) => m.HelpDocsModal),
  { ssr: false },
);

const HELP_DOCS_MODAL_ENABLED =
  process.env.NEXT_PUBLIC_HELP_DOCS_MODAL_ENABLED === 'true';

interface LazyCommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  communityId: number | null;
  role: CommunityRole | null;
  isUnitOwner: boolean;
  designation: string | null;
  features: CommunityFeatures | null;
  resourceAccess: ResourceAccessMap | null;
  enableGlobalShortcut?: boolean;
}

const loadCommandPalette = () =>
  import('@/components/command-palette').then((module) => module.CommandPalette);

const LazyCommandPalette = dynamic<LazyCommandPaletteProps>(loadCommandPalette, {
  ssr: false,
  loading: () => null,
});

interface LazyNextDeadlineProps {
  variant: 'bar' | 'drawer';
  communityId: number;
  onNavigate?: () => void;
}

// Its own chunk, fetched only for a viewer who sees the chip. The loading box is
// the chip's height, so the bar does not move when the chunk arrives.
const LazyNextDeadline = dynamic<LazyNextDeadlineProps>(
  () => import('./next-deadline').then((m) => m.NextDeadline),
  { ssr: false, loading: () => <span aria-hidden="true" className="block h-8 w-72 max-w-full lg:w-96" /> },
);

/** Renders nothing; keeps the chip's answer from going stale across navigations (see the hook). */
function NextDeadlineFreshness({ communityId, pathname }: { communityId: number; pathname: string }) {
  useNextDeadlineFreshness(communityId, pathname);
  return null;
}

export interface AppShellUser {
  id: string;
  fullName: string | null;
  email: string | null;
}

export interface AppShellCommunity {
  id: number;
  name: string;
  type: CommunityType;
  plan: string | null;
  /** IANA zone the community's dates are read in. */
  timezone: string;
}

interface AppShellProps {
  children: ReactNode;
  user: AppShellUser | null;
  community: AppShellCommunity | null;
  role: CommunityRole | null;
  isUnitOwner?: boolean;
  designation?: string | null;
  features: CommunityFeatures | null;
  resourceAccess: ResourceAccessMap | null;
  subscriptionStatus?: string | null;
  subscriptionCanceledAt?: Date | null;
  subscriptionCurrentPeriodEndAt?: Date | null;
  isDemo?: boolean;
  freeAccessExpiresAt?: Date | null;
  demoInfo?: DemoDetectionResult | null;
  /** Served on a community's own subdomain; see `isCommunitySubdomainHost`. */
  onTenantHost?: boolean;
  /** The saved sidebar choice read from the `pp_nav` cookie; null when absent or unreadable. */
  initialNav: NavState | null;
}

function ShellInner({ children, user, community, role, isUnitOwner, designation, features, resourceAccess, subscriptionStatus, subscriptionCanceledAt, subscriptionCurrentPeriodEndAt, isDemo, freeAccessExpiresAt, demoInfo, onTenantHost = false }: AppShellProps) {
  // `features` is NOT narrowed for a lapsed community — it is the full
  // type-and-plan set, same as any other state. The sidebar therefore cannot
  // infer the lapse from it and needs this flag: its type-gate filter reads raw
  // type features, and its plan-lock branch no-ops entirely when the plan is
  // null, which cancellation makes it.
  //
  // Raw lapse state, deliberately — AppSidebar combines it with the role,
  // because the API gates on the actor (see `lapsedAdmin` there).
  const isLapsed =
    resolveLifecycleState({
      subscriptionStatus: subscriptionStatus ?? null,
      subscriptionCanceledAt: subscriptionCanceledAt ?? null,
      freeAccessExpiresAt: freeAccessExpiresAt ?? null,
    }) === 'lapsed';
  const { mobileOpen, setMobileOpen } = useSidebar();
  const pathname = usePathname() ?? '';
  // Not mounted at all for anyone else, so there is no request for them.
  const showDeadline =
    community !== null &&
    showsNextDeadline({
      communityId: community.id,
      portfolio: isPmPortfolioPath(pathname),
      role,
      isUnitOwner: isUnitOwner ?? false,
      designation: designation ?? null,
      communityType: community.type,
      isLapsed,
    });
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const collapseButtonRef = useRef<HTMLButtonElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchReady, setSearchReady] = useState(false);

  // Escape, the scrim and Close are the Sheet's own (Radix): a document Escape
  // listener here would also close the drawer when Escape was meant for a dialog
  // or popover opened from inside it.

  // Browser Back (or any navigation that is not a click on a drawer link) closes it.
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname, setMobileOpen]);

  // At 1280px the menu button is gone and the full sidebar is in the page: an open
  // drawer would be left with an inert page and no button to explain it. Subscribed
  // only while open.
  useEffect(() => {
    if (!mobileOpen || typeof window.matchMedia !== 'function') return;
    const wide = window.matchMedia('(min-width: 1280px)');
    if (wide.matches) {
      setMobileOpen(false);
      return;
    }
    const onChange = (event: { matches: boolean }) => {
      if (event.matches) setMobileOpen(false);
    };
    wide.addEventListener('change', onChange);
    return () => wide.removeEventListener('change', onChange);
  }, [mobileOpen, setMobileOpen]);

  const closeMobileNav = useCallback(() => setMobileOpen(false), [setMobileOpen]);
  const openSearch = useCallback(() => {
    setSearchReady(true);
    setSearchOpen(true);
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (!isSearchShortcut(event)) {
        return;
      }

      event.preventDefault();
      setSearchReady(true);
      setSearchOpen((currentOpen) => !currentOpen);
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (searchReady) {
      return;
    }

    if (typeof window === 'undefined') {
      return;
    }

    const requestIdle = globalThis.requestIdleCallback?.bind(globalThis);
    const cancelIdle = globalThis.cancelIdleCallback?.bind(globalThis);

    if (requestIdle && cancelIdle) {
      const idleId = requestIdle(() => {
        setSearchReady(true);
      }, { timeout: 2000 });

      return () => cancelIdle(idleId);
    }

    const timeoutId = globalThis.setTimeout(() => {
      setSearchReady(true);
    }, 1500);

    return () => globalThis.clearTimeout(timeoutId);
  }, [searchReady]);

  // One prop set for both AppSidebar instances (desktop and drawer): the shell's
  // chunk counts against the web aggregate perf budget, and each inline copy cost ~0.4 KiB.
  const sidebarProps = {
    communityId: community?.id ?? null,
    communityName: community?.name ?? null,
    communityType: community?.type ?? null,
    role,
    isUnitOwner: isUnitOwner ?? false,
    designation: designation ?? null,
    features,
    isLapsed,
    plan: community?.plan ?? null,
    onTenantHost,
  };

  return (
    <div data-app-shell className="flex h-screen overflow-hidden bg-surface-page">
      {showDeadline && community ? <NextDeadlineFreshness communityId={community.id} pathname={pathname} /> : null}
      {/* The desktop sidebar: one instance, from 768px up. */}
      <div className="hidden md:block">
        <AppSidebar {...sidebarProps} />
      </div>

      {/* The drawer: a second instance that exists only while open. */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent
          side="left"
          aria-describedby={undefined}
          className="w-[18rem] max-w-[calc(100vw-3rem)] gap-0 p-0 sm:max-w-[calc(100vw-3rem)] [&>button]:hidden"
          onCloseAutoFocus={(event) => {
            // No Radix trigger opened it, so focus goes back by hand. Widened to xl,
            // the menu button is display:none, so the control that replaced it gets focus.
            event.preventDefault();
            const menu = menuButtonRef.current;
            const target = menu && getComputedStyle(menu).display !== 'none' ? menu : collapseButtonRef.current;
            target?.focus();
          }}
        >
          <SheetTitle className="sr-only">Navigation menu</SheetTitle>
          <div className="flex h-full min-h-0 flex-col">
            <AppSidebar
              form="drawer"
              onNavigate={closeMobileNav}
              onClose={closeMobileNav}
              top={showDeadline && community ? <LazyNextDeadline variant="drawer" communityId={community.id} onNavigate={closeMobileNav} /> : undefined}
              {...sidebarProps}
            />
          </div>
        </SheetContent>
      </Sheet>

      {/* Main content area — inert only while the drawer is open */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden" inert={mobileOpen || undefined}>
        <AppTopBar
          userName={user?.fullName ?? null}
          userEmail={user?.email ?? null}
          communityId={community?.id ?? null}
          communityName={community?.name ?? null}
          role={role}
          isUnitOwner={isUnitOwner ?? false}
          designation={designation ?? null}
          plan={community?.plan ?? null}
          onSearchOpen={openSearch}
          menuButtonRef={menuButtonRef}
          collapseButtonRef={collapseButtonRef}
          deadline={showDeadline && community ? <LazyNextDeadline variant="bar" communityId={community.id} /> : undefined}
        />
        <ShellBreadcrumbs role={role} community={community} features={features} />
        <SubscriptionBillingBanners
          role={role}
          communityId={community?.id ?? null}
          subscriptionStatus={subscriptionStatus ?? null}
          subscriptionCanceledAt={subscriptionCanceledAt ?? null}
          subscriptionCurrentPeriodEndAt={subscriptionCurrentPeriodEndAt ?? null}
          freeAccessExpiresAt={freeAccessExpiresAt ?? null}
          isDemo={isDemo ?? false}
        />
        {freeAccessExpiresAt && (
          <div className={`${PAGE_GUTTER_X} pt-4`}>
            <FreeAccessBanner expiresAt={freeAccessExpiresAt} />
          </div>
        )}
        <main
          id="main-content"
          className="flex-1 overflow-y-auto"
        >
          <PageContainer className="relative">
            {children}
          </PageContainer>
        </main>
      </div>

      {searchReady && (
        <LazyCommandPalette
          open={searchOpen}
          onOpenChange={setSearchOpen}
          communityId={community?.id ?? null}
          role={role}
          isUnitOwner={isUnitOwner ?? false}
          designation={designation ?? null}
          features={features}
          resourceAccess={resourceAccess}
          enableGlobalShortcut={false}
        />
      )}

      {demoInfo && (
        <DemoTrialBanner
          isDemoMode={demoInfo.isDemoMode}
          currentRole={demoInfo.currentRole}
          slug={demoInfo.slug}
          status={demoInfo.status}
          trialEndsAt={demoInfo.trialEndsAt}
          demoExpiresAt={demoInfo.demoExpiresAt}
          communityType={demoInfo.communityType}
        />
      )}
    </div>
  );
}

export function AppShell(props: AppShellProps) {
  const communityId = props.community?.id ?? 0;
  const canShowHelpModal =
    HELP_DOCS_MODAL_ENABLED && props.role != null && communityId > 0;

  return (
    <SidebarProvider initialNav={props.initialNav}>
      <HelpWidgetProvider>
        <PageAsOfProvider>
          <ShellInner {...props} />
        </PageAsOfProvider>
        <HelpWidget communityId={communityId} />
        {/* HelpDeepLinkHandler is gated on the same flag as HelpDocsModal —
            without it, a ?help=cat/slug deep link would call openArticle()
            and trigger the legacy <HelpWidget/> drawer to open to its search
            list (not the article), producing a confusing UX during the
            Phase A → Phase B transition. */}
        {canShowHelpModal && (
          <>
            <HelpDocsModal communityId={communityId} flagEnabled />
            <HelpDeepLinkHandler />
          </>
        )}
      </HelpWidgetProvider>
    </SidebarProvider>
  );
}
