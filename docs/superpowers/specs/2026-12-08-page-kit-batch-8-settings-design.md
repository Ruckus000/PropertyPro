# Page kit batch 8: Settings

Date: 2026-12-08. Status: draft for owner approval.
Parent spec: `2026-11-21-page-anatomy-design.md` (sections 5.6, 5.7, 15, 17 row 5).
Rules: `.claude/rules/design.md`, `DESIGN.md`. Where those differ from the parent spec on
something already built, they win.

## 1. Intent

The owner said Settings "feels dull" and wants maximum consistency. Batches 1-7 moved
every other signed-in area onto `PageLayout`. This batch moves the last nine pages under
`apps/web/src/app/(authenticated)/settings/` off `scripts/page-template-baseline.json`,
gives the `settings` template the shape the parent spec describes (a left menu and
grouped sections of rows, the save button in each section's footer), and retires the
private Settings kit (parent spec section 17, row 5: "Settings' private kit deleted").

Success: all nine pages are off the baseline and merged; one Settings menu reaches every
Settings page; `components/settings/settings-layout.tsx` is deleted; `/settings` stays
under its hard size budget; `DESIGN.md` and `.claude/rules/design.md` describe the
settings template as built.

## 2. Goals, non-goals, anti-goals

Goals

1. One Settings menu on every Settings page (owner decision, 2026-12-08), listing only
   what the viewer can open.
2. The private Settings parts move into the shared kit in `packages/ui`, and every
   settings component uses them.
3. Every page handles loading, error (with Try again), empty and success, and never draws
   a failed load as a zero, an empty list or "all clear".
4. Roles, Data export and Transparency become reachable from Settings (today they open only
   from the command palette, the profile menu or the site editor).

Non-goals

- No change to what any setting does, saves, or who may save it. API routes, hooks and
  services are untouched except where a page needs a value it already reads.
- No admin change. Admin imports neither `page-layout.tsx` nor `section.tsx` (checked
  2026-12-08), and the new parts are additive.
- No change to Stripe flows, reauth, the billing portal route or the subscribe routes.
- No new statutory claims or copy that states a legal conclusion.

Anti-goals (a failure even if it works)

- `/settings` over its hard route budget (1160 KiB, `scripts/perf-check.ts`). It is the
  largest route in the app with about 30 KiB of headroom. The budget is never raised to
  pass.
- A menu that offers a page the viewer then bounces off.
- Coral on anything that is not the primary action, a link, or a focus ring.
- Live Stripe called from a screenshot or test run.

## 3. Constraints

- Builders run on sonnet; every task is reviewed; each PR gets a whole-branch review before
  screenshots and a review gate before push.
- `pnpm test <path>`, never `pnpm test -- <path>`. Integration tests only through
  `pnpm test:integration:local`. Never read `.env.local`. No bare `git stash`. No
  attribution lines.
- Billing, change-plan and payments screenshots come from the local sandbox only.
- `docs/superpowers/**` is never staged or committed.
- PRs have disjoint files, merge one at a time, and each removes only its own baseline lines.

## 4. Approaches considered

1. **Move the Settings parts into the shared kit (chosen by the owner).** Give
   `PageLayout`'s `settings` template a menu column, add the row parts to `section.tsx`,
   move the ten settings components onto them, delete `settings-layout.tsx`. Matches the
   parent spec; reusable; one extra kit step.
2. Keep the private kit in `apps/web` and restyle it to match. Quicker, but leaves two
   section vocabularies that drift, which is the inconsistency the owner named.
3. A second sidebar in the app shell for `settings/**`. Rejected: touches the shell, which
   every route carries and which is already the size budget's bottleneck.

## 5. The settings template

### 5.1 Frame

`PageLayout` gains an optional `menu?: React.ReactNode` prop, drawn only for
`template="settings"` (any other template given a menu is a type error or ignored; builder's
call, with a test). Layout:

```
header (PageHeader: title + description, painted)
banner slot (above header, as today)
┌──────────┬───────────────────────────────────────┐
│ menu     │ main column, max width ~48rem          │
│ (sticky) │ Section                                │
│          │   SectionHeader                        │
│          │   SectionRow / SectionLinkRow …        │
│          │   SectionFooter  [Save]                │
│          │ Section …                              │
└──────────┴───────────────────────────────────────┘
```

- The two columns switch on by the page's own box width (`cq-*`), not the viewport, as
  the rest of `PageLayout` does. The current switch is `xl` (1280px viewport); the builder
  picks the `cq` step that keeps the main column at least ~40rem beside a ~13rem menu.
- Below that the menu is one row above the sections that scrolls sideways
  (`ScrollRow`), with the current item scrolled into view.
- No side panel on settings pages.
- Sections are spaced by the layout (`gap-5`); no `PageBody` inside.

### 5.2 New kit parts (`packages/ui/src/components/shared/section.tsx`)

From the private kit, restyled onto the Section look already shipped:

| Part | Replaces | Notes |
|---|---|---|
| `SectionRow` | `SettingsRow` | label, description, control, children, `inlineControl` |
| `SectionLinkRow` | `SettingsLinkRow` | whole row is the link; needs `next/link`, so a thin web wrapper binds it (as `KpiCard` does) or it takes an `as`/render prop; builder's call |
| `SectionGroup` | `SettingsCardHeader` inside a card | a titled group of rows inside one Section |
| `SectionFooter` | `SettingsCardFooter` | existing part; gains whatever it lacks (wrap on phones, several buttons) |
| `SectionHeader` | `SettingsSection` heading | existing; needs an `id` for the anchor and `scroll-mt` |

Each part is server-safe (no `'use client'`), imported by file path, never through the
barrel (the size rule in `.claude/rules/design.md`). Unit and axe tests per part.

### 5.3 The Settings menu

One builder, `apps/web/src/lib/settings/settings-menu.ts`, pure, takes the membership and
features and returns groups of items. Every settings page calls it on the server and passes
the result to one client component (today's `settings-nav.tsx`, moved onto the new look).

Items, in order, each shown only under the condition named (the same predicate the target
page already uses, so nobody is offered a page that bounces them):

| Group | Item | Target | Shown when |
|---|---|---|---|
| Personal | Account | `/settings/account` | always |
| Personal | Notifications | `/settings#notifications` | always |
| Personal | Text alerts | `/settings#sms-alerts` | `smsAvailable` |
| Personal | Display | `/settings#display` | always |
| Community | Community profile | `/settings#community-profile` | `isAdmin` |
| Community | Email footer | `/settings#email-footer` | `isAdmin` |
| Community | Tenant access | `/settings#tenant-access` | `isAdmin` and not apartment |
| Community | Support access | `/settings#support-access` | `isAdmin` |
| Community | Billing | `/settings/billing` | `canViewBilling(role)` |
| Community | Payments | `/settings/payments` | `isAdmin` |
| Community | Roles & access | `/settings/roles` | `role === 'root_manager'` |
| Community | Data export | `/settings/export` | `isAdmin` or a board designation |
| Community | Transparency | `/settings/transparency` | `hasTransparencyPage` and `settings:read` |

- Every target carries `?communityId=`.
- On `/settings` the `#` items jump within the page (today's behaviour: smooth scroll,
  focus moves to the heading, highlight follows the scroll). On a sub-page they are plain
  links to `/settings#…`.
- The current item carries the ink place mark, as the sidebar does. Never coral.
- The `/settings` sections "Account" (one link row) and "Payments & billing" (two link
  rows) are removed: the menu now carries those links.
- `/settings/account` without a community (it is user-level) draws no menu. With a
  `?communityId=` (every in-app link carries one) it draws the menu for that community.
- **Same predicates, not equivalent ones (my call).** The builder calls the very
  functions the target pages call (`canViewBilling`, `hasBoardDesignation`,
  `checkPermissionV2`, `getFeaturesForCommunity`, `isSmsDispatchGloballyEnabled`), and a
  unit test walks every persona through both the menu and each page's gate.
- **No extra queries (my call).** Every input the menu needs is already on the
  membership that `requirePageCommunityMembership` returns (role, `isAdmin`,
  `isUnitOwner`, `designation`, `communityType`, `subscriptionPlan`,
  `smsDispatchEnabled`) plus an env read, so each page builds it from the membership it
  already loads. No shared cache.
- A member who reaches a page the menu does not list (a resident following a billing
  banner to `/settings/billing`) sees the menu with no current item.
- With no `menu`, the settings frame is one column (the main column alone).

## 6. Per page

All pages render `PageHeader` with a painted title and a one-line description
(descriptions below are drafts for the owner's review). Every page's `page.tsx` keeps its
auth and permission checks and renders one component that owns the `PageLayout`, named in
a `// page-template: delegated to <path>` comment.

| Page | Template | Header description (draft) | Body |
|---|---|---|---|
| `/settings` | settings | "Your preferences, and this community's settings if you manage it." | Notifications, Text alerts, Display, Community profile, Email footer, Tenant access, Support access, each a Section with rows |
| `/settings/account` | settings | "Your name, phone number, password and account." | Profile (save in footer), Password (save in footer), Delete account |
| `/settings/billing` | settings | "Your community's plan and subscription." | Payment-failed banner in the `banner` slot; Plan section (plan, status glyph and word, interval); Billing actions section (root manager only) |
| `/settings/billing/change-plan` | form | "Change the plan or billing interval for <community>." / "Pick a plan to activate <community>." | Interval choice and plan cards; Cancel in the header, Continue in the footer; confirm dialog unchanged |
| `/settings/payments` | settings | "How residents pay this community, and who pays the fees." | Stripe connection section (status glyph and word, one action); Fee policy section; trust-fund note as plain secondary text, not a coral box |
| `/settings/payments/connected` | focus | none (title per outcome) | Checking, connected, reviewing, unfinished, failed; then returns to payments as today |
| `/settings/roles` | settings | as today | Root manager, Property managers, Members, each a Section with rows; transfer stays an inline confirm |
| `/settings/export` | settings | "Download your community's records at any time, including after a subscription ends." | Quick CSV section, Full archive section |
| `/settings/transparency` | settings | "Choose whether the public transparency page is on." | One section with the switch and two acknowledgements; Save in the footer |

### 6.1 States per page

| Page | Loading | Error | Empty / other |
|---|---|---|---|
| `/settings` | each card's own skeleton (community profile is already lazy) | each section's `SectionError` with Try again where a query fails; never a default value shown as saved | — |
| account | server-rendered; deletion status skeleton row | deletion status failure: `SectionError` with retry, not "no deletion pending" | pending deletion: the row says when and offers Cancel |
| billing | server-rendered | Stripe interval read failing stays silent (as today: interval omitted) | no community: plain sentence in the page; bounced from root gate: banner saying why; plan without Stripe: as today |
| change-plan | server-rendered | submit failure: `AlertBanner` in the form, keep the choice | — |
| payments | skeleton rows | connection and fee policy each `SectionError` with Try again (today: danger banner, no retry) | not connected: the connect action is the section's primary button |
| connected | "Checking your Stripe account…" with `aria-busy` | failed: says what happened, "Back to payments" link | — |
| roles | skeletons that mirror three sections | `SectionError` with Try again (today: banner) | no property managers / no members: one line each, no illustration |
| export | job list skeleton | job list failure: `SectionError` with retry (today: check) | no archive yet: the Request button is the section's primary |
| transparency | skeleton rows; switch disabled | load failure: `SectionError` with retry; the switch never shows "off" for a failed read | — |

### 6.2 Gates (unchanged, recorded so builders preserve them)

- `/settings`: authenticated member; community sections only for `isAdmin`.
- account: authenticated; no community needed.
- billing: any member may open; Stripe ids reach the client only for `canViewBilling`;
  every action only for `canManageBilling` (root manager).
- change-plan: `canManageBilling`, else redirect to billing with `forbidden=root`.
- roles: `role === 'root_manager'`, else redirect to the dashboard.
- export: `isAdmin` or a board designation, else the page explains who can export.
- transparency: `hasTransparencyPage` (else 404) and `settings:read`.
- **payments: new server gate, matching the routes.** Today `settings/payments/page.tsx`
  is a client page with no check; a non-manager gets "Failed to load" from the 403ing
  routes. It becomes a server page (it must, to build the menu). Checked 2026-12-08: the
  fee-policy and Connect routes require `requireFinanceEnabled` (finance on the community
  type and the plan) and, for every write, `requireFinanceAdminWrite` (`isAdmin`). So the
  page: not `isAdmin` → says the page is for managers; finance not on the plan
  (`getEffectiveFeatures(...).hasFinance` false) → the plan-locked state (parent spec 5.7)
  with "Upgrade now" to change-plan for the root manager and a plain sentence for other
  managers; otherwise the page. The routes remain the enforcement point.

### 6.3 Look fixes that come with the move

- Selected interval on change-plan is ink, not the coral default button.
- The payments trust-fund note loses its coral (`bg-interactive-subtle`) box.
- Status on billing and payments uses `StatusGlyph` with its word, from the feature's
  existing status map (no second map).
- `account-settings-client.tsx` drops its `text-[var(--…)]` and hand-built field classes
  for the shared `Input`/`Label`/`Button` and semantic classes; fields use
  `border-edge-control`.
- Raw `<button>`s in these files become `Button`.
- The roles transfer warning reads "property manager", never the code name
  `property_manager`.
- Every section icon comes from the existing lucide imports with `aria-hidden`; no icon
  sizes by prop beyond what the kit already allows.

## 7. Pull requests

Disjoint files; merged one at a time; each merges `origin/main` before the next.

| PR | Contents | Baseline lines removed |
|---|---|---|
| 1. Kit and `/settings` | `PageLayout` `menu` + settings frame; `SectionRow`, `SectionLinkRow`, `SectionGroup`, `SectionFooter`/`SectionHeader` additions; tests; `settings-menu.ts`; menu component; `/settings` and its ten section components moved; `settings-layout.tsx` deleted; `DESIGN.md` and `.claude/rules/design.md` updated for the settings template | `settings/page.tsx` |
| 2. Account, Export, Transparency | the three pages and their components | 3 lines |
| 3. Roles | page and `RolesAccessClient` | 1 line |
| 4. Billing, Change plan, Payments, Connected | the four pages and their components (`billing-page-client`, `change-plan-form`, `connect-status`, `fee-policy-settings`) | 4 lines |

Each PR: unit tests for changed states, the page in `e2e/responsive-overflow.spec.ts`, the
size check, the full `pnpm test`, and screenshots with real rows at 1440, 1280, 768 and
375 from the sandbox with a pinned community, shown to the owner before push.

Personas for screenshots: `root_sunset` (Sunset Condos, Professional) for the full menu,
billing, roles and payments; `owner` pinned to Sunset Condos for the resident menu;
`board_member` for export as a board member; `root_sunsetridge` for apartment (no tenant
access, no transparency).

### 7.1 Size budget (my call)

`PageLayout` is already a `'use client'` file that every moved page carries, so on
`/settings` it adds only its own small module and `side-panel.tsx`; the new row parts stay
server-safe, and nothing imports the `@propertypro/ui` barrel. PR 1's **first task is a
measurement**: a production build with `PageLayout` and the menu wrapped around today's
`/settings` body, read by `pnpm perf:check`, before any section is moved. If it is over
1160 KiB or leaves under 10 KiB of headroom, the fallbacks in order are: (1) the settings
frame becomes its own server-safe file that `PageLayout` delegates to; (2) the
community-manager sections load on first view, as `community-profile-card-lazy` already
does. Raising the budget is not a fallback.

### 7.2 Between PRs (my call)

After PR 1 the menu links to Roles, Export, Transparency, Billing and Payments in their
old look, without the menu, until PRs 2-4 land. That is acceptable: every link works and
nothing is lost, and putting the menu on the old pages would break disjoint files. Roles,
Export and Transparency become reachable from Settings in PR 1.

### 7.3 Status words (my call)

Billing reuses its existing `getStatusDisplay` map in `billing-page-client.tsx`.
Stripe connection has no map today (its four states are hand-written cards), so PR 4
gives `connect-status.tsx` one local map of state → glyph and word. That is its first
map, not a second one.

### 7.4 States the sandbox cannot produce (my call)

A state the sandbox cannot produce (a failed job list, a failed Connect read, a pending
deletion on a seeded user) is covered by a unit test of that state, and the PR's
screenshot set says which states it shows and which are test-only.

## 8. Left to the builder

- The exact `cq` step for the two-column switch and the menu width.
- How `SectionLinkRow` binds `next/link` (web wrapper or render prop).
- Skeleton shapes, as long as they mirror the final layout.
- Whether `menu` on a non-settings template is a type error or ignored, with a test.
- Splitting a PR further if a review asks for it, keeping files disjoint.
