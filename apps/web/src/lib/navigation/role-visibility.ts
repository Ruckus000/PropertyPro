/**
 * The one role-visibility gate for navigation surfaces (roadmap 2.9 / INF-02).
 *
 * The sidebar (`nav-config.ts`) and the command palette / mobile search
 * (`feature-registry.ts`) each carried their own copy of this rule over their
 * own union. They agreed on every role but one case: with NO role, the
 * sidebar's copy let admin-gated items through while the registry's hid them,
 * and `app-sidebar.tsx` had to filter them out again downstream. One function
 * means the two can no longer disagree.
 *
 * - `'all'`: every viewer, including one with no role yet.
 * - `'admin'`: management tier only (`property_manager` / `root_manager`).
 * - `'owner_or_admin'`: unit owners + management tier. Use it for any surface
 *   whose RBAC cell admits `owner` but not `tenant` — today `finances`
 *   (Payments) and `insurance` (the insurance hub; tenant read was ruled out
 *   by the 2026-07-17 legal review). Callers must pass `isUnitOwner`; without
 *   it an owner is treated as a tenant (fail closed).
 *
 * - `'admin_or_board'`: management tier + a unit owner who holds a board seat
 *   (`designation` is `board_member` or `board_president`). Today only
 *   Compliance reads it, because an owner on the board is the one person
 *   outside management who is answerable for the association's website
 *   records. A TENANT with a seat is not admitted (fail closed on
 *   `isUnitOwner`), and neither is an owner with no seat.
 *
 * A gated item with no role fails closed. This is display only — every route
 * behind these links enforces its own gate.
 */
import { isAdminRole, type CommunityRole } from '@propertypro/shared';

export type RoleVisibility = 'all' | 'admin' | 'owner_or_admin' | 'admin_or_board';

const BOARD_SEATS: readonly string[] = ['board_member', 'board_president'];

export function matchesRoleVisibility(
  gate: RoleVisibility,
  role: CommunityRole | null,
  isUnitOwner?: boolean,
  designation?: string | null,
): boolean {
  if (gate === 'all') return true;
  if (!role) return false;
  const admin = isAdminRole(role);
  if (gate === 'owner_or_admin') return admin || isUnitOwner === true;
  if (gate === 'admin_or_board') {
    return admin || (isUnitOwner === true && designation != null && BOARD_SEATS.includes(designation));
  }
  return admin; // 'admin'
}
