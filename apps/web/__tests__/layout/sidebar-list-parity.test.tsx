/**
 * Characterization of the navigation list buildSidebarModel returns, for every
 * viewer in SIDEBAR_CASES, plus a few viewers rendered through AppSidebar and
 * NavRail so the wiring from model to rail is pinned too. fixtures/sidebar-before.json is the list as it was before the
 * sidebar was rewritten, frozen: it is generated once by a one-off run and is
 * never written (or regenerated) by this test. A change may differ from it only
 * where DIFFERENCES below says so; any other difference fails.
 *
 * What this pins and what it does not: the counts are constants (the model's
 * input, and a mocked useNavBadges on the rail cases), so the hook's own gating
 * is NOT pinned here (use-nav-badges.test.tsx pins it). Icons, the active item and the badge
 * wording are not captured either; only id, label, href, locked, count and
 * group.
 */
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getEffectiveFeatures, getFeaturesForCommunity, resolvePlanId } from '@propertypro/shared';
import type { NavRailSection } from '@propertypro/ui';
import { buildSidebarModel } from '@/components/layout/sidebar-model';
import { AppSidebar } from '@/components/layout/app-sidebar';
import { NAV_SECTIONS } from '@/components/layout/nav-config';
import { SidebarProvider } from '@/components/layout/sidebar-context';
import { SIDEBAR_CASES, NO_COMMUNITY_KEY, type SidebarCase } from './fixtures/sidebar-matrix';
import before from './fixtures/sidebar-before.json';

interface Row {
  id: string;
  label: string;
  href: string | null;
  locked: boolean;
  count: number;
  childOf: string | null;
}
interface Group {
  label: string | null;
  rows: Row[];
}

const captured = vi.hoisted(() => ({ sections: [] as unknown[] }));

vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@propertypro/ui', async (importActual) => ({
  ...(await importActual<typeof import('@propertypro/ui')>()),
  NavRail: ({ sections }: { sections: unknown[] }) => {
    captured.sections = sections;
    return null;
  },
}));
vi.mock('@/components/layout/use-nav-badges', () => ({
  useNavBadges: () => ({ pendingJoinRequests: 2, missingRecords: 3 }),
}));
vi.mock('@/components/layout/sidebar-tenant-switcher', () => ({ SidebarTenantSwitcher: () => null }));
vi.mock('@/components/billing/upgrade-dialog', () => ({ UpgradeDialog: () => null }));
vi.mock('@/components/layout/community-picker-dialog', () => ({ CommunityPickerDialog: () => null }));

function featuresFor(c: SidebarCase) {
  return c.communityType === null ? null : getEffectiveFeatures(c.communityType, resolvePlanId(c.plan));
}

/** The list straight from the model: no React, no rail. */
function listFor(c: SidebarCase): Group[] {
  const model = buildSidebarModel({
    pathname: '/dashboard',
    search: '',
    communityId: c.communityId,
    communityType: c.communityType,
    role: c.role,
    isUnitOwner: c.isUnitOwner,
    designation: c.designation,
    features: featuresFor(c),
    planId: c.plan ? resolvePlanId(c.plan) : null,
    isLapsed: c.isLapsed,
    badges: { pendingJoinRequests: 2, missingRecords: 3 },
  });
  return model.groups.map((group) => ({
    label: group.label,
    rows: group.rows.map((row) => ({
      id: row.id,
      label: row.label,
      href: row.href,
      locked: row.action === 'upgrade',
      count: row.count,
      childOf: null,
    })),
  }));
}

/** The same list as NavRail receives it from AppSidebar. */
function railListFor(c: SidebarCase): Group[] {
  captured.sections = [];
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <SidebarProvider>
        <AppSidebar
          communityId={c.communityId}
          communityName={c.communityId === null ? null : 'Sunset Condos'}
          communityType={c.communityType}
          role={c.role}
          isUnitOwner={c.isUnitOwner}
          designation={c.designation}
          features={featuresFor(c)}
          isLapsed={c.isLapsed}
          userName="Pat Example"
          plan={c.plan}
          expandedOverride
          showCollapseToggle={false}
        />
      </SidebarProvider>
    </QueryClientProvider>,
  );
  const sections = captured.sections as NavRailSection[];
  return sections.map((section) => ({
    label: section.label ?? null,
    rows: section.items.map((item) => ({
      id: item.id,
      label: item.label,
      href: item.href ?? null,
      locked: item.trailingBadge !== undefined,
      count: typeof item.badge === 'number' ? item.badge : 0,
      childOf: null,
    })),
  }));
}

const frozen = before as unknown as Record<string, Group[]>;

/**
 * The two differences from the frozen list that are allowed.
 *
 * (a) A unit owner with a board seat gets Compliance, in the Admin group where
 *     NAV_SECTIONS puts it, only in a community type that has compliance. It is
 *     locked (no href) when the plan lacks it. A tenant with a seat does not.
 * (b) Move In/Out stops being a child row of Leases (or an Admin row) and is a
 *     row of its own directly after Leases, in Leases' group. It is locked
 *     whenever Leases is locked and present whenever Leases is. Before, a
 *     locked Leases dropped it altogether.
 */
const DIFFERENCES = {
  complianceAdded(c: SidebarCase): boolean {
    return (
      c.role === 'resident' &&
      c.isUnitOwner &&
      c.designation !== null &&
      c.communityType !== null &&
      getFeaturesForCommunity(c.communityType).hasCompliance === true
    );
  },
  complianceRow(c: SidebarCase): Row {
    const features = getEffectiveFeatures(c.communityType!, resolvePlanId(c.plan));
    const locked = c.plan !== null && features.hasCompliance === false;
    return {
      id: 'compliance',
      label: 'Compliance',
      href: locked ? null : `/communities/${c.communityId}/compliance`,
      locked,
      count: 0,
      childOf: null,
    };
  },
  moveInOutRow(c: SidebarCase, leases: Row): Row {
    return {
      id: 'move-in-out',
      label: 'Move In/Out',
      href: leases.locked ? null : `/dashboard/move-in-out?communityId=${c.communityId}`,
      locked: leases.locked,
      count: 0,
      childOf: null,
    };
  },
};

function applyDifferences(c: SidebarCase): { list: Group[]; moved: boolean; added: boolean } {
  let moved = false;
  let added = false;
  const base = frozen[c.key]!;
  const hadMoveInOut = base.some((g) => g.rows.some((r) => r.id === 'move-in-out'));
  const hasLeases = base.some((g) => g.rows.some((r) => r.id === 'leases'));
  // Move In/Out never appeared without Leases (same role, feature and type gates).
  if (hadMoveInOut && !hasLeases) throw new Error(`${c.key}: Move In/Out without Leases`);

  let list: Group[] = base.map((g) => ({
    label: g.label,
    rows: g.rows.flatMap((r) => {
      if (r.id === 'move-in-out') return [];
      if (r.id === 'leases') {
        moved = true;
        return [r, DIFFERENCES.moveInOutRow(c, r)];
      }
      return [r];
    }),
  }));

  if (DIFFERENCES.complianceAdded(c)) {
    added = true;
    const row = DIFFERENCES.complianceRow(c);
    const order = NAV_SECTIONS.map((s) => s.label);
    const admin = list.find((g) => g.label === 'Admin');
    if (admin) {
      // NAV_SECTIONS puts Compliance first in Admin.
      admin.rows.unshift(row);
    } else {
      const at = list.findIndex((g) => order.indexOf(g.label) > order.indexOf('Admin'));
      list.splice(at === -1 ? list.length : at, 0, { label: 'Admin', rows: [row] });
    }
  }
  list = list.filter((g) => g.rows.length > 0);
  return { list, moved, added };
}

describe('sidebar list parity', () => {
  afterEach(cleanup);

  it('covers 193 viewers and the fixture holds exactly those keys', () => {
    const keys = SIDEBAR_CASES.map((c) => c.key);
    expect(keys).toHaveLength(193);
    expect(new Set(keys).size).toBe(193);
    expect(Object.keys(frozen).sort()).toEqual([...keys].sort());
  });

  it('every viewer sees at least one row', () => {
    for (const c of SIDEBAR_CASES) {
      const rows = frozen[c.key]!.flatMap((g) => g.rows);
      expect(rows.length, c.key).toBeGreaterThan(0);
    }
  });

  it('the fixture tells viewers apart', () => {
    const ids = (key: string) => frozen[key]!.flatMap((g) => g.rows.map((r) => r.id));
    const tenant = ids('condo_718|professional|active|tenant');
    const manager = ids('condo_718|professional|active|property-manager');
    expect(tenant).not.toContain('payments');
    expect(manager).toContain('payments');
    expect(ids('condo_718|professional|active|property-manager')).not.toEqual(tenant);
    // A lapsed manager keeps only the dashboard.
    expect(ids('condo_718|professional|lapsed|property-manager')).toEqual(['dashboard']);
    // An Essentials root manager gets the slim list, with a "More" group.
    expect(frozen['condo_718|essentials|active|root-manager']!.map((g) => g.label)).toContain('More');
    expect(frozen[NO_COMMUNITY_KEY]).toBeDefined();
  });

  it('the allowed differences fire where they should, and nowhere else', () => {
    const results = SIDEBAR_CASES.map((c) => [c, applyDifferences(c)] as const);
    const added = results.filter(([, r]) => r.added).map(([c]) => c);
    expect(added.length).toBeGreaterThan(0);
    expect(added.every((c) => c.role === 'resident' && c.isUnitOwner && c.designation !== null)).toBe(true);
    // A tenant with a seat never gains Compliance.
    const tenantSeat = SIDEBAR_CASES.filter((c) => c.role === 'resident' && !c.isUnitOwner && c.designation);
    for (const c of tenantSeat) {
      expect(applyDifferences(c).list.flatMap((g) => g.rows.map((r) => r.id)), c.key).not.toContain('compliance');
    }
    expect(results.filter(([, r]) => r.moved).length).toBeGreaterThan(0);
    // Both locked and unlocked Move In/Out rows occur.
    const rows = results.flatMap(([, r]) => r.list.flatMap((g) => g.rows)).filter((r) => r.id === 'move-in-out');
    expect(rows.some((r) => r.locked)).toBe(true);
    expect(rows.some((r) => !r.locked)).toBe(true);
  });

  it.each(SIDEBAR_CASES.map((c) => [c.key, c] as const))('%s matches the frozen list', (_key, c) => {
    expect(listFor(c)).toEqual(applyDifferences(c).list);
    cleanup();
  });

  // A handful of viewers through the real AppSidebar and NavRail props: a
  // model that is right but mapped wrongly would still be wrong on screen.
  it.each([
    'condo_718|professional|active|property-manager',
    'condo_718|essentials|active|root-manager',
    'condo_718|professional|lapsed|property-manager',
    'apartment|operations_plus|active|tenant',
    'condo_718|essentials|active|owner-board-member',
    NO_COMMUNITY_KEY,
  ])('AppSidebar hands NavRail the model\'s list (%s)', (key) => {
    const c = SIDEBAR_CASES.find((x) => x.key === key)!;
    expect(railListFor(c)).toEqual(applyDifferences(c).list);
    cleanup();
  });

  it('NavRail gets the count wording, popup hint and Pro pill from the model', () => {
    const c = SIDEBAR_CASES.find((x) => x.key === 'condo_718|essentials|active|property-manager')!;
    railListFor(c);
    const items = (captured.sections as NavRailSection[]).flatMap((s) => s.items);
    const directory = items.find((i) => i.id === 'directory')!;
    expect(directory.badge).toBe(2);
    expect(directory.badgeDescription).toBe('2 pending join requests');
    expect(directory.badgeVariant).toBe('brand');
    expect(directory.ariaHasPopup).toBeUndefined();
    const locked = items.filter((i) => i.trailingBadge !== undefined);
    expect(locked.length).toBeGreaterThan(0);
    for (const i of locked) {
      expect(i.href).toBeUndefined();
      expect(i.ariaHasPopup).toBe('dialog');
    }
  });
});
