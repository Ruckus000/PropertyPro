'use client';

/**
 * AppSidebar — the web app's own sidebar, in three forms: the full sidebar, the
 * rail and the drawer. The container: it builds the list (sidebar-model.ts),
 * owns the dialogs a row can open, prefetches on hover and focus, and draws the
 * header (SidebarTenantSwitcher) and the list (SidebarList).
 *
 * The form is CSS alone. The root carries `data-form` and `data-expanded`; the
 * `nav-full:` / `nav-rail:` variants (tailwind.config.ts) read them, so the
 * server's HTML is right for both and no window width decides anything here.
 * `auto` is the rail from 768 to 1279 and the saved choice from 1280; `rail`
 * pins the rail (the site editor); `drawer` is the second instance the phone
 * drawer mounts. The desktop instance is hidden below 768 by its wrapper.
 *
 * Plan-locked rows open an UpgradeDialog and, with no community in scope, rows
 * open the community picker; neither calls `onNavigate`, because in the drawer
 * that closes the Sheet and takes the dialog with it.
 */
import { useRef, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { prefetchNavData } from './nav-prefetch';
import {
  resolvePlanId,
  type CommunityRole,
  type CommunityFeatures,
  type CommunityType,
  type PlanId,
} from '@propertypro/shared';
import { isPmPortfolioPath, resolveLapsedAdmin } from './nav-config';
import { buildSidebarModel, type SidebarRow } from './sidebar-model';
import { SidebarList, type SidebarForm } from './sidebar-list';
import { useNavBadges } from './use-nav-badges';
import { usePortfolioTemplates } from '@/hooks/use-portfolio-templates';
import { useSidebar } from './sidebar-context';
import { SidebarTenantSwitcher } from './sidebar-tenant-switcher';
import { UpgradeDialog } from '../billing/upgrade-dialog';

/**
 * Only ever needed when the shell has no community in scope — a rare state that
 * the middleware actively redirects away from. Loading it lazily keeps it out of
 * the sidebar chunk, which the perf-budgeted /pm/website-editor route pulls in.
 */
const CommunityPickerDialog = dynamic(
  () => import('./community-picker-dialog').then((m) => m.CommunityPickerDialog),
  { ssr: false },
);

/** How long "this plan has Templates" counts as fresh across navigations. */
const TEMPLATES_STALE_MS = 5 * 60 * 1000;

interface AppSidebarProps {
  communityId: number | null;
  communityName: string | null;
  communityType: CommunityType | null;
  role: CommunityRole | null;
  /** True when the current user is a unit owner — used to distinguish owner vs tenant within `resident`. */
  isUnitOwner?: boolean;
  /** Board designation (BoardDesignation value); null when not on the board. */
  designation?: string | null;
  features: CommunityFeatures | null;
  /**
   * Grace window expired (canceled AND past the 7-day paid grace).
   *
   * On its own this does NOT determine what the nav should hide, because
   * `requireEntitledForAdminRead` gates on the *actor*, not the surface: the
   * same documents route returns 200 for a resident and 403 for a manager on
   * the same lapsed community. The sidebar therefore combines this with the
   * role — see `lapsedAdmin` below.
   */
  isLapsed?: boolean;
  plan: string | null;
  /** 'auto' (default), 'rail' (pinned) or 'drawer' (the phone drawer's instance). */
  form?: SidebarForm;
  /** A link was followed (the drawer closes itself with it). */
  onNavigate?: () => void;
  /** The drawer's Close button. */
  onClose?: () => void;
  /** Drawer only: drawn between the header and the list. */
  top?: ReactNode;
  /**
   * Served on a community's own subdomain (`isCommunitySubdomainHost`,
   * computed server-side in the authenticated layout). The community picker
   * dialog then links cross-host, because there the host wins over
   * `?communityId=`.
   */
  onTenantHost?: boolean;
}

export function AppSidebar({
  communityId,
  communityName,
  communityType,
  role,
  isUnitOwner = false,
  designation = null,
  features,
  isLapsed = false,
  plan,
  form = 'auto',
  onNavigate,
  onClose,
  top,
  onTenantHost = false,
}: AppSidebarProps) {
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { expanded, isGroupClosed, toggleGroup } = useSidebar();
  const [upgradeFor, setUpgradeFor] = useState<{
    featureKey: keyof CommunityFeatures | null;
    upgradePlanId: PlanId | null;
  } | null>(null);
  const [pickerFor, setPickerFor] = useState<{
    label: string;
    href: (communityId: number) => string;
  } | null>(null);

  // The row that opened a dialog. Radix has no Trigger to return focus to, so the
  // dialogs hand focus back to it by hand when they close.
  const openerRef = useRef<HTMLElement | null>(null);
  const returnFocus = (event: Event) => {
    event.preventDefault();
    openerRef.current?.focus();
  };

  const resolvedPlanId = plan ? resolvePlanId(plan) : null;

  // Badge counts: the reads and their enablement rules live in use-nav-badges.ts.
  // On the portfolio pages neither applies.
  const badges = useNavBadges({
    communityId,
    role,
    communityType,
    features,
    isPmContext: isPmPortfolioPath(pathname),
    lapsedAdmin: resolveLapsedAdmin(isLapsed, role),
  });

  // Templates is a plan feature. The Templates page's own read answers 403
  // without access, so the row shows only on success: loading, 403 and any other
  // error all leave it out. Asked on portfolio pages only; shares the page's cache.
  const onPortfolio = isPmPortfolioPath(pathname);
  const templatesQ = usePortfolioTemplates({ enabled: onPortfolio, retry: false, staleTime: TEMPLATES_STALE_MS });

  // Who sees what, and where each row goes, is a plain function (sidebar-model.ts).
  const model = buildSidebarModel({
    pathname,
    communityId,
    communityType,
    role,
    isUnitOwner,
    designation,
    features,
    planId: resolvedPlanId,
    isLapsed,
    badges,
    portfolioTemplates: onPortfolio && templatesQ.isSuccess,
  });

  // Neither branch calls onNavigate(): in the drawer that closes the Sheet,
  // which unmounts this sidebar and takes the dialog with it.
  const openDialog = (row: SidebarRow, opener: HTMLElement) => {
    openerRef.current = opener;
    if (row.action === 'upgrade' && row.upgrade) {
      setUpgradeFor({ featureKey: row.upgrade.featureKey, upgradePlanId: row.upgrade.planId });
    } else if (row.action === 'pick' && row.pick) {
      setPickerFor({ label: row.label, href: row.pick });
    }
  };

  const drawer = form === 'drawer';

  return (
    <div
      data-form={form}
      data-expanded={String(expanded)}
      className={cn(
        'flex h-full min-h-0 flex-col bg-surface-card',
        drawer ? 'w-full' : 'w-14 border-r border-edge-strong nav-full:w-[14.25rem]',
      )}
    >
      {/* Same height as the top bar, rule included, so the two rules meet. */}
      <div className="flex h-[3.75rem] shrink-0 items-center border-b border-edge-strong">
        <div className="h-full min-w-0 flex-1">
          <SidebarTenantSwitcher communityId={communityId} communityName={communityName} mode={model.mode} />
        </div>
        {drawer && (
          <button
            type="button"
            aria-label="Close navigation"
            onClick={onClose}
            className="grid size-11 shrink-0 place-items-center rounded-sm text-content-secondary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        )}
      </div>
      {top}
      <SidebarList
        model={model}
        form={form}
        isGroupClosed={isGroupClosed}
        onToggleGroup={toggleGroup}
        onAction={openDialog}
        onNavigate={onNavigate}
        onPrefetch={(href) => prefetchNavData(queryClient, href, communityId)}
      />
      <UpgradeDialog
        open={upgradeFor !== null}
        onOpenChange={(open) => {
          if (!open) setUpgradeFor(null);
        }}
        featureKey={upgradeFor?.featureKey ?? null}
        upgradePlanId={upgradeFor?.upgradePlanId ?? null}
        currentPlanId={resolvedPlanId}
        currentPlanRaw={plan}
        role={role}
        communityType={communityType}
        isUnitOwner={isUnitOwner}
        communityId={communityId}
        onCloseAutoFocus={returnFocus}
      />
      {model.mode === 'none' && (
        <CommunityPickerDialog
          open={pickerFor !== null}
          onOpenChange={(open) => {
            if (!open) setPickerFor(null);
          }}
          itemLabel={pickerFor?.label ?? null}
          buildDestination={pickerFor?.href ?? null}
          onTenantHost={onTenantHost}
          onCloseAutoFocus={returnFocus}
        />
      )}
    </div>
  );
}
