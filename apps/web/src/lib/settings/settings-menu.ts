/**
 * The Settings menu: one pure builder every Settings page calls on the server.
 *
 * Each condition below is the predicate the target page already uses (same
 * functions, not equivalent ones), so nobody is offered a page that bounces
 * them. `settings-menu-builder.test.ts` walks every persona through both the
 * menu and each page's gate. Every input is already on the membership the page
 * loaded, plus one env read: no extra queries.
 *
 * Keep this module free of server-only imports: it is imported by tests and by
 * the client menu for its types.
 */
import {
  canViewBilling,
  getFeaturesForCommunity,
  hasBoardDesignation,
} from '@propertypro/shared';
import { checkPermissionV2 } from '@/lib/db/access-control';
import type { CommunityMembership } from '@/lib/api/community-membership';
import { isSmsDispatchGloballyEnabled } from '@/lib/sms/dispatch-flag';

export type SettingsMenuId =
  | 'account'
  | 'notifications'
  | 'sms-alerts'
  | 'display'
  | 'community-profile'
  | 'email-footer'
  | 'tenant-access'
  | 'support-access'
  | 'billing'
  | 'payments'
  | 'roles'
  | 'export'
  | 'transparency';

export interface SettingsMenuItem {
  id: SettingsMenuId;
  label: string;
  /** Always carries `?communityId=`; section items are `/settings?communityId=N#<id>`. */
  href: string;
  /** True for items that are sections of `/settings` (they jump in page there). */
  section: boolean;
}

export interface SettingsMenuGroup {
  label: 'Personal' | 'Community';
  items: SettingsMenuItem[];
}

export type SettingsMenuMembership = Pick<
  CommunityMembership,
  | 'communityId'
  | 'role'
  | 'isAdmin'
  | 'isUnitOwner'
  | 'designation'
  | 'communityType'
  | 'smsDispatchEnabled'
>;

export function buildSettingsMenu(
  m: SettingsMenuMembership,
  env: { smsGloballyEnabled: boolean },
): SettingsMenuGroup[] {
  const q = `communityId=${m.communityId}`;
  const section = (id: SettingsMenuId, label: string): SettingsMenuItem => ({
    id,
    label,
    href: `/settings?${q}#${id}`,
    section: true,
  });
  const page = (id: SettingsMenuId, label: string, path: string): SettingsMenuItem => ({
    id,
    label,
    href: `${path}?${q}`,
    section: false,
  });

  const smsAvailable = m.smsDispatchEnabled && env.smsGloballyEnabled;
  const showTenantAccess = m.isAdmin && m.communityType !== 'apartment';
  const showTransparency =
    getFeaturesForCommunity(m.communityType).hasTransparencyPage &&
    // `write`, not `read`: the page's only action (PATCH transparency/settings) needs it,
    // so a resident who can read but not save is not offered a page they cannot use.
    checkPermissionV2(m.role, m.communityType, 'settings', 'write', {
      isUnitOwner: m.isUnitOwner,
    });

  const personal: SettingsMenuItem[] = [
    page('account', 'Account', '/settings/account'),
    section('notifications', 'Notifications'),
    ...(smsAvailable ? [section('sms-alerts', 'Text alerts')] : []),
    section('display', 'Display'),
  ];

  const community: SettingsMenuItem[] = [
    ...(m.isAdmin
      ? [section('community-profile', 'Community profile'), section('email-footer', 'Email footer')]
      : []),
    ...(showTenantAccess ? [section('tenant-access', 'Tenant access')] : []),
    ...(m.isAdmin ? [section('support-access', 'Support access')] : []),
    ...(canViewBilling(m.role) ? [page('billing', 'Billing', '/settings/billing')] : []),
    ...(m.isAdmin ? [page('payments', 'Payments', '/settings/payments')] : []),
    ...(m.role === 'root_manager' ? [page('roles', 'Roles & access', '/settings/roles')] : []),
    ...(m.isAdmin || hasBoardDesignation(m.designation)
      ? [page('export', 'Data export', '/settings/export')]
      : []),
    ...(showTransparency ? [page('transparency', 'Transparency', '/settings/transparency')] : []),
  ];

  return [
    { label: 'Personal', items: personal },
    ...(community.length > 0 ? [{ label: 'Community' as const, items: community }] : []),
  ];
}

export function settingsMenuFor(m: SettingsMenuMembership): SettingsMenuGroup[] {
  return buildSettingsMenu(m, { smsGloballyEnabled: isSmsDispatchGloballyEnabled() });
}
