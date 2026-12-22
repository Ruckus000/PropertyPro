# Page kit batch 6: sidebar and top bar — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One calm navigation frame at every width, and a truthful "Next deadline" for managers and the board.

**Architecture:** Web gets its own sidebar (a pure model, a presentational list, a container), server-rendered in the right form from a cookie. "Next deadline" is a pure function behind its own read-only route. Four sequential pull requests, each deployable alone.

**Tech stack:** Next.js 15 App Router, React 19, Tailwind, TanStack Query, `@propertypro/api-contract`, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-30-shell-design.md` (approved by the owner 2026-12-01), mockup beside it. Read the section a task names before starting it. Where this plan and the spec disagree, stop and ask.

**Measured at `59c7737e0` (2026-12-01):** `NEXT_PUBLIC_TOP_NAV_ENABLED` is not set in Vercel production (names listed, no values read), so production renders the rail and PR 1 may start.

## Global constraints

- `apps/admin` and `packages/ui`'s `NavRail` do not change. Web stops importing `NavRail` in PR 2.
- Page and API access gates do not change. Navigation is display only.
- JS budgets: no increase on `/communities/[id]/compliance` (aim; hard 1160 KiB) and aggregate hard 1435 KiB. CI's `perf-check` is the authority; a local build reads 3–4 KiB lower. Over a hard budget: stop and tell the owner. Never raise it.
- No new library in the shell chunk (`components/ui/tooltip.tsx` / Radix tooltip stays out of it).
- Sizes in rem or the Tailwind scale. Breakpoints are viewport px: `md` 768, `lg` 1024, `xl` 1280. 44px touch height below `md`, 32px above; 44px in the drawer at every width.
- Exact values: full sidebar 14.25rem; rail 3.5rem; drawer 18rem; header and top bar 3.75rem; rows 2rem (2.75rem in the drawer), icon 1.125rem in a 1.625rem box; search 24rem shrinking to 12rem; cookie `pp_nav`.
- Semantic tokens only; `guard:design-tokens` and `guard:class-resolution` clean; no slash-opacity on semantic tokens; no dark variants.
- Never read `.env.local`. Integration tests only through `pnpm test:integration:local`. Sandbox: `pnpm agent:live:web` (http://localhost:31002). Tests: `pnpm test <path>` from the repo root, never `-- <path>`.
- Commits and PR bodies carry no attribution lines. Push, open and merge only on the owner's word, per PR, after screenshots.
- Each behaviour gets a revert-check: delete the one production line, see the named test go red, restore. Record line and count in the commit message.
- Editing an `AppShell`/`AppSidebar` prop: update every test that mocks it in the same commit. Do not run `agent:live:*` while `localci` or the full suite runs in this worktree.

## Review focus

Inputs the spec implies but does not list. Each is pinned in the task named.

1. A malformed, oversized or hostile `pp_nav` value (`closed` not an array, wrong types, 10 KB, `%E0%A4%A`): the layout renders expanded with nothing folded and never throws. (Task 4)
2. The drawer is open and the window becomes 1280 or wider (tablet rotation): it closes and `main` is not left `inert`. (Task 8)
3. A 40-character community name with no spaces: header clips inside 14.25rem, the switcher icon stays visible, no horizontal scroll. (Tasks 6, 11)
4. Page A sets a stamp, the user moves to page B, and A unmounts after B mounts: B never shows A's time, and A's cleanup never clears B's. (Task 16)
5. A deadline passes, or the community changes, while the answer is cached: the bar never shows a negative count, "overdue" for an item the server called due, or another community's item. (Task 15)

---

# PR 1 — Delete the second shell (branch `page-kit/b6-1-delete-top-nav`)

No visible change. Phones keep their tab row until PR 2.

### Task 1: Remove the flag and the desktop tabs

**Files:**
- Delete: `apps/web/src/components/layout/top-nav-flag.ts`, `apps/web/__tests__/directory/directory-split-top-nav-offset.test.tsx`
- Modify: `apps/web/src/components/layout/{app-shell,app-top-bar,top-nav-slots,top-nav-shell,nav-config}.tsx|ts`, `apps/web/src/components/directory/directory-page-client.tsx:83,724-730,985`, `apps/web/next.config.ts:88-95`, `.env.example:370-372`, `DESIGN.md:198`
- Rename and edit: `apps/web/__tests__/layout/app-shell-top-nav-flag.test.tsx` → `app-shell.test.tsx`; edit `top-nav-shell.test.tsx`, `directory-page-client.test.tsx`
- Add to the commit: the spec and the mockup (the parent design will point at them). This plan and the batch 3 to 5 plans stay uncommitted unless the owner asks.

**Interfaces — produces:** `AppShell` without `topNav`; `ShellTopNav` without `atDesktop` (always `lg:hidden`); `AppTopBar`'s `brandAtDesktop` = `portfolioPage` only; `DesktopNavSlot` and `TOP_NAV_ENABLED` gone.

- [ ] **Step 1:** In the renamed shell test keep every flag-off case with a plain import (no `stubEnv`/`resetModules`), delete the flag-on cases, and add:

```tsx
it('renders the desktop rail with no build variable read', () => {
  vi.stubEnv('NEXT_PUBLIC_TOP_NAV_ENABLED', 'true');
  renderShell();
  expect(screen.getByTestId('desktop-sidebar').parentElement).toHaveClass('hidden', 'lg:block');
});
```

- [ ] **Step 2:** In `directory-page-client.test.tsx` carry over the flag-off assertions from the deleted test: the split pane has `lg:h-[calc(100dvh-22.5rem)]` with tabs and `lg:h-[calc(100dvh-18.65rem)]` without.
- [ ] **Step 3:** Run both files; the new shell case fails today because the module reads the variable. `pnpm test apps/web/__tests__/layout/app-shell.test.tsx`
- [ ] **Step 4:** Make the deletions listed under Files. Keep the flag-off branch everywhere. Remove the top-nav sentence from `DESIGN.md:198`.
- [ ] **Step 5:** `git grep -nE "TOP_NAV_ENABLED|DesktopNavSlot|atDesktop|topNav\b" -- apps packages .env.example DESIGN.md` prints nothing (a match inside `docs/` is history and stays).
- [ ] **Step 6:** Gate (below), then before/after pixels from the sandbox at 375, 1024, 1440 on the dashboard, the Directory split view and `/pm/dashboard/communities`: identical.
- [ ] **Step 7:** Commit `Shell: delete the unused desktop tab navigation`.

**Gate, every PR:** `pnpm install --frozen-lockfile`; `pnpm build --filter=@propertypro/web^...`; `pnpm typecheck`; `pnpm lint` (all guards); `pnpm test` to a file, then read the file's totals; a code review and a security review; screenshots to the owner; the owner's yes; push, PR, CI green on the head; the owner's yes to merge; next PR branches from the new `origin/main`.

---

# PR 2 — Sidebar, rail, drawer, portfolio, top bar (branch `page-kit/b6-2-sidebar`)

### Task 2: Freeze today's list

**Files:** Create `apps/web/__tests__/layout/fixtures/sidebar-matrix.ts`, `fixtures/sidebar-before.json`, `apps/web/__tests__/layout/sidebar-list-parity.test.tsx`

**Interfaces — produces:** `SIDEBAR_CASES: SidebarCase[]` (`{ key, communityId, communityType, role, isUnitOwner, designation, plan, isLapsed }`) and the JSON `Record<key, { label: string | null; rows: { id; label; href: string | null; locked: boolean; count: number; childOf: string | null }[] }[]>`.

- [ ] **Step 1:** Cases: every combination of 8 viewers (root manager, property manager, property manager with `board_member`, owner, owner + `board_member`, owner + `board_president`, tenant, tenant + `board_member`) × 3 community types × plans `essentials | professional | operations_plus | null` × lapsed/not, plus one with no community. Features come from `getEffectiveFeatures`, as in `page-shell-context.ts`.
- [ ] **Step 2:** Render today's `AppSidebar` with `NavRail` mocked to capture `sections` and `useNavBadges` mocked to `{ pendingJoinRequests: 2, missingRecords: 3 }`; write the JSON once; commit it with the test comparing against it. Assert `SIDEBAR_CASES.length` is 193 and no case's groups are all empty.
- [ ] **Step 3:** Run green, change one label in `nav-config`, see it red, restore. Commit `Shell: pin today's navigation list before changing it`.

### Task 3: Navigation data: icons, visibility, portfolio, order

**Files:** Modify `nav-config.ts`, `lib/navigation/role-visibility.ts`, `lib/constants/feature-registry.ts`, `lib/help/center.ts`, `lib/help/center-page.ts`, `components/command-palette/CommandPalette.tsx`, `components/mobile/MobileSearchContent.tsx` and its page, `app-shell.tsx` (palette props), plus header icons: Leases `LeaseRosterPage.tsx` and other lease pages with `FileText`; Visitors `visitors-staff-page.tsx` and any other visitor header with `Users`; Contracts `contract-{form,detail}-page.tsx`, `contracts-list-page.tsx`; Operations `operations-hub.tsx`; ARC `ArcSubmissionsTab.tsx`, `ArcNewRequestPage.tsx`, `ResidentArcRequests.tsx`. Tests: `nav-config.test.ts`, `nav-config-slim.test.ts`, `role-visibility.test.ts`, `feature-registry.test.tsx`, help center tests.

**Interfaces — produces:**
```ts
type RoleVisibility = 'all' | 'admin' | 'owner_or_admin' | 'admin_or_board';
function matchesRoleVisibility(gate: RoleVisibility, role: CommunityRole | null, isUnitOwner?: boolean, designation?: string | null): boolean;
function getVisibleItems(items, role, features, isUnitOwner?, designation?: string | null): NavItemConfig[];
function getVisibleItemsWithPlanGate(items, role, features, communityType, planId, isUnitOwner?, lapsedAdmin?, designation?: string | null): NavItemWithGateStatus[];
function roleMatchesRegistryItem(role, gate, isUnitOwner?, designation?: string | null): boolean;
function useFilteredRegistry(role, features, communityId, resourceAccess?, isUnitOwner?, designation?: string | null);
const PORTFOLIO_NAV_ITEMS: readonly NavItemConfig[]; // PM_NAV_ITEMS without 'branding'; order Communities, Templates, Reports
```
`PM_NAV_ITEMS` stays whole: `segment-labels.ts` reads it. `NavItemConfig.children` is removed.

- [ ] **Step 1: failing tests**

```ts
it.each([
  ['root_manager', false, null, true], ['property_manager', false, null, true],
  ['resident', true, 'board_member', true], ['resident', true, 'board_president', true],
  ['resident', true, null, false], ['resident', true, undefined, false],
  ['resident', false, 'board_member', false], ['resident', undefined, 'board_member', false],
  [null, true, 'board_member', false],
] as const)('admin_or_board: %s owner=%s seat=%s -> %s', (role, owner, seat, want) => {
  expect(matchesRoleVisibility('admin_or_board', role, owner, seat)).toBe(want);
});
it('no two items in one role list share an icon', () => {
  for (const list of listsPerRole()) expect(new Set(list.map((i) => i.icon)).size).toBe(list.length);
});
it('Move In/Out follows Leases in Management', () => {
  const ids = NAV_SECTIONS.find((s) => s.label === 'Management')!.items.map((i) => i.id);
  expect(ids.slice(0, 2)).toEqual(['leases', 'move-in-out']);
});
it('finance path selects payments', () =>
  expect(getActiveItemId(NAV_ITEMS, '/communities/1/finance', '')).toBe('payments'));
it('the sidebar, search and help agree about Compliance for a board owner', () => {
  // ids from getVisibleItems, useFilteredRegistry ('page-compliance') and portalHref, for each of the 9 viewers above
});
```
`listsPerRole()` is `getVisibleItemsWithPlanGate` per viewer and type, plus `PORTFOLIO_NAV_ITEMS`.

- [ ] **Step 2:** Run: red. **Step 3:** Implement. Icons exactly: Leases `KeyRound`, Visitors `UserCheck`, Contracts `Briefcase`, Operations `Wrench`, ARC `Paintbrush`, Website `Globe`, Compliance `ShieldCheck`. Registry entries to match: `page-contracts` `Briefcase`, `page-leases` `KeyRound`, `page-arc` and `action-submit-arc` `Paintbrush`. Move In/Out keeps `ClipboardCheck`. Rewrite the `designation` comment in `nav-config.ts` to name the one item that reads it. `page-compliance` becomes `'admin_or_board'`.
- [ ] **Step 4:** Parity test: allow exactly two differences, written as data in the test, and fail on any other. (a) Compliance is added for owner + board seat where the type has compliance. (b) Move In/Out leaves Admin or its parent and is a row directly after Leases, locked whenever Leases is.
- [ ] **Step 5:** `git grep -nE "<(FileText|Users|BriefcaseBusiness|ClipboardCheck) ?/>" apps/web/src` and confirm none is the header mark of Leases, Contracts, Visitors, Operations or ARC. Run the tests, revert-check the designation line, commit `Navigation: one icon each, and board owners can find Compliance`.

### Task 4: The saved choice in a cookie

**Files:** Create `apps/web/src/components/layout/nav-cookie.ts`; modify `sidebar-context.tsx`, `app/(authenticated)/layout.tsx`, `app-shell.tsx`. Tests: `__tests__/layout/nav-cookie.test.ts`, `sidebar-context.test.tsx`.

**Interfaces — produces:**
```ts
export const NAV_COOKIE = 'pp_nav';
export interface NavState { expanded: boolean; closed: string[] }
export function parseNavCookie(raw: string | undefined): NavState | null; // null = absent or unreadable
export function serializeNavCookie(state: NavState, secure: boolean): string; // full document.cookie string
// SidebarProvider gains initialNav?: NavState | null. useSidebar(): expanded, toggleExpanded, mobileOpen,
// setMobileOpen, isGroupClosed(label), toggleGroup(label)
```
`AppShell` gains `initialNav: NavState | null`. `EditorFrame`'s provider passes none.

- [ ] **Step 1: failing tests**

```ts
it.each([undefined, '', 'x', '%E0%A4%A', '[]', 'null', '{"expanded":"no"}', '{"expanded":true,"closed":{}}',
  '{"expanded":true,"closed":[1]}', 'a'.repeat(10_000)])('unreadable %#: null', (raw) =>
  expect(parseNavCookie(raw)).toBeNull());
it('round-trips', () => {
  const s = { expanded: false, closed: ['Community', 'Admin'] };
  const c = serializeNavCookie(s, true);
  expect(c).toMatch(/; Path=\/; Max-Age=31536000; SameSite=Lax; Secure$/);
  expect(c).not.toContain('Domain');
  expect(parseNavCookie(c.split(';')[0]!.slice('pp_nav='.length))).toEqual(s);
});
it('rewrites the cookie on every hard load', …);          // document.cookie contains pp_nav after mount
it('migrates the two old localStorage keys once and removes them', …); // only when initialNav is null
it('ignores the old keys when the cookie exists', …);
it('first client render equals the server render', …);     // renderToString output, expanded and collapsed
```

- [ ] **Step 2:** Red, implement, green. `parseNavCookie` accepts at most 1024 characters and 12 labels. The layout reads `(await cookies()).get(NAV_COOKIE)?.value`.
- [ ] **Step 3:** Revert-check the hard-load rewrite. Commit `Navigation: remember the sidebar in a cookie so it does not flicker`.

### Task 5: The sidebar model

**Files:** Create `apps/web/src/components/layout/sidebar-model.ts`; test `__tests__/layout/sidebar-model.test.ts`; point the parity test at it.

**Interfaces — produces:**
```ts
export interface SidebarRow {
  id: string; label: string; icon: LucideIcon; href: string | null;
  action: 'link' | 'upgrade' | 'pick';
  count: number; countLabel: string | null;       // '1 pending join request', '3 missing records'
  accessibleName: string;                         // 'Directory, 1 pending join request' | 'Leases, included in a higher plan' | label
  pick: ((communityId: number) => string) | null; // action 'pick'
  upgrade: { featureKey: keyof CommunityFeatures | null; planId: PlanId | null } | null;
}
export interface SidebarGroup { label: string | null; rows: SidebarRow[] }
export interface SidebarModel { mode: 'community' | 'portfolio' | 'none'; groups: SidebarGroup[]; activeId: string | null }
export function buildSidebarModel(input: { pathname; search; communityId; communityType; role; isUnitOwner; designation; features; planId; isLapsed; badges: NavBadges }): SidebarModel
```
`portfolio` when `isPmPortfolioPath(pathname)` (wins over a community in scope); one unlabelled group of `PORTFOLIO_NAV_ITEMS`, hrefs through `resolveNavItemHref(item, communityId, true)`. The dashboard row keeps `resolveDashboardHref`. Empty groups are dropped.

- [ ] **Step 1: tests:** parity matrix through the model (the two differences of Task 3 only); portfolio with and without a community in scope gives `['communities','portfolio-templates','reports']`; no community gives `action: 'pick'` on every row; a locked row gives `upgrade` and its name; `/settings`, `/help`, `/notifications`, `/welcome` give `activeId: null`.
- [ ] **Step 2:** Red, implement, green. Delete the inline building code from `AppSidebar` and drive it from the model (still through `NavRail`), so this commit changes nothing visible but the two differences. Commit `Shell: the sidebar list is a plain function`.

### Task 6: The sidebar's look, in three forms

**Files:** Create `components/layout/sidebar-list.tsx`, `rail-tooltip.tsx`, `use-selected-in-view.ts`; modify `app-sidebar.tsx`, `sidebar-tenant-switcher.tsx`, `sidebar-tenant-switcher-list.tsx`, `tailwind.config.ts` (variants). Delete `app-sidebar-hover-peek.test.tsx`. Tests: `sidebar-list.test.tsx`, `rail-tooltip.test.tsx`, `selected-in-view.test.tsx`, and the existing `app-sidebar-*` and `sidebar-tenant-switcher` tests.

**Interfaces — produces:**
```ts
type SidebarForm = 'auto' | 'rail' | 'drawer';
// AppSidebar props: today's data props + designation, form?: SidebarForm ('auto'), onNavigate?, onClose?, top?: ReactNode (drawer, above the list)
// Removed: collapsible, expandedOverride, showCollapseToggle, hoverPeek, userName
function useSelectedInView(listRef: RefObject<HTMLElement>, activeId: string | null, deps: readonly unknown[]): void;
```
Form is CSS only: `auto` is the rail from 768 to 1279 and, from 1280, the saved choice. Two Tailwind variants decide it (one for "full", one for "rail"); no `matchMedia` picks a form. Labels in the rail are `sr-only`, not `hidden`, so names survive; the scroller is `relative` (an `sr-only` child escaped a non-positioned scroller before, see `responsive-overflow.spec.ts`).

- [ ] **Step 1: failing tests**
  - Structure: one `navigation` named "Main navigation"; one `<ul>` per group; group heading is a button with `aria-expanded`; a folded group still renders the selected row and hides the rest; the selected link has `aria-current="page"` and no other does.
  - Names in `form="rail"`: `getByRole('link', { name: 'Directory, 2 pending join requests' })`, `getByRole('button', { name: 'Leases, included in a higher plan' })`.
  - Header: one community gives no button; two give a button named "Switch community, current: Sunset Condos"; while `useUserCommunities` is pending or has failed it is plain text with the icon's space reserved; `mode: 'none'` reads "PropertyPro"; portfolio reads "All communities" and is the switcher; the name is in `title`; a 40-character unbroken name has `line-clamp-2` and `break-words`.
  - Switcher list: the current community shows the check and the word "Current".
  - Keyboard: ArrowDown/ArrowUp move focus between rows; every row is in the tab order.
  - Dialogs: clicking a locked row opens the upgrade dialog and does not call `onNavigate`; same for the picker; a link calls it.
  - Tooltip: shows on pointer enter and on keyboard focus only when the row's label is visually hidden; stays while the pointer is on it; Escape hides it without moving focus; it is `aria-hidden`; no `@radix-ui/react-tooltip` import in `components/layout/`.
  - Selected in view: with stubbed rects, a row below the area sets `list.scrollTop` so the row plus one row of margin fits; a visible row leaves it untouched; `document.scrollingElement` is never scrolled; `null` scrolls nothing; runs again on `activeId`, fold and resize.
  - Lapsed and Essentials cases already in `app-sidebar-lapsed` / `nav-config-slim` still pass.
- [ ] **Step 2:** Red, implement per spec §6 (values in Global constraints), green. Sentence-case headings; counts as plain figures; locked rows keep the "Pro" pill; no bottom card, plan badge or Collapse row.
- [ ] **Step 3:** Verify `git grep -n "NavRail" apps/web/src` finds nothing but comments you then remove. Revert-check: `aria-current`, the Escape handler, the "label hidden" test for the tooltip, the list-not-page scroll.
- [ ] **Step 4:** Commit `Shell: the web app's own sidebar, with a rail form`.

### Task 7: Top bar and profile menu

**Files:** Modify `app-top-bar.tsx`, `profile-menu.tsx`; create `components/layout/role-words.ts`. Tests: `__tests__/layout/app-top-bar.test.tsx`, `profile-menu-add-community.test.tsx` (extend), `role-words.test.ts`.

**Interfaces — produces:**
```ts
export function roleInWords(role: CommunityRole | null, isUnitOwner: boolean, designation: string | null): string | null;
// AppTopBar props: userName, userEmail, communityId, communityName, role, isUnitOwner, designation, plan,
//   onSearchOpen, menuButtonRef: RefObject<HTMLButtonElement>, deadline?: ReactNode
```
`roleInWords`: Root Manager, Property Manager; else Board President / Board Member by designation; else Owner / Tenant; null for no role.

- [ ] **Step 1: tests:** collapse button: `aria-expanded`, name flips "Collapse sidebar"/"Expand sidebar", class hides it below `xl`. Menu button named "Open navigation", hidden from `xl`, 44px below `md`. Phone: community name in the display face, "All communities" on portfolio pages, "PropertyPro" with none; search is an icon named as today. ⌘K has `shrink-0`; the placeholder has `truncate`. Help button hidden below `md`; the profile menu has Help Center at every width (as today). Profile head: name and role words for all; plan name or "No plan" for managers only. Existing entries unchanged and in order.
- [ ] **Step 2:** Red, implement per spec §8, green. Commit `Shell: top bar with collapse and menu buttons; the profile menu says who you are`.

### Task 8: Assemble the shell; delete the tab row

**Files:** Modify `app-shell.tsx`, `nav-config.ts` (drop `tabsInScope`), `directory-page-client.tsx`, `EditorFrame.tsx`. Delete `top-nav.tsx`, `top-nav-model.ts`, `top-nav-more-menu.tsx`, `top-nav-parts.tsx`, `top-nav-shell.tsx`, `top-nav-slots.tsx` and their four tests (`top-nav*.test.ts*`). Tests: `app-shell.test.tsx`, `EditorFrame.test.tsx`, `directory-page-client.test.tsx`.

- [ ] **Step 1: tests**
  - Exactly one desktop `AppSidebar`, in a wrapper `hidden md:block`, on community, portfolio and no-community pages.
  - Drawer: opens from the menu button; Escape, scrim, Close and a link each close it; focus returns to the menu button (`onCloseAutoFocus` with `menuButtonRef`, since there is no Radix trigger); `main`'s wrapper is `inert` only while open; the upgrade dialog opened inside stays open with the drawer.
  - Review focus 2: with the drawer open, a `matchMedia('(min-width: 1280px)')` change to true closes it and removes `inert`.
  - The drawer's list has 2.75rem rows at every width, and its header has a Close button.
  - Editor: `AppSidebar` gets `form="rail"`; the placeholder is `w-14 min-w-14`; still `hidden lg:block`.
  - Directory split pane: one height class at every width, `h-[calc(100dvh-22.75rem)]` with tabs and `h-[calc(100dvh-18.9rem)]` without (measured in Task 10; change both numbers together if the browser disagrees).
- [ ] **Step 2:** Red, implement, green. The banners and breadcrumb strip keep their place. Skip link is in the root layout; do not add a second.
- [ ] **Step 3:** `git grep -nE "top-nav|tabsInScope|ShellBrandSlot|hoverPeek|expandedOverride" apps/web` prints nothing. Revert-check focus return, the resize close, `form="rail"`. Commit `Shell: one navigation at every width; the phone tab row is gone`.

### Task 9: Accessibility

**Files:** Create `apps/web/__tests__/accessibility/shell-axe.test.tsx`.

- [ ] Axe over the full sidebar, rail, drawer (open), top bar and open profile menu. Each case first asserts a landmark text it must contain. One anti-vacuity probe per case (for example drop a row's accessible name) shows only that case red; record the five probes in the commit. Commit `Shell: accessibility checks`.

### Task 10: Browser checks

**Files:** Modify `e2e/demo-flows.spec.ts:233-260` (locator for the scroller; keep the assertion that the list scrolls at 1440x900), `e2e/responsive-overflow.spec.ts` (comments, widths 320 and 1920 added, dashboard `SETTLE_ON` comment), `e2e/design-direction-pilot.spec.ts` and helpers (panel placement at 1280); create `e2e/shell.spec.ts` and register it in `e2e/ci-safe-specs.json` with `expectedTestCount` raised by its block count.

- [ ] `shell.spec.ts` blocks: (1) for each width 1280 and 1440 and each saved state, the sidebar's width in the server HTML's first paint equals its width 2s later (read before and after hydration with JavaScript throttled); (2) at 1280x720 as `root_sunset`, visiting every navigation item leaves the selected row fully inside the list; (3) drawer by keyboard at 375 and 1024: open, arrow, close, focus back; (4) at 1280, on a `cq-lg` page (Emergency alert detail), the side panel is beside the content, also with `body` forced 15px narrower; (5) at 375 every shell control is at least 44px; (6) portfolio page has Communities, Templates, Reports.
- [ ] Use `clickWhenHydrated`. Run against the sandbox with the port clear and no other vitest running; record the counts printed. Commit `Shell: browser checks`.

### Task 11: Docs, weight, screenshots

- [ ] `DESIGN.md` and `.claude/rules/design.md`: new navigation, widths, the two Tailwind variants, no tab row. Parent design `2026-11-21-page-anatomy-design.md` §6 gets a pointer to the spec. Help articles are not touched (owner decision).
- [ ] `pnpm build && pnpm perf:check`, before (`origin/main`) and after, both local; report both numbers for `/communities/[id]/compliance` and the aggregate.
- [ ] Screenshots, large text, real rows (`scripts/agent-showcase` communities, or fixtures): 1280x720, 1440x900, 1920x1080, 1024, 375 for: root manager, board member who owns a unit, unit owner, tenant, Essentials root manager, lapsed manager, apartment manager, portfolio page, 40-character community name with and without spaces, the website editor (1024 and 1440). Send them with the list of visible differences. Then the gate.

---

# PR 3 — "Next deadline" and the running head (branch `page-kit/b6-3-next-deadline`)

### Task 12: `formatTimeLeft`, and the Compliance page counts with it

**Files:** Create `packages/shared/src/compliance/time-left.ts` (export from `index.ts`), test `packages/shared/src/__tests__/time-left.test.ts`. Modify `compliance-checklist-item.tsx:64-97`, `lib/compliance/first-run.ts` (delete `daysUntil`), `compliance-first-run.tsx:154`, `__tests__/compliance/first-run.test.ts`.

**Interfaces — produces:** `formatTimeLeft(deadlineIso: string, now: Date, state: { overdue: boolean }): string`

- [ ] **Step 1: failing tests** (`now` = 2026-12-01T12:00Z; offset from now)

```ts
it.each([
  [+5 * D, false, '5 days left'], [+5 * D - 1, false, '4 days left'],
  [+48 * H, false, '2 days left'], [+48 * H - 1, false, '47 hours left'],
  [+36 * H, false, '36 hours left'], [+H, false, '1 hour left'], [+H - 1, false, 'less than 1 hour left'],
  [0, false, 'less than 1 hour left'], [-2 * D, false, 'less than 1 hour left'],
  [-3 * D, true, '3 days overdue'], [-48 * H, true, '2 days overdue'], [-47 * H, true, '47 hours overdue'],
  [-H, true, '1 hour overdue'], [-1, true, 'less than 1 hour overdue'], [+D, true, 'less than 1 hour overdue'],
])('%d overdue=%s -> %s', (ms, overdue, want) =>
  expect(formatTimeLeft(new Date(+now + ms).toISOString(), now, { overdue })).toBe(want));
```
  Also: the checklist item never reads "Due today"; an overdue row one hour past reads "1 hour overdue" in danger colour; an unsatisfied row at 7 days or less is warning.
- [ ] **Step 2:** Red, implement, green. `overdue` comes from `item.status === 'overdue'`; colours from status and `SEVEN_DAYS_MS`, not from a day count. Rebuild `packages/shared` before running web tests. Commit `Compliance: time left is counted one way and never rounded up`.

### Task 13: `findNextStatutoryDeadline`

**Files:** Create `apps/web/src/lib/compliance/next-deadline.ts`; test `apps/web/src/lib/compliance/__tests__/next-deadline.test.ts` and `next-deadline-agreement.test.ts`.

**Interfaces — produces:**
```ts
export interface NextDeadlineItem { kind: 'record' | 'meeting_notice'; id: number; title: string; state: 'overdue' | 'owed_now' | 'due'; dueAt: string | null }
export type NextDeadline = { state: 'item'; more: number; item: NextDeadlineItem } | { state: 'nothing_due'; more: 0; item: null } | { state: 'quiet'; more: 0; item: null };
export function findNextStatutoryDeadline(args: { checklist: ChecklistItemData[]; meetings: Pick<CalendarMeetingRecord, 'id' | 'title' | 'meetingType' | 'startsAt' | 'noticePostedAt'>[]; communityType: CommunityType; now: Date }): NextDeadline;
```
Imports types only from db-loading modules. Meeting titles read `Post notice for ${title}`, the dashboard's words. Record candidates need `clock.basis === 'statute'` and a template key outside `MEETING_NOTICE_TEMPLATE_KEYS`.

- [ ] **Step 1: failing tests**, one per line: overdue oldest first; a meeting past its post-by beats a later overdue record; posted late (`met_late`, status overdue) is not a candidate and forces `quiet`; `out_of_window` yearly and rolling both give `owed_now`, `dueAt: null`; due at exactly 7 days counts, 7 days + 1 ms does not; overdue hides due; HOA `product_default` overdue gives `quiet`; HOA with an unposted notice due gives the notice; a missed past notice row (`718_meeting_notices`, status overdue) gives `quiet`; a meeting already started with no notice is ignored; a posted notice is ignored; a board action with no date gives `quiet`; an empty checklist gives `quiet`; all satisfied gives `nothing_due`; a deadline 8 days out and nothing else gives `nothing_due`; not-applicable rows ignored; twenty ties give `more: 19` and the first by title then id; input arrays are not mutated.
- [ ] **Step 2: agreement test** over one shared fixture set (at least the cases above): any `item` is in `buildAttentionQueue` for audience `manager` and for `board`; a `record` satisfies `needsAttention`; an `overdue` record's `status` is `overdue`. Assert the fixture set produced at least one of each item state.
- [ ] **Step 3:** Red, implement, green; revert-check the basis filter, the notice-row exclusion, `clock.state` (swap to `status`), and the `quiet` rule. Commit `Next deadline: the rule`.

### Task 14: The route

**Files:** Create `apps/web/src/lib/compliance/load-next-deadline.ts`, `apps/web/src/app/api/v1/compliance/next-deadline/{contract,route}.ts`; modify `lib/dashboard/load-dashboard-overview.ts` (export the window helper). Test `apps/web/__tests__/compliance/next-deadline-route.test.ts`.

**Interfaces — produces:** `dashboardMeetingBounds(now: Date, timeZone: string): { startUtc: Date; endUtcExclusive: Date }`; `loadNextDeadline(args: { communityId; communityType; timeZone; now }): Promise<NextDeadlineResponse>`; contract response exactly spec §9.5 with `.strict()` objects. Item `href`: record `/communities/${id}/compliance`, notice `/meetings/${meetingId}?communityId=${id}`. Below the size threshold: `{ applies: false, state: 'quiet', more: 0, item: null }` without loading the checklist or meetings.

- [ ] **Step 1: failing tests:** 401; 404 on header/query mismatch; 403 for apartment, tenant, tenant with a seat, unit owner without a seat; 403 lapsed manager; 200 for manager and for owner with either seat; gate order (membership not called when unauthenticated; loader not called on any refusal); below threshold; a meetings read failure is a 500, never `nothing_due`; response carries no field beyond the contract; `tryAutoComplete` is never called; no audit entry.
- [ ] **Step 2:** Red, implement with `runRoute` from `@/lib/api/run-route`, `tenantScope: { in: 'query' }`, gates in spec order, green. `pnpm guard:route-gates`, `guard:contracts`, `guard:tenant-scope`, read-entitlement and `guard:db-access` clean. Revert-check the board gate and the entitlement call. Commit `Next deadline: its own read-only route`.

### Task 15: The chip

**Files:** Create `apps/web/src/hooks/use-next-deadline.ts`, `components/layout/next-deadline.tsx`; modify `app-shell.tsx`, `app-top-bar.tsx`, `app-sidebar.tsx` (drawer `top`), `hooks/use-meetings.ts`, `page-shell-context.ts` and `AppShellCommunity` (add `timezone: string`, from `resolveTimezone(membership.timezone)`). Tests: `next-deadline.test.tsx`, `use-next-deadline.test.tsx`, `src/hooks/__tests__/use-meetings.test.tsx`.

**Interfaces — produces:** `useNextDeadline(communityId: number, options: { enabled: boolean })` with key `[COMPLIANCE_QUERY_KEY, communityId, 'next-deadline']`, `staleTime` 5 min, no focus refetch, no placeholder data. `<NextDeadline variant="bar" | "drawer" communityId />`. `showsNextDeadline({ communityId, portfolio, role, isUnitOwner, designation, communityType, isLapsed }): boolean` in `sidebar-model.ts`.

- [ ] **Step 1: failing tests**
  - `showsNextDeadline`: true only for managers and seated unit owners of a condo or HOA, off portfolio pages, not a lapsed manager (a seated owner of a lapsed community still sees it).
  - Words, spec §9.3, row by row, with `now` fixed: link names `Next deadline: Insurance certificate, 3 days overdue`; `…, owed now`; `…, 36 hours left`; `…, 5 days left`; with `more: 19`, the name ends `and 19 more` and "+19" is visible only from `xl`. Nothing due: "Nothing due this week". Quiet and `applies: false`: nothing rendered. Loading: reserved space, no text. Error: "Deadlines unavailable", a link to Compliance. Cached data plus a failed refetch shows the error, not the old item (our call: a deadline we could not re-check is not stated as current).
  - Pips: four for overdue and owed now, three for due, `aria-hidden`; red only for overdue and owed now; no `role="status"`/`aria-live`.
  - Review focus 5: a `due` item whose `dueAt` has passed reads "less than 1 hour left"; changing `communityId` shows reserved space, never the other community's item.
  - One request when both the bar and the drawer are mounted. A drawer below `md` shows it; at `md` and up it does not.
  - Invalidation: create, update, post-notice and delete each invalidate `[COMPLIANCE_QUERY_KEY]` as well as `MEETING_KEYS.all`.
- [ ] **Step 2:** Red, implement, green. Load the component with `next/dynamic` (`ssr: false`) into a fixed-size slot. "Next deadline" words drop below `lg`; the item name truncates with `title`. Revert-check each of the error branch, the `communityId` in the key, and the four invalidations. Commit `Next deadline in the top bar and drawer`.

### Task 16: The running head

**Files:** Create `components/layout/page-as-of.tsx`; modify `shell-breadcrumbs.tsx`, `app-shell.tsx`, `packages-staff-page.tsx`, `packages-resident-page.tsx`, `visitors-staff-page.tsx`, `emergency-list-page.tsx` (and its page, which passes the server's read time). Tests: `page-as-of.test.tsx`, `shell-breadcrumbs-portfolio.test.tsx`.

**Interfaces — produces:** `PageAsOfProvider`, `<PageAsOf at={Date | number | string | null | undefined} />`, `usePageAsOf(): Date | null`, `formatAsOf(at: Date, now: Date, communityTimeZone: string, viewerTimeZone: string): { full: string; short: string }`. Value and setter are separate contexts, so a page does not re-render on its own stamp.

- [ ] **Step 1: failing tests:** `As of Nov 30, 9:41 AM` in the community's zone; abbreviation appended (`EST`) when the viewer's offset differs at that instant, absent when equal; `short` drops the date only when it is today there; `at` of 0, null, undefined or an invalid date renders no stamp; the strip renders with a trail only, a stamp only, both, and not with neither; hidden on `/select-community` and `/welcome` as today; while refetching the old time stays; a failed first load has none.
  - Review focus 4: mount A, mount B, unmount A: the strip shows B; mount A, unmount A: none.
- [ ] **Step 2:** Red, implement, green. React Query pages pass `dataUpdatedAt`. Visitors passes the query behind the open tab. Revert-check the owner token in the cleanup. Commit `Running head: when this page's data was read`.

### Task 17: Browser, docs, weight, screenshots

- [ ] Extend `shell.spec.ts`: as `cam` the chip is present at 1280 and 375 (drawer) on Sunset Condos; as `owner` and `tenant` no request to `/next-deadline` is made; as `board_president` (pinned to Sunset) it is present. Raise `expectedTestCount`.
- [ ] Integration test (`pnpm test:integration:local`): the route for a manager and a seated owner on a seeded condo, a cross-community refusal, and the `check_compliance` step still open after the call.
- [ ] `api-patterns.md` route catalog line; weight before/after as in Task 11; screenshots of every §9.3 state at 1280 and 375, the Compliance page's new words, and the three stamped pages. Then the gate.

---

# PR 4 — Stamps on the other moved list pages (branch `page-kit/b6-4-stamps`)

### Task 18: Add `<PageAsOf>`

**Files:** `contracts-list-page.tsx`, `announcements-list-page.tsx` (server read time), `AuditTrailViewer.tsx`, `ChecklistListPage.tsx`, `storm-damage-section.tsx`, `reserve-transparency-section.tsx`, `ResidentArcRequests.tsx`, `ArcSubmissionsTab.tsx`, `notifications-page-client.tsx`, and their tests.

Not in this PR, because their list is not one query: Documents, Violations, Directory, Leases, Operations, E-Sign, Board, Insurance, Payments.

- [ ] **Step 1:** For each page, a failing test that a successful load publishes the query's `dataUpdatedAt` (or the prop) and that an error with no data publishes none. ArcSubmissionsTab stamps the filtered list, not the queue count.
- [ ] **Step 2:** Implement, green, one revert-check per page. Screenshots of the nine at 1440 and 375. Gate. Commit `Running head: the remaining list pages`.

---

## Spec coverage

§5 Tasks 4, 6, 8 · §6 Tasks 3, 5, 6, 8 · §7 Task 3 · §8 Task 7, 8 (portfolio 3, 5) · §9.1 Task 15 · §9.2 Task 13 · §9.3 Task 15 · §9.4 Task 12 · §9.5 Tasks 14, 15 · §10 Tasks 16, 18 · §11 Tasks 11, 17 · §12 the four PRs · §13 Tasks 9, 10, 11, 17 and each task's tests · §14 Task 11 · §15 nothing to build.
