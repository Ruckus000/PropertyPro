/**
 * Characterization of the navigation list today's AppSidebar builds, for every
 * viewer in SIDEBAR_CASES. fixtures/sidebar-before.json is that list, frozen
 * before the sidebar is rewritten: a later change may differ from it only where
 * the change says so. The JSON is generated once by a one-off run and is never
 * written by this test.
 */
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getEffectiveFeatures, resolvePlanId } from '@propertypro/shared';
import type { NavRailSection } from '@propertypro/ui';
import { AppSidebar } from '@/components/layout/app-sidebar';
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

function listFor(c: SidebarCase): Group[] {
  captured.sections = [];
  const features =
    c.communityType === null ? null : getEffectiveFeatures(c.communityType, resolvePlanId(c.plan));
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
          features={features}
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
    rows: section.items.flatMap((item) => [
      {
        id: item.id,
        label: item.label,
        href: item.href ?? null,
        locked: item.trailingBadge !== undefined,
        count: typeof item.badge === 'number' ? item.badge : 0,
        childOf: null,
      },
      ...(item.children ?? []).map((child) => ({
        id: child.id,
        label: child.label,
        href: child.href ?? null,
        locked: false,
        count: 0,
        childOf: item.id,
      })),
    ]),
  }));
}

const frozen = before as unknown as Record<string, Group[]>;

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

  it.each(SIDEBAR_CASES.map((c) => [c.key, c] as const))('%s matches the frozen list', (_key, c) => {
    expect(listFor(c)).toEqual(frozen[c.key]);
    cleanup();
  });
});
