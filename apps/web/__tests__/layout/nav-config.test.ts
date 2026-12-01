import { describe, expect, it } from 'vitest';
import {
  NAV_ITEMS,
  NAV_SECTIONS,
  PM_NAV_ITEMS,
  getVisibleItems,
  getActiveItemId,
  isPmPortfolioPath,
  resolveDashboardHref,
  resolveNavItemHref,
  PAGE_TITLES,
} from '../../src/components/layout/nav-config';
import { getFeaturesForCommunity, type CommunityFeatures } from '@propertypro/shared';

const ALL_FEATURES: CommunityFeatures = {
  hasCompliance: true,
  hasStatutoryCategories: true,
  hasMeetings: true,
  hasLeaseTracking: false,
  hasPublicNoticesPage: true,
  hasTransparencyPage: true,
  hasOwnerRole: true,
  hasVoting: true,
  requiresPublicWebsite: true,
  hasMaintenanceRequests: true,
  hasAnnouncements: true,
  hasFinance: true,
  hasViolations: true,
  hasARC: true,
  hasPolls: true,
  hasCommunityBoard: true,
  hasWorkOrders: true,
  hasAmenities: true,
  hasPackageLogging: true,
  hasVisitorLogging: true,
  hasCalendarSync: true,
  hasAccountingConnectors: true,
  hasEsign: true,
  hasEmergencyNotifications: true,
  hasSiteEditor: false,
  hasSitePolishBlocks: false,
  hasSiteCustomCss: false,
  hasSiteCustomDomain: false,
  hasSitePortfolioTemplates: false,
  hasInsuranceHub: false,
  hasReserveTransparency: false,
  hasSnowbirdDigest: false,
  hasStormTools: false,
};

const APARTMENT_FEATURES: CommunityFeatures = {
  hasCompliance: false,
  hasStatutoryCategories: false,
  hasMeetings: true,
  hasLeaseTracking: true,
  hasPublicNoticesPage: false,
  hasTransparencyPage: false,
  hasOwnerRole: false,
  hasVoting: false,
  requiresPublicWebsite: false,
  hasMaintenanceRequests: true,
  hasAnnouncements: true,
  hasFinance: true,
  hasViolations: false,
  hasARC: false,
  hasPolls: true,
  hasCommunityBoard: true,
  hasWorkOrders: true,
  hasAmenities: true,
  hasPackageLogging: true,
  hasVisitorLogging: true,
  hasCalendarSync: true,
  hasAccountingConnectors: true,
  hasEsign: true,
  hasEmergencyNotifications: true,
  hasSiteEditor: false,
  hasSitePolishBlocks: false,
  hasSiteCustomCss: false,
  hasSiteCustomDomain: false,
  hasSitePortfolioTemplates: false,
  hasInsuranceHub: false,
  hasReserveTransparency: false,
  hasSnowbirdDigest: false,
  hasStormTools: false,
};

// HOA (§720) feature shape — packages and visitors are NOT included.
// Locks in the existing nav gating so a regression flips to a stale-link state.
const HOA_FEATURES: CommunityFeatures = {
  ...ALL_FEATURES,
  hasPackageLogging: false,
  hasVisitorLogging: false,
};

describe('NAV_SECTIONS', () => {
  it('exposes the expected section order', () => {
    expect(NAV_SECTIONS.map((section) => section.label)).toEqual([
      null,
      'Community',
      'Management',
      'Admin',
    ]);
  });

  it('keeps dashboard in its own top section', () => {
    expect(NAV_SECTIONS[0]!.items).toHaveLength(1);
    expect(NAV_SECTIONS[0]!.items[0]!.id).toBe('dashboard');
  });

  it('represents each NAV_ITEMS id exactly once across sections', () => {
    const allIds = NAV_SECTIONS.flatMap((section) => section.items.map((item) => item.id));
    const uniqueIds = new Set(allIds);

    expect(allIds).toHaveLength(NAV_ITEMS.length);
    expect(uniqueIds.size).toBe(NAV_ITEMS.length);

    for (const item of NAV_ITEMS) {
      expect(allIds.filter((id) => id === item.id)).toHaveLength(1);
    }
  });

  it('Move In/Out is a row of its own, directly after Leases in Management', () => {
    const ids = NAV_SECTIONS.find((section) => section.label === 'Management')!.items.map((item) => item.id);
    expect(ids.slice(0, 2)).toEqual(['leases', 'move-in-out']);
    expect(NAV_SECTIONS.find((section) => section.label === 'Admin')!.items.map((item) => item.id)).not.toContain(
      'move-in-out',
    );
  });

  it('the finance path selects Payments', () => {
    expect(getActiveItemId(NAV_ITEMS, '/communities/1/finance', '')).toBe('payments');
    expect(getActiveItemId(NAV_ITEMS, '/communities/1/finance', '?tab=ledger')).toBe('payments');
    expect(getActiveItemId(NAV_ITEMS.filter((i) => i.id !== 'payments'), '/communities/1/finance', '')).toBeNull();
  });

  it('has one Violations item, in Management, with no separate report item', () => {
    const violations = NAV_ITEMS.filter((i) => i.featureKey === 'hasViolations');
    expect(violations.map((i) => i.id)).toEqual(['violations-inbox']);
    expect(violations[0]!.label).toBe('Violations');
    expect(violations[0]!.href(7)).toBe('/violations?communityId=7');
    const sectionOf = (id: string) => NAV_SECTIONS.find((s) => s.items.some((i) => i.id === id))?.label;
    expect(sectionOf('violations-inbox')).toBe('Management');
    expect(NAV_SECTIONS.find((s) => s.label === 'Admin')?.items.map((i) => i.id)).not.toContain('violations-inbox');
  });

  it('shows the one Violations item to owners, tenants and managers alike', () => {
    for (const [role, isUnitOwner] of [
      ['resident', true],
      ['resident', false],
      ['property_manager', undefined],
      ['root_manager', undefined],
    ] as const) {
      const visible = getVisibleItems(NAV_ITEMS, role, ALL_FEATURES, isUnitOwner).filter((i) =>
        i.href(7).startsWith('/violations'),
      );
      expect(visible.map((i) => i.id), `${role} owner=${isUnitOwner}`).toEqual(['violations-inbox']);
    }
  });
});

describe('getVisibleItems', () => {
  it('shows all main items to residents in condo communities', () => {
    const items = getVisibleItems(NAV_ITEMS, 'resident', ALL_FEATURES, true);
    const ids = items.map((i) => i.id);
    expect(ids).toContain('dashboard');
    expect(ids).toContain('documents');
    expect(ids).toContain('meetings');
    expect(ids).toContain('announcements');
    expect(ids).toContain('board');
    expect(ids).toContain('operations');
  });

  it('hides admin items from residents', () => {
    const items = getVisibleItems(NAV_ITEMS, 'resident', ALL_FEATURES, true);
    const ids = items.map((i) => i.id);
    expect(ids).not.toContain('compliance');
    expect(ids).not.toContain('contracts');
    expect(ids).not.toContain('audit-trail');
  });

  it('shows payments to unit owners but hides it from tenants (finance dead-end)', () => {
    const owner = getVisibleItems(NAV_ITEMS, 'resident', ALL_FEATURES, true).map((i) => i.id);
    const tenant = getVisibleItems(NAV_ITEMS, 'resident', ALL_FEATURES, false).map((i) => i.id);
    expect(owner).toContain('payments');
    expect(tenant).not.toContain('payments');
  });

  // D9 (2026-11-20 resident review): the insurance hub's RBAC cell excludes
  // tenants (legal review 2026-07-17), so the link only led a condo tenant to
  // two permanent error banners. The page now redirects them too.
  it('shows Insurance to owners and management but hides it from tenants', () => {
    const condo = getFeaturesForCommunity('condo_718');
    expect(condo.hasInsuranceHub).toBe(true);
    const owner = getVisibleItems(NAV_ITEMS, 'resident', condo, true).map((i) => i.id);
    const tenant = getVisibleItems(NAV_ITEMS, 'resident', condo, false).map((i) => i.id);
    const manager = getVisibleItems(NAV_ITEMS, 'property_manager', condo).map((i) => i.id);
    expect(owner).toContain('insurance');
    expect(manager).toContain('insurance');
    expect(tenant).not.toContain('insurance');
    // Control: the tenant still sees the community surfaces open to them.
    expect(tenant).toContain('documents');
  });

  // The leases page redirects every non-admin, so an apartment tenant's
  // Leases link bounced straight back to the dashboard.
  it('shows Leases only to the management tier', () => {
    const apartment = getFeaturesForCommunity('apartment');
    expect(apartment.hasLeaseTracking).toBe(true);
    const tenant = getVisibleItems(NAV_ITEMS, 'resident', apartment, false).map((i) => i.id);
    const manager = getVisibleItems(NAV_ITEMS, 'property_manager', apartment).map((i) => i.id);
    expect(tenant).not.toContain('leases');
    expect(manager).toContain('leases');
    // Control: the tenant keeps the apartment surfaces open to residents.
    expect(tenant).toContain('packages');
  });

  // R-5 (2026-11-11 empty-state audit): owners and tenants can submit ARC
  // applications, but the only ARC link was admin-gated, so the resident
  // sidebar had no way to reach the page.
  it('shows ARC Requests to owners and tenants where the community type has ARC', () => {
    const owner = getVisibleItems(NAV_ITEMS, 'resident', ALL_FEATURES, true).map((i) => i.id);
    const tenant = getVisibleItems(NAV_ITEMS, 'resident', ALL_FEATURES, false).map((i) => i.id);
    expect(owner).toContain('arc-requests');
    expect(tenant).toContain('arc-requests');
    const manager = getVisibleItems(NAV_ITEMS, 'property_manager', ALL_FEATURES).map((i) => i.id);
    expect(manager).toContain('arc-requests');
  });

  it('groups ARC Requests under Management, not an Admin heading residents would see', () => {
    const sectionOf = (id: string) => NAV_SECTIONS.find((s) => s.items.some((i) => i.id === id))?.label;
    expect(sectionOf('arc-requests')).toBe('Management');
    expect(sectionOf('arc-requests')).toBe(sectionOf('violations-inbox'));
  });

  it('hides ARC Requests from residents of an apartment community (no hasARC)', () => {
    const apartment = getFeaturesForCommunity('apartment');
    expect(apartment.hasARC).toBe(false);
    const ids = getVisibleItems(NAV_ITEMS, 'resident', apartment, true).map((i) => i.id);
    expect(ids).not.toContain('arc-requests');
  });

  it('shows admin items to the management tier', () => {
    const items = getVisibleItems(NAV_ITEMS, 'property_manager', ALL_FEATURES);
    const ids = items.map((i) => i.id);
    expect(ids).toContain('compliance');
    expect(ids).toContain('contracts');
    expect(ids).toContain('audit-trail');
  });

  it('hides feature-gated items when feature is disabled', () => {
    const items = getVisibleItems(NAV_ITEMS, 'property_manager', APARTMENT_FEATURES);
    const ids = items.map((i) => i.id);
    // Apartments have meetings, so it should be visible
    expect(ids).toContain('meetings');
    // Apartments don't have compliance or violations
    expect(ids).not.toContain('compliance');
    expect(ids).not.toContain('contracts');
    expect(ids).not.toContain('violations-inbox');
  });

  // Roadmap 2.9 / INF-02: a null role used to see every item here, while the
  // palette's copy of the gate hid role-gated ones. The shared gate hides them
  // (fails closed); null FEATURES still skip the feature gate.
  it('shows every ungated item, and no role-gated one, when role/features are null', () => {
    const items = getVisibleItems(NAV_ITEMS, null, null);
    expect(items.map((i) => i.id)).toEqual(
      NAV_ITEMS.filter((i) => !i.visibility).map((i) => i.id),
    );
    expect(NAV_ITEMS.some((i) => i.visibility)).toBe(true);
  });

  it('hides packages and visitors for HOA communities (regression)', () => {
    // hasPackageLogging=false at the community-type layer must hide the
    // packages nav item entirely so users do not click into a guard state
    // they cannot resolve. Same for visitors.
    const items = getVisibleItems(NAV_ITEMS, 'property_manager', HOA_FEATURES);
    const ids = items.map((i) => i.id);
    expect(ids).not.toContain('packages');
    expect(ids).not.toContain('visitors');
  });

  it('shows the Website (site editor) launcher to the management tier only', () => {
    // The editor route is management-tier, so the community-sidebar launcher is
    // gated the same way — never a dead link. `designation` is orthogonal
    // (ADR-006): a resident who holds a board seat still does not see it.
    const withEditor = { ...ALL_FEATURES, hasSiteEditor: true };
    expect(getVisibleItems(NAV_ITEMS, 'property_manager', withEditor).map((i) => i.id)).toContain('website');
    expect(getVisibleItems(NAV_ITEMS, 'root_manager', withEditor).map((i) => i.id)).toContain('website');
    // Residents (owner or tenant) never see it, even with the feature on.
    expect(getVisibleItems(NAV_ITEMS, 'resident', withEditor, true).map((i) => i.id)).not.toContain('website');
    expect(getVisibleItems(NAV_ITEMS, 'resident', withEditor, false).map((i) => i.id)).not.toContain('website');
  });

  it('hides the Website launcher when the plan lacks the site editor', () => {
    const noEditor = { ...ALL_FEATURES, hasSiteEditor: false };
    expect(getVisibleItems(NAV_ITEMS, 'property_manager', noEditor).map((i) => i.id)).not.toContain('website');
  });
});

describe('nav href generation', () => {
  it('uses canonical community-scoped paths for primary finance screens', () => {
    const byId = new Map(NAV_ITEMS.map((item) => [item.id, item]));

    expect(byId.get('documents')?.href(42)).toBe('/communities/42/documents');
    expect(byId.get('meetings')?.href(42)).toBe('/communities/42/meetings');
    expect(byId.get('payments')?.href(42)).toBe('/communities/42/payments');
    expect(byId.get('compliance')?.href(42)).toBe('/communities/42/compliance');
  });

  it('the Website nav item opens the website home', () => {
    // Both land on /pm/website (status, looks, records), not the editor or the
    // retired wizard. The portfolio rail has no tenant in scope, so the home
    // bounces it to the community picker.
    const community = new Map(NAV_ITEMS.map((item) => [item.id, item]));
    const portfolio = new Map(PM_NAV_ITEMS.map((item) => [item.id, item]));

    expect(community.get('website')?.href(42)).toBe('/pm/website?communityId=42');
    // The portfolio rail opens the website home too (option 1), not the editor.
    expect(portfolio.get('branding')?.href(0)).toBe('/pm/website');
  });

  it('counts the missing Florida records on the Website item', () => {
    expect(NAV_ITEMS.find((item) => item.id === 'website')?.badgeSignal).toBe('missingRecords');
  });

  it('highlights Website on the overview, the old look address and the editor', () => {
    // `matchPrefixes` used to be ['/pm/settings'] alone, which silently stopped
    // matching the moment traffic moved to /pm/website-editor. /pm/website/looks
    // is now only a redirect into the editor, but a bookmark still lands there.
    expect(getActiveItemId(NAV_ITEMS, '/pm/website')).toBe('website');
    expect(getActiveItemId(NAV_ITEMS, '/pm/website/looks')).toBe('website');
    expect(getActiveItemId(NAV_ITEMS, '/pm/website-editor')).toBe('website');
    expect(getActiveItemId(PM_NAV_ITEMS, '/pm/website-editor')).toBe('branding');
    expect(getActiveItemId(PM_NAV_ITEMS, '/pm/website')).toBe('branding');
  });

  it('never targets a compatibility redirect bridge page', () => {
    // Top-level bridge stubs that immediately server-redirect to
    // /communities/:id/... — one click must not cost two route loads.
    const bridgePathnames = ['/documents', '/payments', '/finance', '/assessments'];

    for (const item of [...NAV_ITEMS, ...PM_NAV_ITEMS]) {
      const pathname = item.href(42).split('?')[0]!;
      expect(
        bridgePathnames.includes(pathname),
        `nav item "${item.id}" links to redirect bridge ${pathname}`,
      ).toBe(false);
    }
  });
});

describe('resolveDashboardHref', () => {
  it('links lease-tracking communities straight to the apartment dashboard', () => {
    expect(
      resolveDashboardHref(42, { ...ALL_FEATURES, hasLeaseTracking: true }),
    ).toBe('/dashboard/apartment?communityId=42');
  });

  it('links non-lease communities to the generic dashboard', () => {
    expect(resolveDashboardHref(42, ALL_FEATURES)).toBe('/dashboard?communityId=42');
  });

  it('falls back to the generic dashboard when features are unknown', () => {
    expect(resolveDashboardHref(42, null)).toBe('/dashboard?communityId=42');
  });
});

describe('resolveNavItemHref', () => {
  it('resolves every PM item to its real /pm/... destination when communityId is null', () => {
    // Regression: the PM portal renders with community = null (cross-community
    // context, no tenant header), and the old sidebar logic sent EVERY PM nav
    // item to the /select-community fallback — a fully dead PM nav.
    for (const item of PM_NAV_ITEMS) {
      const href = resolveNavItemHref(item, null, true);
      expect(href, `PM item "${item.id}"`).toBe(item.href(0));
      expect(href.startsWith('/pm/'), `PM item "${item.id}" resolves to ${href}`).toBe(true);
    }
  });

  it('keeps the community-scoped href when communityId is present', () => {
    const documents = NAV_ITEMS.find((item) => item.id === 'documents')!;
    expect(resolveNavItemHref(documents, 42, false)).toBe('/communities/42/documents');
  });

  it('falls back to the community picker for community items without tenant context', () => {
    const documents = NAV_ITEMS.find((item) => item.id === 'documents')!;
    expect(resolveNavItemHref(documents, null, false)).toBe('/select-community');
  });
});

describe('getActiveItemId', () => {
  it('matches dashboard pathname', () => {
    expect(getActiveItemId(NAV_ITEMS, '/dashboard')).toBe('dashboard');
    expect(getActiveItemId(NAV_ITEMS, '/dashboard/apartment')).toBe('dashboard');
  });

  it('matches documents pathname', () => {
    expect(getActiveItemId(NAV_ITEMS, '/communities/1/documents')).toBe('documents');
    expect(getActiveItemId(NAV_ITEMS, '/documents')).toBe('documents');
  });

  it('matches canonical payments path', () => {
    expect(getActiveItemId(NAV_ITEMS, '/communities/1/payments')).toBe('payments');
  });

  it('highlights the one Violations item on the list, the report form and a case', () => {
    expect(getActiveItemId(NAV_ITEMS, '/violations')).toBe('violations-inbox');
    expect(getActiveItemId(NAV_ITEMS, '/violations/report')).toBe('violations-inbox');
    expect(getActiveItemId(NAV_ITEMS, '/violations/12')).toBe('violations-inbox');
  });

  it('matches board and operations paths', () => {
    expect(getActiveItemId(NAV_ITEMS, '/communities/1/board/polls')).toBe('board');
    expect(getActiveItemId(NAV_ITEMS, '/communities/1/operations')).toBe('operations');
  });

  it('matches PM paths', () => {
    expect(getActiveItemId(PM_NAV_ITEMS, '/pm/dashboard/communities')).toBe('communities');
    expect(getActiveItemId(PM_NAV_ITEMS, '/pm/settings/branding')).toBe('branding');
  });

  it('one Directory item covers the Directory, its old routes and resident import — not Dashboard', () => {
    for (const path of ['/dashboard/directory', '/dashboard/units', '/dashboard/residents', '/dashboard/import-residents', '/dashboard/import-units']) {
      expect(getActiveItemId(NAV_ITEMS, path)).toBe('directory');
    }
    expect(NAV_ITEMS.some((i) => i.id === 'residents' || i.id === 'units')).toBe(false);
  });

  it('the Directory carries the pending-join-request badge signal and stays manager-only', () => {
    const directory = NAV_ITEMS.find((i) => i.id === 'directory');
    expect(directory?.badgeSignal).toBe('pendingJoinRequests');
    expect(directory?.visibility).toBe('admin');
    expect(directory?.href(9)).toBe('/dashboard/directory?communityId=9');
  });

  it('returns null for unmatched paths', () => {
    expect(getActiveItemId(NAV_ITEMS, '/unknown')).toBeNull();
  });
});

describe('isPmPortfolioPath', () => {
  it('matches the cross-community portfolio routes', () => {
    expect(isPmPortfolioPath('/pm/dashboard/communities')).toBe(true);
    expect(isPmPortfolioPath('/pm/dashboard/communities/new')).toBe(true);
    expect(isPmPortfolioPath('/pm/portfolio/templates')).toBe(true);
    expect(isPmPortfolioPath('/pm/reports')).toBe(true);
  });

  it('does NOT match community-scoped pages that merely live under /pm/', () => {
    // Each of these requires ?communityId= and must keep the community nav —
    // the "Website tab swaps the whole sidebar" regression.
    expect(isPmPortfolioPath('/pm/settings/website')).toBe(false);
    expect(isPmPortfolioPath('/pm/settings/branding')).toBe(false);
    expect(isPmPortfolioPath('/pm/site-preview')).toBe(false);
    expect(isPmPortfolioPath('/pm/onboarding/website')).toBe(false);
    expect(isPmPortfolioPath('/pm/website-editor')).toBe(false);
    expect(isPmPortfolioPath('/pm/website')).toBe(false);
    expect(isPmPortfolioPath('/pm/website/looks')).toBe(false);
    // Per-community PM dashboard redirect — not the portfolio list.
    expect(isPmPortfolioPath('/pm/dashboard/12')).toBe(false);
  });

  it('does not match non-PM paths or partial segment collisions', () => {
    expect(isPmPortfolioPath('/dashboard')).toBe(false);
    expect(isPmPortfolioPath('/select-community')).toBe(false);
    expect(isPmPortfolioPath('/pm/reports-archive')).toBe(false);
  });
});

describe('PAGE_TITLES', () => {
  it('has entries for all nav item IDs', () => {
    for (const item of NAV_ITEMS) {
      expect(PAGE_TITLES[item.id]).toBeDefined();
    }
  });

  it('has entries for PM nav item IDs', () => {
    for (const item of PM_NAV_ITEMS) {
      expect(PAGE_TITLES[item.id]).toBeDefined();
    }
  });
});

describe('Emergency Alerts entry (audit F-14)', () => {
  it('exists for owners and managers (tenants have no read), gated on the feature, in Community', () => {
    const item = NAV_ITEMS.find((i) => i.id === 'emergency');
    expect(item).toBeDefined();
    expect(item?.visibility).toBe('owner_or_admin');
    expect(item?.featureKey).toBe('hasEmergencyNotifications');
    expect(item?.href(7)).toBe('/emergency?communityId=7');
    expect(NAV_SECTIONS.find((s) => s.label === 'Community')?.items.map((i) => i.id)).toContain('emergency');
  });
});
