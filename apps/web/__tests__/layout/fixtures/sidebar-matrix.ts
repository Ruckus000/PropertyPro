/**
 * The viewers the sidebar list is pinned for: every combination of eight
 * viewer kinds, three community types, four plans (the last is "no
 * subscription plan") and lapsed / not, plus one shell with no community.
 * 8 x 3 x 4 x 2 + 1 = 193.
 */
import type { CommunityRole, CommunityType } from '@propertypro/shared';

export type SidebarPlan = 'essentials' | 'professional' | 'operations_plus' | null;

export interface SidebarCase {
  key: string;
  communityId: number | null;
  communityType: CommunityType | null;
  role: CommunityRole | null;
  isUnitOwner: boolean;
  designation: 'board_member' | 'board_president' | null;
  plan: SidebarPlan;
  isLapsed: boolean;
}

interface Viewer {
  name: string;
  role: CommunityRole;
  isUnitOwner: boolean;
  designation: SidebarCase['designation'];
}

const VIEWERS: readonly Viewer[] = [
  { name: 'root-manager', role: 'root_manager', isUnitOwner: false, designation: null },
  { name: 'property-manager', role: 'property_manager', isUnitOwner: false, designation: null },
  { name: 'property-manager-board-member', role: 'property_manager', isUnitOwner: false, designation: 'board_member' },
  { name: 'owner', role: 'resident', isUnitOwner: true, designation: null },
  { name: 'owner-board-member', role: 'resident', isUnitOwner: true, designation: 'board_member' },
  { name: 'owner-board-president', role: 'resident', isUnitOwner: true, designation: 'board_president' },
  { name: 'tenant', role: 'resident', isUnitOwner: false, designation: null },
  { name: 'tenant-board-member', role: 'resident', isUnitOwner: false, designation: 'board_member' },
];

const COMMUNITY_TYPES: readonly CommunityType[] = ['condo_718', 'hoa_720', 'apartment'];
const PLANS: readonly SidebarPlan[] = ['essentials', 'professional', 'operations_plus', null];

export const NO_COMMUNITY_KEY = 'no-community';

export const SIDEBAR_CASES: SidebarCase[] = [
  ...COMMUNITY_TYPES.flatMap((communityType) =>
    PLANS.flatMap((plan) =>
      [false, true].flatMap((isLapsed) =>
        VIEWERS.map(
          (viewer): SidebarCase => ({
            key: [
              communityType,
              plan ?? 'no-plan',
              isLapsed ? 'lapsed' : 'active',
              viewer.name,
            ].join('|'),
            communityId: 7,
            communityType,
            role: viewer.role,
            isUnitOwner: viewer.isUnitOwner,
            designation: viewer.designation,
            plan,
            isLapsed,
          }),
        ),
      ),
    ),
  ),
  {
    key: NO_COMMUNITY_KEY,
    communityId: null,
    communityType: null,
    role: null,
    isUnitOwner: false,
    designation: null,
    plan: null,
    isLapsed: false,
  },
];
