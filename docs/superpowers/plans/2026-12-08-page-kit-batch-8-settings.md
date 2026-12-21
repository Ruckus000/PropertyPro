# Page Kit Batch 8 (Settings) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the nine Settings pages onto `PageLayout`, with one Settings menu on every Settings page, the private Settings kit lifted into `packages/ui` and deleted.

**Architecture:** PR 1 builds the settings frame and row parts in `packages/ui`, the menu builder and menu, and moves `/settings` and its ten section components; the owner approves its screenshots before push. PRs 2 to 4 start from `main` after PR 1 merges, each in its own worktree, built in parallel and merged one at a time (merge `origin/main` into the next before its gate).

**Tech Stack:** Next.js 15 App Router, React 19, TanStack Query, Tailwind (`cq-*` container queries), vitest (node + jsdom projects), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-page-kit-batch-8-settings-design.md` (owner-approved 2026-12-08). Parent: `docs/superpowers/specs/2026-11-21-page-anatomy-design.md`.

## Global Constraints

- Every builder starts from a fresh worktree on `origin/main` (PR 1) or on `origin/main` after PR 1 merged (PRs 2-4), and checks `git branch --show-current` before committing.
- Do not change what any setting saves or who may save it. API routes, hooks and services are untouched.
- Do not edit `side-panel.tsx`, `kpi-card.tsx`, `page-header.tsx`, the shell (`components/layout/**`), `nav-config`.
- Nothing in `packages/ui` imports `@propertypro/shared` or `next`. New `packages/ui` parts are server-safe (no `'use client'`) except where they already are; import kit parts by file path, never through the `@propertypro/ui` barrel, in any file `/settings` loads.
- `/settings` stays under 1160 KiB (`pnpm perf:check`). Never raise a budget.
- Coral only for the primary action and links. Selected menu item, interval choice and filters are ink. Status = `StatusGlyph` + word. Fields `border-edge-control`. One filled primary per section, in its `SectionFooter` (form page: footer; header has Cancel only).
- A failed read is a `SectionError` with Try again, never a default value, zero, empty list or "off".
- Words: "Canceled" never "Cancelled"; "property manager" never `property_manager`.
- Tests: `pnpm test <path>` (never `pnpm test -- <path>`). packages/ui: `pnpm --filter @propertypro/ui exec vitest run <path>`.
- Each bug fix gets a revert-check recorded in its commit message (`.claude/rules/verification.md`).
- Each PR removes only its own lines from `scripts/page-template-baseline.json`, and greps `scripts/help-capture/manifests` for its routes, updating selectors it breaks (no recapture).
- Commit messages "Area: what changed". No attribution lines. Never stage `.superpowers/` or `docs/superpowers/`. Never bare `git stash`. Never read `.env.local`. No live Stripe.
- Builders on sonnet. Billing/payments task reviews (PR 4) on opus.

## Review Focus

1. A resident with the menu: no Community group items they cannot open (no Billing, Payments, Roles, Export, Transparency for a tenant). Pinned in Task 2's persona table test.
2. A board-designated resident: sees Data export, and `/settings/export` lets them in. Pinned in Task 2 and Task 8.
3. A failed read on the transparency switch: the switch is not drawn as "off". Pinned in Task 9.
4. A property manager (not root) on `/settings/billing`: sees plan and status, no action buttons, and the menu has Billing current but no Roles. Pinned in Task 2 and Task 11.
5. A manager on a plan without finance opening `/settings/payments`: plan-locked state, not "Failed to load". Pinned in Task 12.

---

## PR 1 — branch `page-kit/b8-1-settings-kit`

### Task 1: Settings frame and row parts in the kit

**Files:**
- Modify: `packages/ui/src/components/shared/page-layout.tsx`, `packages/ui/src/components/shared/section.tsx`
- Test: extend `packages/ui/src/components/shared/__tests__/page-layout.test.tsx`, `section.test.tsx`

**Interfaces:**
- Produces:
  - `PageLayoutProps.menu?: React.ReactNode`. For `template="settings"`: when `menu` is set, a grid `grid-cols-1` that becomes `[menu ~13rem | main]` at a `cq` step the builder picks (main ≥ ~40rem beside the menu); the menu cell `cq-*:sticky cq-*:top-6 cq-*:self-start`; the main cell `min-w-0 flex flex-col gap-5` with a max width of ~48rem. Without `menu`, one column with the same main cell. No panel is drawn for `settings`. For any other template `menu` is ignored and a dev-only `console.warn` fires (test it).
  - `SectionHeader` gains `id?: string` (placed on the `h2`, with `scroll-mt-6`) and keeps its current signature otherwise.
  - `SectionRow({ label, description?, control?, children?, inlineControl?, className? })` — same behaviour as `SettingsRow` in `apps/web/src/components/settings/settings-layout.tsx` (read it), padding `px-4 py-3`, `border-b border-edge last:border-b-0`.
  - `SectionGroup({ title, description?, titleId?, descriptionId?, children })` — an `h3` title strip then its rows; replaces `SettingsCardHeader` + its rows.
  - `SectionLinkRow({ href, title, description, linkComponent? })` — whole row is the link (`linkComponent ?? "a"`, as `kpi-card.tsx` does), chevron `aria-hidden`, focus ring inset.
  - `SectionFooter` keeps `{ note, children }`; children may be several buttons and wrap on phones (`flex-wrap`), note above them below `sm`.
- [ ] **Step 1: Write failing tests:** settings frame puts menu before main in DOM; with no menu there is one column; `menu` on `template="list"` renders no menu and warns; `SectionHeader id="x"` puts `id="x"` on the h2; `SectionRow` with `inlineControl` keeps control on the label line; `SectionLinkRow` renders an `a` by default and the given `linkComponent` when passed; a footer with two buttons has `flex-wrap`.
- [ ] **Step 2: Run** `pnpm --filter @propertypro/ui exec vitest run src/components/shared/__tests__/page-layout.test.tsx src/components/shared/__tests__/section.test.tsx` → FAIL.
- [ ] **Step 3: Implement.** Every class string is a complete literal (Tailwind scanner).
- [ ] **Step 4: Run** the same → PASS; `pnpm guard:class-resolution` and `pnpm guard:design-tokens` → clean.
- [ ] **Step 5: Commit** `Page kit: a settings frame and row parts for Settings`.

### Task 2: The Settings menu

**Files:**
- Create: `apps/web/src/lib/settings/settings-menu.ts`, `apps/web/src/components/settings/settings-menu.tsx`
- Delete: `apps/web/src/components/settings/settings-nav.tsx` (moved into `settings-menu.tsx`), its test `apps/web/__tests__/settings/settings-nav.test.tsx` (cases carried into the new test)
- Test: `apps/web/__tests__/settings/settings-menu-builder.test.ts`, `apps/web/__tests__/settings/settings-menu.test.tsx`

**Interfaces:**
- Produces:
  - `export type SettingsMenuId = 'account' | 'notifications' | 'sms-alerts' | 'display' | 'community-profile' | 'email-footer' | 'tenant-access' | 'support-access' | 'billing' | 'payments' | 'roles' | 'export' | 'transparency'`
  - `export interface SettingsMenuItem { id: SettingsMenuId; label: string; href: string; section: boolean }` — `section` true for items that are sections of `/settings`; `href` always carries `?communityId=`, and section items are `/settings?communityId=N#<id>`.
  - `export interface SettingsMenuGroup { label: 'Personal' | 'Community'; items: SettingsMenuItem[] }`
  - `export type SettingsMenuMembership = Pick<CommunityMembership, 'communityId' | 'role' | 'isAdmin' | 'isUnitOwner' | 'designation' | 'communityType' | 'smsDispatchEnabled'>`
  - `export function buildSettingsMenu(m: SettingsMenuMembership, env: { smsGloballyEnabled: boolean }): SettingsMenuGroup[]` — pure; items, labels, order and conditions exactly as spec 5.3. Predicates: `canViewBilling(m.role)`; `m.role === 'root_manager'`; `m.isAdmin || hasBoardDesignation(m.designation)`; `getFeaturesForCommunity(m.communityType).hasTransparencyPage && checkPermissionV2(m.role, m.communityType, 'settings', 'read', { isUnitOwner: m.isUnitOwner })`; tenant access `m.isAdmin && m.communityType !== 'apartment'`; text alerts `m.smsDispatchEnabled && env.smsGloballyEnabled`. An empty Community group is omitted.
  - `export function settingsMenuFor(m: SettingsMenuMembership): SettingsMenuGroup[]` — calls `buildSettingsMenu(m, { smsGloballyEnabled: isSmsDispatchGloballyEnabled() })`.
  - `'use client' export function SettingsMenu({ groups, current, inPage }: { groups: SettingsMenuGroup[]; current?: SettingsMenuId; inPage?: boolean })` — `nav aria-label="Settings"`. With `inPage`, section items are `#id` anchors with today's `SettingsNav` behaviour (scroll-follow highlight, smooth scroll honouring reduced motion, focus to the section h2, `replaceState` hash) and non-section items are `next/link`s. Without `inPage`, every item is a `next/link` and `current` is highlighted. Current item: `aria-current` (`location` in-page, `page` otherwise), ink place mark matching the sidebar's selected item, never coral. Below the frame's two-column step the groups render as one sideways row inside `ScrollRow` (`packages/ui/src/components/shared/scroll-row.tsx`, imported by file path); `ScrollRow` reveals `[aria-pressed|aria-checked]`, so also scroll the `aria-current` item into view on mount.
- [ ] **Step 1: Write failing builder test** with a persona table (use real `CommunityRole`/`BoardDesignation` values): root manager condo (all 13 minus sms when off; Roles present); property manager condo (no Roles; Billing, Payments, Export present); owner resident (Personal only, plus Transparency because owners have `settings:read` in condo); tenant resident (Personal only); resident with `board_member` designation (Data export present, no Billing); root manager apartment (no Tenant access, no Transparency); sms on both flags (Text alerts after Notifications). Assert ids in order, and every `href` contains `communityId=N`.
- [ ] **Step 2: Write a gate-agreement test:** for each persona, Billing present ⇔ `canViewBilling`, Roles ⇔ the roles page condition, Export ⇔ the export page's `canExport`, Transparency ⇔ the transparency page's two checks. (Import the same predicates; this is the test that stops drift.)
- [ ] **Step 3: Write failing component test** carrying every case from `settings-nav.test.tsx`, plus: without `inPage`, `current="billing"` sets `aria-current="page"` on Billing and items are links to their `href`; in-page, a non-section item (Account) is a plain link.
- [ ] **Step 4: Run** `pnpm test apps/web/__tests__/settings/settings-menu-builder.test.ts apps/web/__tests__/settings/settings-menu.test.tsx` → FAIL.
- [ ] **Step 5: Implement.**
- [ ] **Step 6: Run** → PASS.
- [ ] **Step 7: Commit** `Settings: one menu for every Settings page`.

### Task 3 (controller): Measure before moving

- [ ] **Step 1:** On the PR 1 branch, temporarily wrap today's `/settings` body in `PageLayout template="settings"` with `menu={<SettingsMenu inPage … />}` (no section changes). `pnpm build` then `pnpm perf:check`; record `/(authenticated)/settings/page` KiB and headroom in the progress notes.
- [ ] **Step 2:** If over 1160 KiB or under 10 KiB headroom, apply spec 7.1's fallbacks in order and re-measure before Task 4. Revert the temporary wrap (Task 4 does it properly).

### Task 4: `/settings` on the settings template

**Files:**
- Create: `apps/web/src/components/settings/settings-page.tsx` (owns the `PageLayout`)
- Modify: `apps/web/src/app/(authenticated)/settings/page.tsx` (auth, membership, flags; renders `SettingsPage`; leading `// page-template: delegated to apps/web/src/components/settings/settings-page.tsx`)
- Modify (onto `Section`/`SectionHeader`/`SectionGroup`/`SectionRow`/`SectionFooter`): `notification-preferences.tsx`, `snowbird-digest-card.tsx`, `notice-consent-card.tsx`, `sms-consent-card.tsx`, `sms-consent-form.tsx`, `accessibility-settings.tsx`, `community-profile-card.tsx`, `community-profile-card-skeleton.tsx`, `email-footer-card.tsx`, `access-settings-card.tsx`, `SupportAccessSettings.tsx` (all in `apps/web/src/components/settings/`)
- Delete: `apps/web/src/components/settings/settings-layout.tsx`
- Modify: `scripts/page-template-baseline.json` (drop `settings/page.tsx`)
- Test: rewrite `apps/web/__tests__/settings/settings-page-links.test.tsx`; update `notification-preferences.test.tsx`, `sms-consent-form.test.tsx`, `support-access-settings.test.tsx`, `large-text-default.test.tsx` where they query old structure

**Interfaces:**
- Consumes: Task 1 parts, Task 2 `settingsMenuFor`, `SettingsMenu`.
- `PageHeader title="Settings" description="Your preferences, and this community's settings if you manage it." icon={<Settings />}` (lucide `Settings`, `aria-hidden`).
- Sections in order, each `Section` with `SectionHeader id=<menu id> title description` (descriptions as today): Notifications, Text alerts (if available), Display, then for `isAdmin`: Community profile, Email footer, Tenant access (not apartment), Support access. The old "Account" and "Payments & billing" sections are removed.
- [ ] **Step 1: Write failing page test:** for an admin, every menu link carries `communityId`; Account in the menu links to `/settings/account?communityId=N`; no "Payments & billing" heading; each section h2 has the id the menu targets (`notifications`, `display`, `community-profile`, …); a tenant sees no Community group and no community sections.
- [ ] **Step 2: Write failing state tests** for each card whose query can fail (notification preferences, snowbird, notice consent, access settings, support access, email footer, community profile): on query error it renders `SectionError` with "Try again" that refetches, and draws no control in a saved-looking state. Where a card already does this, assert it unchanged.
- [ ] **Step 3: Run** `pnpm test apps/web/__tests__/settings` → FAIL.
- [ ] **Step 4: Implement.** Save buttons move to `SectionFooter`, filled `Button` default variant, one per section; switches that save instantly get no footer. Each card is its own `Section` (no card inside a card).
- [ ] **Step 5: Run** `pnpm test apps/web/__tests__/settings` → PASS; `pnpm guard:page-template`, `pnpm guard:page-padding`, `pnpm guard:page-header`, `pnpm guard:class-resolution`, `pnpm guard:design-tokens` → clean; `grep -rn "settings-layout" apps packages` → nothing.
- [ ] **Step 6: Commit** `Settings: the main page on the settings template; private kit deleted`.

### Task 5: Docs, e2e and capture manifests

**Files:**
- Modify: `DESIGN.md`, `.claude/rules/design.md` (settings template: menu column, `SectionRow`/`SectionGroup`/`SectionLinkRow`, primary in the section footer, one menu via `settingsMenuFor`; add the Settings page to the reference pages list)
- Modify: `apps/web/e2e/responsive-overflow.spec.ts` (assert the menu is beside the sections at 1440 and above them at 375 on `/settings`)
- Modify: `scripts/help-capture/manifests/resident/account/notifications.json` and any other manifest whose selectors target `/settings` structure (grep)
- [ ] **Step 1:** Update both docs in the same words; `pnpm guard:token-coverage` clean.
- [ ] **Step 2:** Extend the e2e case; run it against the sandbox (`pnpm agent:live:web`) for `settings`.
- [ ] **Step 3: Commit** `Settings: document the settings template; e2e and capture selectors`.

### Task 6 (controller): PR 1 gate

- [ ] `pnpm typecheck`, `pnpm lint`, full `pnpm test` (redirected to a file; read the summary), `pnpm build` + `pnpm perf:check`.
- [ ] Whole-branch review (opus).
- [ ] Screenshots, sandbox, real rows, 1440/1280/768/375: `root_sunset` (`/settings?communityId=<Sunset Condos>`, full menu), `owner` pinned to Sunset Condos, `root_sunsetridge`. Show the owner. Push only on "Push and open it"; merge only on "Merge when green" with `gh pr merge N --squash --match-head-commit <sha>` once every check on the head is green.

---

## PR 2 — branch `page-kit/b8-2-account-export-transparency` (after PR 1 merges)

Each page: `page.tsx` keeps its gates and renders one component that owns `PageLayout template="settings"` with `menu={<SettingsMenu groups={settingsMenuFor(membership)} current="…" />}` and a leading `// page-template: delegated to …` comment. The no-community fallback renders inside the same frame with no menu.

### Task 7: Account

**Files:** Modify `apps/web/src/app/(authenticated)/settings/account/page.tsx`; `apps/web/src/components/settings/account-settings-client.tsx`. Test: `apps/web/__tests__/settings/account-settings-client.test.tsx`.

- Page resolves the community with `resolvePageCommunityContext`; with one, loads membership and draws the menu (`current="account"`); without, no menu. Header: "Account", "Your name, phone number, password and account."
- Sections: Profile (fields + Save in footer), Password (fields + Save in footer), Delete account. Shared `Input`/`Label`/`Button`; no `text-[var(--…)]`; fields `border-edge-control`.
- [ ] **Step 1: Failing tests:** deletion-status query error renders `SectionError` with Try again, not the Delete button; profile save failure shows a danger `AlertBanner` in the section and keeps the typed name; each Save is in that section's footer.
- [ ] **Step 2: Run** `pnpm test apps/web/__tests__/settings/account-settings-client.test.tsx` → FAIL. **Step 3: Implement. Step 4: Run** → PASS (existing cases kept).
- [ ] **Step 5: Commit** `Account settings: on the settings template`.

### Task 8: Data export

**Files:** Modify `apps/web/src/app/(authenticated)/settings/export/page.tsx`, `apps/web/src/components/settings/export-button.tsx`, `export-job-card.tsx`; Create `apps/web/src/components/settings/export-page.tsx`. Test: `apps/web/__tests__/settings/export-button.test.tsx`, new `export-page.test.tsx`.

- Header "Data export", "Download your community's records at any time, including after a subscription ends." Sections "Quick CSV export" (button in footer) and "Full archive" (Request in footer; job list rows). Not-allowed viewers: the page frame with the menu and today's sentence. Raw `<button>`s become `Button`.
- [ ] **Step 1: Failing tests:** board-designated resident is allowed; tenant gets the sentence; job-list query error → `SectionError` with Try again; no job yet → Request is the section's filled primary.
- [ ] **Steps 2-4:** run FAIL, implement, run PASS. **Step 5: Commit** `Data export: on the settings template`.

### Task 9: Transparency

**Files:** Modify `apps/web/src/app/(authenticated)/settings/transparency/page.tsx`, `apps/web/src/components/transparency/transparency-toggle.tsx`. Test: new `apps/web/__tests__/settings/transparency-toggle.test.tsx`.

- Header "Transparency", "Choose whether the public transparency page is on." One section: switch row, two acknowledgement rows, Save in footer; success/failure as `AlertBanner` in the section.
- [ ] **Step 1: Failing tests:** load error → `SectionError` with Try again and no switch drawn; loading → switch disabled; save failure keeps the chosen values.
- [ ] **Steps 2-4:** FAIL, implement, PASS. **Step 5:** drop the three baseline lines; grep manifests (`profile-password`, `delete-account`, `export-data` ×2, `transparency-page`). **Step 6: Commit** `Transparency settings: on the settings template`.

### Task 10 (controller): PR 2 gate — as Task 6, personas `root_sunset`, `board_member` (export), `owner` pinned (account).

---

## PR 3 — branch `page-kit/b8-3-roles` (after PR 1 merges)

### Task 11: Roles & access

**Files:** Modify `apps/web/src/app/(authenticated)/settings/roles/page.tsx`, `apps/web/src/components/settings/RolesAccessClient.tsx`; baseline line. Test: new `apps/web/__tests__/settings/roles-access-client.test.tsx`.

- `menu current="roles"`. The private `SectionCard` becomes kit `Section`s: Root manager, Property managers, Members; each person a `SectionRow` with their actions as `control`. Empty lists: one line each, no `EmptyState` illustration. Transfer keeps its inline confirm; the warning reads "You will become a property manager."
- [ ] **Step 1: Failing tests:** loading draws three section skeletons; roster error → `SectionError` with Try again (refetch); empty managers → one line; the transfer warning text has no underscore.
- [ ] **Steps 2-4:** FAIL, implement, PASS. **Step 5:** grep `manager/pm/roles-access.json`. **Step 6: Commit** `Roles & access: on the settings template`.

### Task 12 (controller): PR 3 gate — as Task 6, persona `root_sunset`.

---

## PR 4 — branch `page-kit/b8-4-billing-payments` (after PR 1 merges; opus reviews; sandbox Stripe only)

### Task 13: Billing

**Files:** Modify `apps/web/src/app/(authenticated)/settings/billing/page.tsx`, `apps/web/src/components/settings/billing-page-client.tsx`. Test: new `apps/web/__tests__/settings/billing-page-client.test.tsx`.

- `menu current="billing"` (a viewer without `canViewBilling` gets the menu with no current item). Header "Billing", "Your community's plan and subscription." Payment-failed notice → `AlertBanner` danger in the `banner` slot, its action a `Button` (`destructive` stays only if it is the region's one action). Bounced-from-root → `AlertBanner` info in the `banner` slot. Plan section: plan name, `StatusGlyph` + word from `getStatusDisplay`, interval. Billing actions section (only `canManage` with Stripe): `SectionLinkRow`s via a web `Link` binding. No `rounded-[10px]`.
- [ ] **Step 1: Failing tests:** property manager sees plan and status, no actions; root manager sees actions; resident payload has no Stripe ids rendered; `forbidden=root` shows the explanation banner.
- [ ] **Steps 2-4:** FAIL, implement, PASS. **Step 5: Commit** `Billing: on the settings template`.

### Task 14: Change plan

**Files:** Modify `apps/web/src/app/(authenticated)/settings/billing/change-plan/page.tsx`, `apps/web/src/components/settings/change-plan-form.tsx`. Test: `apps/web/__tests__/settings/change-plan-form.test.tsx`.

- `PageLayout template="form"`, no menu. Header title/description as today; Cancel (`outline`, link to billing) in the header `actions`; Continue in the form footer. Interval choice: ink selected state (`aria-pressed`), never the default coral `Button`. Plan cards in a `bare` section. Submit failure → danger `AlertBanner` in the form, choice kept. Confirm dialog unchanged.
- [ ] **Step 1: Failing tests:** selected interval has `aria-pressed="true"` and no coral class; Cancel is in the header; a failed submit keeps the selected plan.
- [ ] **Steps 2-4:** FAIL, implement, PASS. **Step 5: Commit** `Change plan: on the form template`.

### Task 15: Payments

**Files:** Modify `apps/web/src/app/(authenticated)/settings/payments/page.tsx` (becomes a server page), `apps/web/src/components/finance/connect-status.tsx`, `apps/web/src/components/finance/fee-policy-settings.tsx`; Create `apps/web/src/components/settings/payments-page.tsx`. Test: new `apps/web/__tests__/settings/payments-page.test.tsx`, `connect-status.test.tsx`.

- Server gate per spec 6.2: not `isAdmin` → frame with menu and "Payment settings are for this community's managers."; `getEffectiveFeatures(communityType, resolvePlanId(subscriptionPlan)).hasFinance` false → plan-locked state ("Upgrade now" link to change-plan when `canManageBilling`, a sentence otherwise); else the page. Header "Payments", "How residents pay this community, and who pays the fees." Sections: Stripe connection (one local `CONNECT_STATUS` map → `StatusGlyph` + word; the state's one action in the footer), Fee policy. Trust-fund note as `text-sm text-content-secondary`, no coral box. Errors → `SectionError` with Try again (refetch) replacing the danger banners.
- [ ] **Step 1: Failing tests:** tenant → managers-only sentence; manager on a finance-less plan → "Upgrade now" for root, sentence for PM; connect status error → `SectionError`, refetch on Try again; each of the four connect states shows its glyph word.
- [ ] **Steps 2-4:** FAIL, implement, PASS. **Step 5: Commit** `Payments settings: on the settings template with a page gate`.

### Task 16: Stripe return page

**Files:** Modify `apps/web/src/app/(authenticated)/settings/payments/connected/page.tsx`. Test: `apps/web/__tests__/settings/connected-page.test.tsx`.

- `PageLayout template="focus"`; a `PageHeader` per outcome; checking state `aria-busy`; failure says what happened with a "Back to payments" link (not `router.back()`); outcomes and the 2 s redirect unchanged. Raw `<svg>`s become lucide icons `aria-hidden`.
- [ ] **Step 1: Failing tests:** failure renders a link to `/settings/payments?communityId=N`; checking has `aria-busy="true"`; existing cases kept.
- [ ] **Steps 2-4:** FAIL, implement, PASS. **Step 5:** drop the four baseline lines; grep `online-payments.json`. **Step 6: Commit** `Stripe return page: on the focus template`.

### Task 17 (controller): PR 4 gate — as Task 6; personas `root_sunset` (billing, change-plan, payments), a property manager on Sunset Condos (billing without actions), Palm Shores (Essentials) for plan-locked payments. Sandbox Stripe only.

## After all four

- `scripts/page-template-baseline.json` has no `settings/` line; `grep -rn "settings-layout\|settings-nav" apps` empty.
- Close-out note in the shared notes folder listing decisions made without the owner.
