import { describe, expect, it } from 'vitest';
import { getEffectiveFeatures, resolvePlanId } from '@propertypro/shared';
import { NAV_ITEMS, PORTFOLIO_NAV_ITEMS } from '@/components/layout/nav-config';
import { buildSidebarModel, type SidebarModel } from '@/components/layout/sidebar-model';
import { SIDEBAR_CASES, type SidebarCase } from './fixtures/sidebar-matrix';

type Input = Parameters<typeof buildSidebarModel>[0];

function inputFor(c: SidebarCase, over: Partial<Input> = {}): Input {
  return {
    pathname: '/dashboard',
    communityId: c.communityId,
    communityType: c.communityType,
    role: c.role,
    isUnitOwner: c.isUnitOwner,
    designation: c.designation,
    features: c.communityType === null ? null : getEffectiveFeatures(c.communityType, resolvePlanId(c.plan)),
    planId: c.plan ? resolvePlanId(c.plan) : null,
    isLapsed: c.isLapsed,
    badges: { pendingJoinRequests: 2, missingRecords: 3 },
    portfolioTemplates: false,
    ...over,
  };
}

const find = (key: string) => SIDEBAR_CASES.find((c) => c.key === key)!;
const manager = find('condo_718|professional|active|property-manager');
const rowsOf = (m: SidebarModel) => m.groups.flatMap((g) => g.rows);

describe('buildSidebarModel', () => {
  it('portfolio paths give one unlabelled group of Communities and Reports, as links, when Templates is not available', () => {
    for (const communityId of [null, 7]) {
      const m = buildSidebarModel(inputFor(manager, { pathname: '/pm/reports', communityId }));
      expect(m.mode).toBe('portfolio');
      expect(m.groups).toHaveLength(1);
      expect(m.groups[0]!.label).toBeNull();
      expect(rowsOf(m).map((r) => r.id)).toEqual(['communities', 'reports']);
      expect(rowsOf(m).every((r) => r.action === 'link' && r.pick === null && r.upgrade === null)).toBe(true);
      expect(m.activeId).toBe('reports');
    }
  });

  it('with portfolioTemplates the portfolio list is Communities, Reports, Templates, so a late row moves nothing', () => {
    const m = buildSidebarModel(inputFor(manager, { pathname: '/pm/reports', communityId: null, portfolioTemplates: true }));
    expect(rowsOf(m).map((r) => r.id)).toEqual(['communities', 'reports', 'portfolio-templates']);
    expect(rowsOf(m).map((r) => r.href)).toEqual(PORTFOLIO_NAV_ITEMS.map((i) => i.href(0)));
  });

  it('portfolioTemplates leaves a community list alone', () => {
    const a = buildSidebarModel(inputFor(manager, { portfolioTemplates: true }));
    const b = buildSidebarModel(inputFor(manager, { portfolioTemplates: false }));
    expect(rowsOf(a).map((r) => r.id)).toEqual(rowsOf(b).map((r) => r.id));
  });

  it('a portfolio path wins over a community in scope', () => {
    const m = buildSidebarModel(inputFor(manager, { pathname: '/pm/dashboard/communities' }));
    expect(m.mode).toBe('portfolio');
    expect(m.activeId).toBe('communities');
    expect(rowsOf(m).map((r) => r.id)).not.toContain('dashboard');
  });

  it('a community-scoped page under /pm/ keeps the community list', () => {
    const m = buildSidebarModel(inputFor(manager, { pathname: '/pm/website' }));
    expect(m.mode).toBe('community');
    expect(rowsOf(m).map((r) => r.id)).toContain('dashboard');
  });

  it('with no community every row is a pick that keeps its destination', () => {
    const none = SIDEBAR_CASES.find((c) => c.communityId === null)!;
    const m = buildSidebarModel(inputFor(none, { pathname: '/select-community' }));
    expect(m.mode).toBe('none');
    const rows = rowsOf(m);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.action, r.id).toBe('pick');
      expect(r.href, r.id).toBeNull();
      expect(r.upgrade, r.id).toBeNull();
      expect(r.count, r.id).toBe(0);
      expect(r.accessibleName, r.id).toBe(r.label);
      expect(r.pick!(5), r.id).toBe(NAV_ITEMS.find((i) => i.id === r.id)!.href(5));
    }
    expect(m.activeId).toBeNull();
  });

  it('a community in scope makes link rows carry an href and no pick', () => {
    const m = buildSidebarModel(inputFor(manager));
    expect(m.mode).toBe('community');
    for (const r of rowsOf(m)) {
      expect(r.action, r.id).toBe('link');
      expect(r.pick, r.id).toBeNull();
      expect(typeof r.href).toBe('string');
    }
    expect(m.activeId).toBe('dashboard');
  });

  it('the dashboard link is one hop for an apartment community', () => {
    const apt = find('apartment|operations_plus|active|property-manager');
    const dash = rowsOf(buildSidebarModel(inputFor(apt))).find((r) => r.id === 'dashboard')!;
    expect(dash.href).toBe('/dashboard/apartment?communityId=7');
  });

  it('counts sit on link rows only, with today\'s wording', () => {
    const rows = rowsOf(buildSidebarModel(inputFor(manager)));
    const dir = rows.find((r) => r.id === 'directory')!;
    expect(dir).toMatchObject({ count: 2, countLabel: '2 pending join requests', accessibleName: 'Directory, 2 pending join requests' });
    const web = rows.find((r) => r.id === 'website')!;
    expect(web).toMatchObject({ count: 3, countLabel: '3 missing records', accessibleName: 'Website, 3 missing records' });
    const one = rowsOf(buildSidebarModel(inputFor(manager, { badges: { pendingJoinRequests: 1, missingRecords: 1 } })));
    expect(one.find((r) => r.id === 'directory')!.countLabel).toBe('1 pending join request');
    expect(one.find((r) => r.id === 'website')!.countLabel).toBe('1 missing record');
    const zero = rowsOf(buildSidebarModel(inputFor(manager, { badges: { pendingJoinRequests: 0, missingRecords: 0 } })));
    expect(zero.find((r) => r.id === 'directory')).toMatchObject({ count: 0, countLabel: null, accessibleName: 'Directory' });
    // Rows without a signal never carry one.
    expect(rows.filter((r) => r.count > 0).map((r) => r.id).sort()).toEqual(['directory', 'website']);
  });

  it('a locked row is an upgrade, names itself, and carries no count', () => {
    let anyLocked = false;
    for (const c of SIDEBAR_CASES) {
      if (c.communityId === null) continue;
      for (const r of rowsOf(buildSidebarModel(inputFor(c)))) {
        if (r.action !== 'upgrade') continue;
        anyLocked = true;
        expect(r.href, `${c.key} ${r.id}`).toBeNull();
        expect(r.pick).toBeNull();
        expect(r.upgrade, `${c.key} ${r.id}`).not.toBeNull();
        expect(r.accessibleName).toBe(`${r.label}, included in a higher plan`);
        expect(r.count, `${c.key} ${r.id}`).toBe(0);
        expect(r.countLabel).toBeNull();
      }
    }
    expect(anyLocked).toBe(true);
  });

  it('a pick row carries no count even when the viewer is a manager with counts waiting', () => {
    // A role with no community cannot happen in the app, but the model must not
    // depend on that: counts belong to link rows only.
    const m = buildSidebarModel(inputFor(manager, { communityId: null, pathname: '/select-community' }));
    const rows = rowsOf(m);
    expect(rows.map((r) => r.id)).toEqual(expect.arrayContaining(['directory', 'website']));
    for (const r of rows) {
      expect(r.action).toBe('pick');
      expect(r.count, r.id).toBe(0);
      expect(r.countLabel, r.id).toBeNull();
      expect(r.accessibleName, r.id).toBe(r.label);
    }
  });

  it('a locked row carries the feature and plan to offer', () => {
    const ess = find('condo_718|essentials|active|property-manager');
    const r = rowsOf(buildSidebarModel(inputFor(ess))).find((x) => x.action === 'upgrade')!;
    expect(r.upgrade).toEqual({ featureKey: expect.anything(), planId: expect.any(String) });
  });

  it.each(['/settings', '/help', '/notifications', '/welcome'])('%s selects nothing', (pathname) => {
    expect(buildSidebarModel(inputFor(manager, { pathname })).activeId).toBeNull();
  });

  it('finance selects Payments', () => {
    expect(buildSidebarModel(inputFor(manager, { pathname: '/communities/7/finance' })).activeId).toBe('payments');
  });

  it('drops empty groups and keeps a lapsed manager on the dashboard only', () => {
    const lapsed = find('condo_718|professional|lapsed|property-manager');
    const m = buildSidebarModel(inputFor(lapsed));
    expect(rowsOf(m).map((r) => r.id)).toEqual(['dashboard']);
    expect(m.groups.every((g) => g.rows.length > 0)).toBe(true);
  });

  it('an Essentials root manager gets the slim list with More', () => {
    const m = buildSidebarModel(inputFor(find('condo_718|essentials|active|root-manager')));
    expect(m.groups.map((g) => g.label)).toContain('More');
  });
});
