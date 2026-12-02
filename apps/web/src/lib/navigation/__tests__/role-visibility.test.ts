import { describe, expect, it } from 'vitest';
import { getEffectiveFeatures, getFeaturesForCommunity, resolvePlanId } from '@propertypro/shared';
import {
  getVisibleItems,
  getVisibleItemsWithPlanGate,
  NAV_ITEMS,
  PORTFOLIO_NAV_ITEMS,
  PM_NAV_ITEMS,
} from '@/components/layout/nav-config';
import { FEATURE_REGISTRY, roleMatchesRegistryItem } from '@/lib/constants/feature-registry';
import { portalHref } from '@/lib/help/center';
import { matchesRoleVisibility } from '../role-visibility';

/**
 * Roadmap 2.9 / INF-02: the sidebar and the command palette share ONE role
 * gate. Revert-check: restore nav-config's old `if (!role) return true` and the
 * "no role" sidebar case goes red — that was the one input the two copies
 * disagreed on.
 */
const VIEWERS = [
  { name: 'no role', role: null, isUnitOwner: undefined },
  { name: 'tenant', role: 'resident', isUnitOwner: false },
  { name: 'owner', role: 'resident', isUnitOwner: true },
  { name: 'property manager', role: 'property_manager', isUnitOwner: false },
  { name: 'root manager', role: 'root_manager', isUnitOwner: false },
] as const;

describe('matchesRoleVisibility', () => {
  it('fails closed for a gated item when there is no role', () => {
    expect(matchesRoleVisibility('all', null)).toBe(true);
    expect(matchesRoleVisibility('admin', null)).toBe(false);
    expect(matchesRoleVisibility('owner_or_admin', null, true)).toBe(false);
  });

  it('admits management to admin items and owners to owner_or_admin items only', () => {
    expect(matchesRoleVisibility('admin', 'property_manager')).toBe(true);
    expect(matchesRoleVisibility('admin', 'resident', true)).toBe(false);
    expect(matchesRoleVisibility('owner_or_admin', 'resident', true)).toBe(true);
    expect(matchesRoleVisibility('owner_or_admin', 'resident', false)).toBe(false);
  });
});

describe('sidebar and palette agree (the parity INF-02 is about)', () => {
  it.each(VIEWERS)('$name: every nav item is shown exactly when the shared gate says so', (viewer) => {
    const shown = new Set(
      getVisibleItems(NAV_ITEMS, viewer.role, null, viewer.isUnitOwner).map((i) => i.id),
    );
    for (const item of NAV_ITEMS) {
      const expected = matchesRoleVisibility(item.visibility ?? 'all', viewer.role, viewer.isUnitOwner);
      expect([item.id, shown.has(item.id)]).toEqual([item.id, expected]);
    }
  });

  it.each(VIEWERS.filter((v) => v.role !== null))(
    '$name: the registry gate gives the same answer as the nav gate for every visibility',
    (viewer) => {
      for (const gate of ['all', 'admin', 'owner_or_admin'] as const) {
        expect(roleMatchesRegistryItem(viewer.role!, gate, viewer.isUnitOwner)).toBe(
          matchesRoleVisibility(gate, viewer.role, viewer.isUnitOwner),
        );
      }
    },
  );
});

const SEAT_VIEWERS = [
  ['root_manager', false, null, true],
  ['property_manager', false, null, true],
  ['resident', true, 'board_member', true],
  ['resident', true, 'board_president', true],
  ['resident', true, null, false],
  ['resident', true, undefined, false],
  ['resident', false, 'board_member', false],
  ['resident', undefined, 'board_member', false],
  [null, true, 'board_member', false],
] as const;

describe('admin_or_board', () => {
  it.each(SEAT_VIEWERS)('%s owner=%s seat=%s -> %s', (role, owner, seat, want) => {
    expect(matchesRoleVisibility('admin_or_board', role, owner, seat)).toBe(want);
  });
});

describe('no two items in one role list share an icon', () => {
  const types = ['condo_718', 'hoa_720', 'apartment'] as const;
  const viewers = [
    ['root_manager', false, null],
    ['property_manager', false, 'board_member'],
    ['resident', true, 'board_member'],
    ['resident', true, null],
    ['resident', false, null],
  ] as const;
  it('holds for every viewer and community type, and for the portfolio list', () => {
    const lists = [PORTFOLIO_NAV_ITEMS.map((i) => i.icon)];
    for (const type of types) {
      const features = getEffectiveFeatures(type, resolvePlanId('operations_plus'));
      for (const [role, owner, seat] of viewers) {
        lists.push(
          getVisibleItemsWithPlanGate(NAV_ITEMS, role, features, type, 'operations_plus', owner, false, seat).map(
            (i) => i.icon,
          ),
        );
      }
    }
    expect(lists.length).toBeGreaterThan(10);
    for (const list of lists) expect(new Set(list).size).toBe(list.length);
  });
});

describe('PORTFOLIO_NAV_ITEMS', () => {
  it('is PM_NAV_ITEMS without Website, in order', () => {
    expect(PORTFOLIO_NAV_ITEMS.map((i) => i.label)).toEqual(['Communities', 'Reports', 'Templates']);
    expect(PM_NAV_ITEMS.map((i) => i.id)).toContain('branding');
    for (const item of PORTFOLIO_NAV_ITEMS) expect(PM_NAV_ITEMS).toContain(item);
  });
});

describe('the sidebar, search and help agree about Compliance for a board owner', () => {
  it.each(SEAT_VIEWERS)('%s owner=%s seat=%s', (role, owner, seat) => {
    const features = getFeaturesForCommunity('condo_718');
    const sidebar = getVisibleItems(NAV_ITEMS, role, features, owner, seat).some((i) => i.id === 'compliance');
    const registry = FEATURE_REGISTRY.find((i) => i.id === 'page-compliance')!;
    const palette = role !== null && roleMatchesRegistryItem(role, registry.roles, owner, seat);
    const help =
      role !== null &&
      portalHref({ role, isUnitOwner: owner ?? false, designation: seat ?? null, communityType: 'condo_718' }, 7, 'compliance', 'manager') ===
        '/communities/7/compliance';
    const expected = matchesRoleVisibility('admin_or_board', role, owner, seat);
    expect({ sidebar, palette, help }).toEqual({ sidebar: expected, palette: expected, help: expected });
  });
});
