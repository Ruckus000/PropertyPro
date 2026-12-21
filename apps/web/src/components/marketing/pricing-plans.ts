/**
 * Plan data for the landing page's pricing section. The desktop comparison
 * table and the phone plan switcher both render from this, so the two views
 * cannot disagree about a price or a feature.
 */

/** Included in every plan, so listed once above the table instead of as rows. */
export const INCLUDED_IN_ALL = [
  'Branded website & owner portal',
  'Unlimited owners & board seats',
  'Statute monitoring',
  'Hosting and SSL',
  'Audit trail export',
  'Compliance list & deadlines',
  'Meeting notices & minutes',
];

export type PlanKey = 'essentials' | 'professional' | 'manager';

export interface Plan {
  key: PlanKey;
  name: string;
  /** Monthly price without the "/mo" suffix, or a phrase for quoted plans. */
  amount: string;
  perMonth: boolean;
  forWhom: string;
  /** A second line under `forWhom`, e.g. a worked price for a portfolio. */
  example?: string;
  cta: { label: string; href: string; primary: boolean };
  /**
   * Not "Most popular" — that is a claim about customers we do not have yet.
   * This states where we point boards, which is true.
   */
  flag?: string;
}

export const PLANS: Plan[] = [
  {
    key: 'essentials',
    name: 'Essentials',
    amount: '$199',
    perMonth: true,
    forWhom: 'Self-managed condos and HOAs getting compliant',
    cta: {
      label: 'Start free trial',
      href: '/signup?plan=essentials&communityType=condo_718',
      primary: true,
    },
    flag: 'Where most boards start',
  },
  {
    key: 'professional',
    name: 'Professional',
    amount: '$349',
    perMonth: true,
    forWhom: 'The full single-community toolkit',
    cta: {
      label: 'Start free trial',
      href: '/signup?plan=professional&communityType=condo_718',
      primary: false,
    },
  },
  {
    key: 'manager',
    name: 'Property Manager',
    // The same two plans, per association, with the volume coupons Stripe
    // applies at 3 / 6 / 11 communities (lib/billing/tier-calculator.ts).
    amount: '10–20% off',
    perMonth: false,
    forWhom: 'Essentials or Professional for each association: 10% off from 3, 15% from 6, 20% from 11',
    example: '10 associations on Essentials: $1,691.50/mo',
    cta: { label: 'Talk to us', href: '/contact', primary: false },
  },
];

/**
 * Only the rows that DIFFER between plans. A row that reads "Included" in every
 * column compares nothing; those live in INCLUDED_IN_ALL.
 * `null` renders "Not included"; a string renders as an included value.
 */
export type ComparisonRow = { label: string } & Record<PlanKey, string | null>;

export const ROWS: ComparisonRow[] = [
  {
    label: 'Your own domain',
    essentials: null,
    professional: 'Included',
    manager: 'With Professional',
  },
  {
    label: 'Unlimited manager logins',
    essentials: 'Up to 3',
    professional: 'Included',
    manager: 'With Professional',
  },
  {
    label: 'Mobile resident portal',
    essentials: null,
    professional: 'Included',
    manager: 'With Professional',
  },
  {
    label: 'E-sign, maintenance & violations',
    essentials: null,
    professional: 'Included',
    manager: 'With Professional',
  },
  {
    label: 'Portfolio roll-up & bulk posting',
    essentials: null,
    professional: null,
    manager: 'Included',
  },
  {
    label: 'Volume discount',
    essentials: null,
    professional: null,
    manager: '10% to 20%',
  },
];
