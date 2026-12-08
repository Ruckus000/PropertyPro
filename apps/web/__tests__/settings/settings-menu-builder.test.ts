import { describe, expect, it } from 'vitest';
import { canViewBilling, getFeaturesForCommunity, hasBoardDesignation } from '@propertypro/shared';
import type { CommunityMembership } from '@/lib/api/community-membership';
import type { BoardDesignation, CommunityRole, CommunityType } from '@propertypro/shared';
import { requirePermission } from '@/lib/db/access-control';
import {
  buildSettingsMenu,
  type SettingsMenuMembership,
} from '@/lib/settings/settings-menu';

function member(over: Partial<SettingsMenuMembership> & { role: CommunityRole }): SettingsMenuMembership {
  const isAdmin = over.role === 'property_manager' || over.role === 'root_manager';
  return {
    communityId: 7,
    isAdmin,
    isUnitOwner: false,
    designation: null,
    communityType: 'condo_718' as CommunityType,
    smsDispatchEnabled: false,
    ...over,
  };
}

const PERSONAS: Record<string, SettingsMenuMembership> = {
  rootCondo: member({ role: 'root_manager' }),
  pmCondo: member({ role: 'property_manager' }),
  ownerCondo: member({ role: 'resident', isUnitOwner: true }),
  tenantCondo: member({ role: 'resident' }),
  boardResident: member({ role: 'resident', isUnitOwner: true, designation: 'board_member' as BoardDesignation }),
  rootApartment: member({ role: 'root_manager', communityType: 'apartment' }),
  rootHoa: member({ role: 'root_manager', communityType: 'hoa_720' }),
};

const ids = (m: SettingsMenuMembership, sms = false) =>
  buildSettingsMenu(m, { smsGloballyEnabled: sms }).flatMap((g) => g.items.map((i) => i.id));

describe('buildSettingsMenu', () => {
  it('root manager on a condo gets every item except Text alerts, in order', () => {
    expect(ids(PERSONAS.rootCondo!)).toEqual([
      'account', 'notifications', 'display',
      'community-profile', 'email-footer', 'tenant-access', 'support-access',
      'billing', 'payments', 'roles', 'export', 'transparency',
    ]);
  });

  it('property manager has no Roles but has Billing, Payments and Export', () => {
    const got = ids(PERSONAS.pmCondo!);
    expect(got).not.toContain('roles');
    expect(got).toEqual(expect.arrayContaining(['billing', 'payments', 'export']));
  });

  it('a tenant and a unit owner get Personal only: Transparency needs settings:write, which owners lack', () => {
    expect(ids(PERSONAS.tenantCondo!)).toEqual(['account', 'notifications', 'display']);
    expect(ids(PERSONAS.ownerCondo!)).toEqual(['account', 'notifications', 'display']);
  });

  it('a board-designated resident gets Data export but not Billing', () => {
    const got = ids(PERSONAS.boardResident!);
    expect(got).toContain('export');
    expect(got).not.toContain('billing');
  });

  it('an apartment root manager has no Tenant access and no Transparency', () => {
    const got = ids(PERSONAS.rootApartment!);
    expect(got).not.toContain('tenant-access');
    expect(got).not.toContain('transparency');
  });

  it('Text alerts follow Notifications only when both flags are on', () => {
    const on = member({ role: 'resident', smsDispatchEnabled: true });
    expect(ids(on, true)).toEqual(['account', 'notifications', 'sms-alerts', 'display']);
    expect(ids(on, false)).not.toContain('sms-alerts');
    expect(ids(member({ role: 'resident', smsDispatchEnabled: false }), true)).not.toContain('sms-alerts');
  });

  it('labels the groups, marks sections, and carries communityId on every href', () => {
    const groups = buildSettingsMenu(PERSONAS.rootCondo!, { smsGloballyEnabled: false });
    expect(groups.map((g) => g.label)).toEqual(['Personal', 'Community']);
    for (const item of groups.flatMap((g) => g.items)) {
      expect(item.href).toContain('communityId=7');
    }
    const byId = Object.fromEntries(groups.flatMap((g) => g.items).map((i) => [i.id, i]));
    expect(byId.notifications).toMatchObject({ section: true, href: '/settings?communityId=7#notifications' });
    expect(byId.account).toMatchObject({ section: false, href: '/settings/account?communityId=7' });
    expect(byId.billing).toMatchObject({ section: false, label: 'Billing' });
  });

  it('omits an empty Community group', () => {
    const groups = buildSettingsMenu(PERSONAS.tenantCondo!, { smsGloballyEnabled: false });
    expect(groups.map((g) => g.label)).toEqual(['Personal']);
  });
});

describe('menu agrees with each page gate', () => {
  for (const [name, m] of Object.entries(PERSONAS)) {
    it(`${name}`, () => {
      const got = new Set(ids(m));
      expect(got.has('billing')).toBe(canViewBilling(m.role));
      // Mirrors settings/roles/page.tsx: `membership.role !== 'root_manager'` redirects.
      expect(got.has('roles')).toBe(m.role === 'root_manager');
      expect(got.has('export')).toBe(m.isAdmin || hasBoardDesignation(m.designation));
      // Transparency is offered only where the page admits (settings/transparency/page.tsx:
      // hasTransparencyPage else 404, then requirePermission settings:read) AND its only
      // action, the PATCH, would be accepted (settings:write). The menu is therefore a
      // subset of the page gate: assert implication, not equality.
      if (got.has('transparency')) {
        expect(getFeaturesForCommunity(m.communityType).hasTransparencyPage).toBe(true);
        expect(() =>
          requirePermission(m as unknown as CommunityMembership, 'settings', 'read'),
        ).not.toThrow();
        expect(() =>
          requirePermission(m as unknown as CommunityMembership, 'settings', 'write'),
        ).not.toThrow();
      }
    });
  }
});
