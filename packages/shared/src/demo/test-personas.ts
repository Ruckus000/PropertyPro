/**
 * Extra sign-in roles for an internal testing demo.
 *
 * Every demo has two logins, `demo-board@` and `demo-resident@`. A demo created
 * for internal testing also gets one login per role below, so the whole role
 * matrix can be exercised on production without a password: the demo link's
 * entry buttons sign in as any of them.
 *
 * The emails are synthetic (no MX exists for `*.getpropertypro.com`) and carry
 * the demo's slug, so a login belongs to exactly one demo. Lifecycle code that
 * retires a demo (expiry, admin delete, conversion) bans every address
 * `allDemoTestPersonaEmails` returns, whether or not the demo had them.
 */
import { BOARD_DESIGNATIONS, type BoardDesignation } from '../role-transition';

type DemoCommunityType = 'condo_718' | 'hoa_720' | 'apartment';

/** The seeder's input vocabulary (`packages/db/src/seed/community/types.ts`). */
type PersonaSeedRole = 'owner' | 'tenant' | 'property_manager' | 'root_manager';

export interface DemoTestPersona {
  /** URL-safe key; also the email's local part after `demo-`. */
  key: string;
  label: string;
  seedRole: PersonaSeedRole;
  designation?: BoardDesignation;
  communityTypes: readonly DemoCommunityType[];
}

const ALL_TYPES = ['condo_718', 'hoa_720', 'apartment'] as const;
const ASSOCIATIONS = ['condo_718', 'hoa_720'] as const;

export const DEMO_TEST_PERSONAS: readonly DemoTestPersona[] = [
  { key: 'root-manager', label: 'Root Manager', seedRole: 'root_manager', communityTypes: ALL_TYPES },
  { key: 'property-manager', label: 'Property Manager', seedRole: 'property_manager', communityTypes: ALL_TYPES },
  {
    key: 'board-president',
    label: 'Board President (owner)',
    seedRole: 'owner',
    designation: BOARD_DESIGNATIONS[0],
    communityTypes: ASSOCIATIONS,
  },
  {
    key: 'board-seat',
    label: 'Board Member (owner)',
    seedRole: 'owner',
    designation: BOARD_DESIGNATIONS[1],
    communityTypes: ASSOCIATIONS,
  },
  { key: 'renter', label: 'Tenant', seedRole: 'tenant', communityTypes: ALL_TYPES },
];

export function demoTestPersonaEmail(slug: string, key: string): string {
  return `demo-${key}@${slug}.getpropertypro.com`;
}

export function demoTestPersonasFor(communityType: string): DemoTestPersona[] {
  return DEMO_TEST_PERSONAS.filter((p) =>
    (p.communityTypes as readonly string[]).includes(communityType),
  );
}

export function findDemoTestPersona(key: string): DemoTestPersona | undefined {
  return DEMO_TEST_PERSONAS.find((p) => p.key === key);
}

/** Every test-persona email a demo with this slug could hold. */
export function allDemoTestPersonaEmails(slug: string): string[] {
  return DEMO_TEST_PERSONAS.map((p) => demoTestPersonaEmail(slug, p.key));
}
