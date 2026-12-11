/**
 * Shared types and constants for PropertyPro Florida
 *
 * Role model (v3 / ADR-006):
 * - COMMUNITY_ROLES: the 3 community-scoped roles stored in `user_roles`
 *   (`resident` / `property_manager` / `root_manager`). `resident.isUnitOwner`
 *   distinguishes owner vs. tenant; board status is an orthogonal `designation`.
 * - platform_admin is system-scoped (not in user_roles).
 * - One active role per (user_id, community_id); ≤1 root_manager per community.
 *
 * The legacy 7-role vocabulary (owner/tenant/board_member/board_president/cam/
 * site_manager/property_manager_admin) was retired in the role-v3 collapse; this
 * type now speaks the single v3 vocabulary end-to-end.
 *
 * legacy-roles:exempt — records the vocabulary as retired.
 */

export const COMMUNITY_TYPES = ["condo_718", "hoa_720", "apartment"] as const;
export type CommunityType = (typeof COMMUNITY_TYPES)[number];

/** Human-readable display names for each community type. */
export const COMMUNITY_TYPE_DISPLAY_NAMES: Record<CommunityType, string> = {
  condo_718: 'Condo §718',
  hoa_720: 'HOA §720',
  apartment: 'Apartment',
};

/**
 * Community-scoped roles (v3 / ADR-006). The single role vocabulary:
 * `resident` (owner vs. tenant via `isUnitOwner`), `property_manager`, and
 * `root_manager` (≤1 per community). Board status is an orthogonal `designation`,
 * never a role. platform_admin is system-scoped (not in user_roles).
 */
export const COMMUNITY_ROLES = [
  "resident",
  "property_manager",
  "root_manager",
] as const;
export type CommunityRole = (typeof COMMUNITY_ROLES)[number];

/**
 * Convert a full name to initials (e.g., "John Doe" → "JD").
 * Returns "?" if name is null/empty.
 */
export function toInitials(name: string | null): string {
  if (!name || !name.trim()) return '?';
  return name
    .trim()
    .split(/\s+/)
    .map((word) => word[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

export * from './branding';
export * from './compliance/templates';
export * from './compliance/posting-deadline';
export * from './compliance/time-left';
export * from './compliance/fine-caps';
export * from './compliance/record-matching';
export * from './compliance/scoring';
export * from './access-policies';
export * from './default-document-categories';
export * from './rbac-matrix';
export * from './features';
export * from './plans';
export * from './ledger';
export * from './payables';
export * from './payment-fees';
export * from './middleware/reserved-subdomains';
export * from './middleware/subdomain-router';
export * from './validators';
export * from './esign-constants';
export * from './notice-consent';
export * from './default-faqs';
export * from './role-transition';

// PR #1a — Property Landing Page block schemas (Zod-based), from the directory
// module. The retired flat file at './site-blocks.ts' that PR #9 left behind is
// now deleted, along with its `isSafeUrl`/`isSafeImageUrl` barrel re-exports,
// which had no consumers outside their own test.
export {
  BLOCK_TYPES,
  blockTypeSchema,
  TOMBSTONE_BLOCK_TYPE,
  BLOCK_VARIANTS,
  blockVariantSchema,
  blockSchemaRegistry,
  heroBlockSchema,
  heroPhotoSchema,
  MAX_HERO_PHOTOS,
  resolveHeroPhotos,
  stripVariantSuffix,
  textBlockSchema,
  imageBlockSchema,
  documentsBlockSchema,
  meetingsBlockSchema,
  effectiveMeetingsWindowDays,
  MEETINGS_NOTICE_FLOOR_DAYS,
  MEETINGS_NOTICE_ROW_CAP,
  selectPublicMeetings,
  announcementsBlockSchema,
  contactBlockSchema,
  faqBlockSchema,
  galleryBlockSchema,
  amenitiesBlockSchema,
  paymentsBlockSchema,
  quicklinksBlockSchema,
  boardBlockSchema,
  DEFAULT_BOARD_HEADING,
  STOCK_PHOTO_IDS,
  STOCK_PHOTO_SRC,
  STOCK_PHOTO_ALT,
  STOCK_PHOTOS,
  PICKABLE_STOCK_PHOTO_IDS,
  stockPhotoSrc,
  DOCUMENT_CATEGORIES,
  documentMatchesSectionCategories,
  LINKED_FIELDS,
  resolveLinkedText,
  resolveHeroHeadline,
  parseLinkedText,
} from './site-blocks/index';
export type {
  BlockType,
  BlockVariant,
  DocumentCategory,
  HeroBlockContent,
  HeroPhoto,
  ResolvedHeroPhoto,
  TextBlockContent,
  ImageBlockContent,
  DocumentsBlockContent,
  MeetingsBlockContent,
  AnnouncementsBlockContent,
  ContactBlockContent,
  FaqBlockContent,
  FaqItem,
  GalleryBlockContent,
  GalleryImage,
  AmenitiesBlockContent,
  AmenityItem,
  PaymentsBlockContent,
  QuicklinksBlockContent,
  BoardBlockContent,
  StockPhotoId,
  StockPhotoEntry,
  StockPhotoWidth,
  StockHeroPhoto,
  LinkedField,
  LinkedFacts,
  LinkedSegment,
} from './site-blocks/index';
export {
  starterPackBlocksSchema,
  validateStarterPackBlocks,
  type StarterPackBlock,
  type StarterPackFieldError,
  type ValidateStarterPackBlocksResult,
} from './site-blocks/index';
export * from './demo-templates';
export * from './demo-content-strategies';
export * from './reauth';
export * from './support-access';
export * from './public-site-url';
export * from './demo/lifecycle';
export * from './demo/test-personas';
export * from './constants/subscription-statuses';
export * from './constants/legal';
export * from './auth/password-policy';
export * from './auth/password-policy-zod';
export * from './billing/permissions';
export * from './billing/stripe-mode';
export * from './billing/signup-trial';
export * from './billing/subscription-lifecycle';
export * from './billing/paid-grace';
export * from './billing/format-billing-date';
export * from './site/custom-domain';
export * from './site/portfolio-template-branding';

// Platform support inbox vocabulary (mailboxes, thread statuses, reply From).
// Shared because apps/web's normalizer, apps/admin's UI and the reply sender all
// need the same closed sets — see packages/shared/src/support-inbox.ts.
export * from './support-inbox';

// Platform support TICKET vocabulary (priority, category, status, event kinds).
// A distinct set from the inbox above and deliberately so: a thread is a
// conversation, a ticket is a unit of work, and either can exist without the
// other — see packages/shared/src/support-tickets.ts.
export * from './support-tickets';

// The site change model (website editor v3, Phase 4). Shared rather than
// editor-local because publish-time validation has to run server-side too —
// a gate that exists only in the client is a suggestion.
export * from './site-diff/index';

// Is a URL local or remote? Gates both destructive CLI tooling (`DATABASE_URL`)
// and the `/dev/*` login routes (`NEXT_PUBLIC_SUPABASE_URL`). Shared because
// gating on `NODE_ENV` alone cannot tell "developing" from "developing against
// production" — see the module docblock for the incident that proved it.
export * from './env/loopback';

// NOTE: the HTTP error hierarchy and Sentry request-context helper are NOT
// re-exported here. They live behind the `@propertypro/shared/http` subpath on
// purpose — see packages/shared/src/http/index.ts for why putting them in this
// barrel breaks 31 web test files that mock it with bare factories.
