/**
 * The Settings page on the settings template: its menu, its sections and the
 * links it draws.
 *
 * On the apex (or `www`, or a preview host) the community comes only from
 * `?communityId=`. A bare `/settings/account` there has no tenant context, so
 * middleware bounces it to /select-community and the member has to pick their
 * community again just to edit their own name. Every link in the menu carries
 * `?communityId=` (pattern: `lib/dashboard/quick-actions.ts`, `updateContact`).
 * Each section's heading carries the id the menu jumps to.
 */
import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const { requireAuthenticatedUserIdMock, requireCommunityMembershipMock } = vi.hoisted(() => ({
  requireAuthenticatedUserIdMock: vi.fn(),
  requireCommunityMembershipMock: vi.fn(),
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('NEXT_REDIRECT');
  }),
}));

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));

vi.mock('@/lib/request/page-auth-context', () => ({
  requirePageAuthenticatedUserId: requireAuthenticatedUserIdMock,
}));
vi.mock('@/lib/request/page-community-context', () => ({
  requirePageCommunityMembership: requireCommunityMembershipMock,
}));

// The page's interactive cards are client components with their own data
// hooks; none of them is under test here.
const { Null } = vi.hoisted(() => ({ Null: () => null }));
vi.mock('@/components/settings/notification-preferences', () => ({ NotificationPreferencesForm: Null }));
vi.mock('@/components/settings/accessibility-settings', () => ({ AccessibilitySettings: Null }));
vi.mock('@/components/settings/community-profile-card-lazy', () => ({ LazyCommunityProfileCard: Null }));
vi.mock('@/components/settings/settings-sections-lazy', () => ({
  LazySnowbirdDigestCard: Null,
  LazySmsConsentCard: Null,
  LazyEmailFooterCard: Null,
  LazyAccessSettingsCard: Null,
}));
vi.mock('@/components/settings/notice-consent-card', () => ({ NoticeConsentCard: Null }));
vi.mock('@/components/settings/SupportAccessSettings', () => ({ SupportAccessSettings: Null }));
vi.mock('@/components/shared/page-header-help-button', () => ({
  PageHeaderHelpButton: Null,
  useHelpButtonAvailable: () => false,
}));

vi.mock('@propertypro/db', () => ({ users: {} }));
vi.mock('@propertypro/db/filters', () => ({ eq: vi.fn() }));
vi.mock('@propertypro/db/unsafe', () => ({
  createUnscopedClient: () => ({
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ phone: null, phoneVerifiedAt: null }] }) }) }),
  }),
}));
const smsFlag = vi.hoisted(() => ({ value: false }));
vi.mock('@/lib/sms/dispatch-flag', () => ({ isSmsDispatchGloballyEnabled: () => smsFlag.value }));

import SettingsPage from '../../src/app/(authenticated)/settings/page';

async function renderSettings(searchParams: Record<string, string>): Promise<string> {
  const element = await SettingsPage({ searchParams: Promise.resolve(searchParams) });
  return renderToStaticMarkup(element);
}

const RESIDENT = {
  communityId: 42,
  communityName: 'Sunset Condos',
  role: 'resident',
  isUnitOwner: true,
  isAdmin: false,
  designation: null,
  communityType: 'condo_718',
  subscriptionPlan: 'professional',
  smsDispatchEnabled: false,
};
const MANAGER = { ...RESIDENT, role: 'property_manager', isUnitOwner: false, isAdmin: true };

function hrefs(html: string): string[] {
  return [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]!.replace(/&amp;/g, '&'));
}

describe('every menu section has its heading', () => {
  const PERSONAS: Record<string, { membership: Record<string, unknown>; sms?: boolean }> = {
    rootManagerCondo: { membership: { ...RESIDENT, role: 'root_manager', isUnitOwner: false, isAdmin: true } },
    propertyManagerCondo: { membership: MANAGER },
    owner: { membership: RESIDENT },
    tenant: { membership: { ...RESIDENT, isUnitOwner: false } },
    rootManagerApartment: {
      membership: { ...RESIDENT, role: 'root_manager', isUnitOwner: false, isAdmin: true, communityType: 'apartment' },
    },
    smsEnabled: { membership: { ...RESIDENT, smsDispatchEnabled: true }, sms: true },
  };
  const COMMUNITY_SECTIONS = ['community-profile', 'email-footer', 'tenant-access', 'support-access'];

  for (const [name, { membership, sms }] of Object.entries(PERSONAS)) {
    it(name, async () => {
      vi.clearAllMocks();
      requireAuthenticatedUserIdMock.mockResolvedValue('user-1');
      requireCommunityMembershipMock.mockResolvedValue(membership);
      smsFlag.value = !!sms;
      const html = await renderSettings({ communityId: '42' });

      if (sms) expect(html).toMatch(/<h2[^>]* id="sms-alerts"/);
      const sectionIds = [...html.matchAll(/<a[^>]* href="#([^"]+)"/g)].map((m) => m[1]!);
      expect(sectionIds.length).toBeGreaterThan(0);
      for (const id of sectionIds) {
        expect(html, id).toMatch(new RegExp(`<h2[^>]* id="${id}"`));
      }
      if (!membership.isAdmin) {
        for (const id of COMMUNITY_SECTIONS) {
          expect(html, id).not.toMatch(new RegExp(`<h2[^>]* id="${id}"`));
        }
      }
      smsFlag.value = false;
    });
  }
});

describe('settings page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAuthenticatedUserIdMock.mockResolvedValue('user-1');
    requireCommunityMembershipMock.mockResolvedValue(RESIDENT);
  });

  it('links Account in the menu with the current communityId', async () => {
    const html = await renderSettings({ communityId: '42' });

    expect(hrefs(html)).toContain('/settings/account?communityId=42');
    expect(html).not.toContain('href="/settings/account"');
  });

  it('control: the page rendered for the requested community', async () => {
    await renderSettings({ communityId: '42' });

    expect(requireCommunityMembershipMock).toHaveBeenCalledWith(42, 'user-1');
  });

  it('gives a manager a menu whose every link carries communityId, and no Payments & billing section', async () => {
    requireCommunityMembershipMock.mockResolvedValue(MANAGER);
    const html = await renderSettings({ communityId: '42' });

    const links = hrefs(html).filter((h) => h.startsWith('/settings'));
    // The pages off /settings; the sections on it are `#id` anchors that jump in place.
    expect(links.length).toBeGreaterThanOrEqual(3);
    for (const link of links) expect(link).toContain('communityId=42');
    expect(links).toContain('/settings/payments?communityId=42');
    expect(hrefs(html)).toContain('#community-profile');
    expect(html).not.toContain('Payments &amp; billing');
    expect(html).not.toContain('Payments & billing');
  });

  it('puts the id the menu jumps to on each section heading', async () => {
    requireCommunityMembershipMock.mockResolvedValue(MANAGER);
    const html = await renderSettings({ communityId: '42' });

    for (const id of [
      'notifications',
      'display',
      'community-profile',
      'email-footer',
      'tenant-access',
      'support-access',
    ]) {
      expect(html, id).toMatch(new RegExp(`<h2[^>]* id="${id}"`));
    }
    // Text alerts is off in this fixture, and so is its heading and its menu item.
    expect(html).not.toMatch(/<h2[^>]* id="sms-alerts"/);
  });

  it('shows a tenant no Community group and no community sections', async () => {
    requireCommunityMembershipMock.mockResolvedValue({ ...RESIDENT, isUnitOwner: false });
    const html = await renderSettings({ communityId: '42' });

    expect(html).not.toContain('>Community<');
    for (const id of ['community-profile', 'email-footer', 'tenant-access', 'support-access']) {
      expect(html, id).not.toMatch(new RegExp(`<h2[^>]* id="${id}"`));
    }
    expect(html).toMatch(/<h2[^>]* id="notifications"/);
    expect(html).toMatch(/<h2[^>]* id="display"/);
  });

  it('rules off each block that follows the notification form, so Save reads as the form\'s own', async () => {
    requireCommunityMembershipMock.mockResolvedValue(RESIDENT);
    const html = await renderSettings({ communityId: '42' });

    for (const block of ['community-digest', 'notice-consent']) {
      expect(html, block).toMatch(
        new RegExp(`<div[^>]*class="[^"]*\\bborder-t\\b[^"]*"[^>]*data-block="${block}"|<div[^>]*data-block="${block}"[^>]*class="[^"]*\\bborder-t\\b`),
      );
    }
  });

  it('draws the page title and description from PageHeader', async () => {
    const html = await renderSettings({ communityId: '42' });

    expect(html).toMatch(/<h1[^>]*>Settings<\/h1>/);
    expect(html).toContain('Your preferences, and this community');
  });
});
