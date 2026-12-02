import { PLAN_FEATURES, resolvePlanId } from '@propertypro/shared';
import type { CommunityRole } from '@propertypro/shared';

/** The person's role as the profile menu says it. null when they have none. */
export function roleInWords(
  role: CommunityRole | null,
  isUnitOwner: boolean,
  designation: string | null,
): string | null {
  if (role === null) return null;
  if (role === 'root_manager') return 'Root Manager';
  if (role === 'property_manager') return 'Property Manager';
  if (designation === 'board_president') return 'Board President';
  if (designation === 'board_member') return 'Board Member';
  return isUnitOwner ? 'Owner' : 'Tenant';
}

/** "Role", or for a manager "Role · Plan name" / "Role · No plan". */
export function profileRoleLine(
  role: CommunityRole | null,
  isUnitOwner: boolean,
  designation: string | null,
  plan: string | null,
): string | null {
  const words = roleInWords(role, isUnitOwner, designation);
  if (words === null) return null;
  if (role !== 'root_manager' && role !== 'property_manager') return words;
  const planId = plan ? resolvePlanId(plan) : null;
  return `${words} · ${planId ? PLAN_FEATURES[planId].displayName : 'No plan'}`;
}
