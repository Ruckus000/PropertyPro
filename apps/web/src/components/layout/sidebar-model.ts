/**
 * The sidebar's list as a plain function: who sees which rows, in which groups,
 * with what destination, count and accessible name. No React, no window, no
 * hooks, so the same answer can feed the full sidebar, the rail and the drawer,
 * and a test can pin it for every viewer without rendering anything.
 *
 * Gates are NOT decided here: role, feature and plan visibility come from
 * `getVisibleItemsWithPlanGate` in nav-config.ts. This file only shapes the
 * result into rows.
 */
import type { LucideIcon } from 'lucide-react';
import { hasBoardDesignation, isAdminRole } from '@propertypro/shared';
import type { CommunityFeatures, CommunityRole, CommunityType, PlanId } from '@propertypro/shared';
import {
  NAV_ITEMS,
  NAV_SECTIONS,
  PORTFOLIO_NAV_ITEMS,
  buildSlimNavSections,
  getActiveItemId,
  getVisibleItemsWithPlanGate,
  isPmPortfolioPath,
  resolveDashboardHref,
  resolveLapsedAdmin,
  resolveNavItemHref,
  shouldUseSlimNav,
  type NavItemConfig,
  type NavItemWithGateStatus,
  type NavSection,
} from './nav-config';
import type { NavBadges } from './use-nav-badges';

export interface SidebarRow {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Set only for action 'link'. */
  href: string | null;
  /** link: navigate. upgrade: open the upgrade dialog. pick: open the community picker. */
  action: 'link' | 'upgrade' | 'pick';
  /** Shown only on a link row; 0 hides it. */
  count: number;
  countLabel: string | null;
  /** 'Directory, 1 pending join request' | 'Leases, included in a higher plan' | the label. */
  accessibleName: string;
  /** action 'pick': the destination once a community is chosen. */
  pick: ((communityId: number) => string) | null;
  /** action 'upgrade': what the dialog should offer. */
  upgrade: { featureKey: keyof CommunityFeatures | null; planId: PlanId | null } | null;
}

export interface SidebarGroup {
  label: string | null;
  rows: SidebarRow[];
}

export interface SidebarModel {
  mode: 'community' | 'portfolio' | 'none';
  groups: SidebarGroup[];
  activeId: string | null;
}

export interface SidebarModelInput {
  pathname: string;
  communityId: number | null;
  communityType: CommunityType | null;
  role: CommunityRole | null;
  isUnitOwner: boolean;
  designation: string | null;
  features: CommunityFeatures | null;
  planId: PlanId | null;
  isLapsed: boolean;
  badges: NavBadges;
  /**
   * Portfolio pages only: the user's plan has portfolio templates. Templates is a
   * plan feature and the page is an upgrade wall without it, so the row is shown
   * only when this is true (loading and errors count as false). Default false.
   */
  portfolioTemplates?: boolean;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function countFor(item: NavItemConfig, badges: NavBadges): { count: number; countLabel: string | null } {
  if (item.badgeSignal === 'pendingJoinRequests' && badges.pendingJoinRequests > 0) {
    return {
      count: badges.pendingJoinRequests,
      countLabel: `${plural(badges.pendingJoinRequests, 'pending join request', 'pending join requests')}`,
    };
  }
  if (item.badgeSignal === 'missingRecords' && badges.missingRecords > 0) {
    return {
      count: badges.missingRecords,
      countLabel: plural(badges.missingRecords, 'missing record', 'missing records'),
    };
  }
  return { count: 0, countLabel: null };
}

function portfolioModel(input: SidebarModelInput): SidebarModel {
  const items = PORTFOLIO_NAV_ITEMS.filter(
    (item) => item.id !== 'portfolio-templates' || input.portfolioTemplates === true,
  );
  const rows: SidebarRow[] = items.map((item) => ({
    id: item.id,
    label: item.label,
    icon: item.icon,
    href: resolveNavItemHref(item, input.communityId, true),
    action: 'link',
    count: 0,
    countLabel: null,
    accessibleName: item.label,
    pick: null,
    upgrade: null,
  }));
  return {
    mode: 'portfolio',
    groups: [{ label: null, rows }],
    activeId: getActiveItemId(items, input.pathname),
  };
}

export function buildSidebarModel(input: SidebarModelInput): SidebarModel {
  // A portfolio page wins even when a community happens to be in scope.
  if (isPmPortfolioPath(input.pathname)) return portfolioModel(input);

  const { communityId, role, features, planId } = input;
  // With no community in scope a row cannot build a real destination, so it
  // opens the picker and keeps the destination instead.
  const needsPicker = communityId === null;
  const lapsedAdmin = resolveLapsedAdmin(input.isLapsed, role);

  const visible: NavItemWithGateStatus[] = getVisibleItemsWithPlanGate(
    NAV_ITEMS,
    role,
    features,
    input.communityType,
    planId,
    input.isUnitOwner,
    lapsedAdmin,
    input.designation,
  );
  const visibleById = new Map(visible.map((item) => [item.id, item] as const));
  const sections: readonly NavSection[] = shouldUseSlimNav(role, planId)
    ? buildSlimNavSections(visibleById, NAV_SECTIONS)
    : NAV_SECTIONS;

  const toRow = (item: NavItemWithGateStatus): SidebarRow => {
    const action: SidebarRow['action'] = needsPicker ? 'pick' : item.planLocked ? 'upgrade' : 'link';
    if (action === 'pick') {
      return {
        id: item.id,
        label: item.label,
        icon: item.icon,
        href: null,
        action,
        count: 0,
        countLabel: null,
        accessibleName: item.label,
        pick: item.href,
        upgrade: null,
      };
    }
    if (action === 'upgrade') {
      return {
        id: item.id,
        label: item.label,
        icon: item.icon,
        href: null,
        action,
        count: 0,
        countLabel: null,
        accessibleName: `${item.label}, included in a higher plan`,
        pick: null,
        upgrade: { featureKey: item.upgradeFeatureKey, planId: item.upgradePlanId },
      };
    }
    const { count, countLabel } = countFor(item, input.badges);
    return {
      id: item.id,
      label: item.label,
      icon: item.icon,
      // One hop for the dashboard: avoids the /dashboard -> /dashboard/apartment
      // server redirect for lease-tracking communities.
      href: communityId !== null && item.id === 'dashboard' ? resolveDashboardHref(communityId, features) : resolveNavItemHref(item, communityId, false),
      action,
      count,
      countLabel,
      accessibleName: countLabel ? `${item.label}, ${countLabel}` : item.label,
      pick: null,
      upgrade: null,
    };
  };

  const groups: SidebarGroup[] = sections
    .map((section) => ({
      label: section.label,
      rows: section.items.flatMap((item) => {
        const visibleItem = visibleById.get(item.id);
        return visibleItem ? [toRow(visibleItem)] : [];
      }),
    }))
    .filter((group) => group.rows.length > 0);

  return {
    mode: needsPicker ? 'none' : 'community',
    groups,
    activeId: getActiveItemId(visible, input.pathname),
  };
}

export interface NextDeadlineViewer {
  communityId: number | null;
  /** A cross-community PM portfolio page. */
  portfolio: boolean;
  role: CommunityRole | null;
  isUnitOwner: boolean;
  designation: string | null;
  communityType: CommunityType | null;
  isLapsed: boolean;
}

/**
 * Whether the top bar and drawer carry "Next deadline" (shell design 9.1), by
 * what the client knows: a community in scope, not a portfolio page, a condo or
 * HOA, and a manager (not of a lapsed community) or a unit owner with a board
 * seat. The size threshold is the endpoint's to answer. When false the chip is
 * not mounted, so no request is made.
 */
export function showsNextDeadline(v: NextDeadlineViewer): boolean {
  if (v.communityId === null || v.portfolio || v.role === null) return false;
  if (v.communityType !== 'condo_718' && v.communityType !== 'hoa_720') return false;
  if (isAdminRole(v.role)) return !resolveLapsedAdmin(v.isLapsed, v.role);
  return v.isUnitOwner && hasBoardDesignation(v.designation);
}
