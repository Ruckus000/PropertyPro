# Page Kit Batch 7 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the dashboards, Compliance, Meetings and the four portfolio pages onto the page kit, with a key-figure band and a time-left chip built once and used everywhere a statutory deadline shows.

**Architecture:** PR 1 builds the two parts and moves the condo/HOA dashboard; the owner approves its screenshots before push. PRs 2 to 6 start from `main` after PR 1 merges, each in its own worktree, built in parallel and merged one at a time. No change to `PageLayout`.

**Tech Stack:** Next.js 15 App Router, React 19, TanStack Query, Tailwind (`cq-*` container queries), vitest (node + jsdom projects), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-02-page-kit-batch-7-design.md` (revision 2, owner-approved 2026-12-02). Parent: `docs/superpowers/specs/2026-11-21-page-anatomy-design.md`.

## Global Constraints

- Read code from `origin/main`; every builder starts from a fresh worktree on `origin/main` and checks `git branch --show-current` before committing.
- Do not edit `packages/ui/src/components/shared/page-layout.tsx`, `side-panel.tsx`, `kpi-card.tsx`, or `packages/ui/src/tokens/compliance.ts`.
- Do not change: `calculatePostingDeadline`, `packages/shared/src/compliance/scoring/clock.ts`, `lib/utils/meeting-calculator.ts`, `lib/compliance/notice-window.ts`, `lib/meetings/notice-warning.ts`, `lib/queries/cross-community.ts`, the "Post notice" attestation text in `next-notice-strip.tsx`.
- The time-left chip reads a clock (`state`, `deadline`, `postedAt`), never `item.status`.
- Dates beside a chip use `formatDeadlineStamp(iso, timeZone)` (community zone). Never `toLocaleDateString` without `timeZone`.
- Coral only for the primary action and links. Selected choices are ink. Status = glyph + word.
- Fields: `border-edge-control`. No Edit/Delete on list rows. Tables about five columns.
- No new dependency; nothing in `packages/ui` may import `@propertypro/shared`.
- Tests: `pnpm test <path>` (never `pnpm test -- <path>`). packages/ui: `pnpm --filter @propertypro/ui exec vitest run <path>`.
- Each bug fix gets a revert-check recorded in its commit message (`.claude/rules/verification.md`).
- Each PR removes its own lines from `scripts/page-template-baseline.json` and greps `scripts/help-capture/manifests` for its routes, updating selectors it breaks (no recapture).
- Commit messages in the repo's style ("Area: what changed"). No attribution lines. Never stage `.superpowers/` or `docs/superpowers/plans/`. Never bare `git stash`.
- Builders on sonnet. Compliance (PR 3) and Meetings (PR 4) task reviews on opus.

## Review Focus

1. A compliance record posted late (`clock.state === 'met_late'`, `status === 'overdue'`): reads "Posted N late" and does not change between two `now` values. Pinned in Task 2 and Task 10.
2. A page left open past a deadline whose fetched clock still says `open`: level is critical and the words say "overdue", together. Pinned in Tasks 1 and 2.
3. A viewer in a different time zone from the community: the date beside the chip is the community's day. Pinned in Task 2 and Task 10.
4. The meetings list fails on the Calendar view: the page says the notice and minutes checks could not run, with "Try again". Pinned in Task 11.
5. An HOA (`product_default`) row: the chip carries `data-basis="product_default"` and no statute wording. Pinned in Task 10.

---

## PR 1 — branch `page-kit/b7-1-dashboard`

### Task 1: One level helper and one meeting-notice clock

**Files:**
- Modify: `apps/web/src/lib/meetings/meeting-status.ts` (beside `deadlineEscalation`, ~line 179)
- Modify: `apps/web/src/lib/dashboard/attention-queue.ts` (`tierOf`, `complianceRows`, `meetingNoticeRows`, `hearingNoticeRows`, `AttentionItem`)
- Test: `apps/web/src/lib/meetings/__tests__/deadline-level.test.ts`, extend `apps/web/__tests__/dashboard/attention-queue.test.ts`

**Interfaces:**
- Produces:
  - `export type TimeLeftClock = Pick<ChecklistClock, 'state' | 'deadline' | 'postedAt'>` (`ChecklistClock` from `@/lib/utils/compliance-calculator`)
  - `export function isPastDue(clock: TimeLeftClock, now: Date): boolean` — `state === 'overdue' || state === 'out_of_window' || (state === 'open' && deadline !== null && Date.parse(deadline) <= now.getTime())`
  - `export function deadlineLevel(clock: TimeLeftClock, now: Date): EscalationTier | null` — `null` for `met`, `met_late`, `no_clock`, `not_applicable`, or `open` with no deadline; `'critical'` when `isPastDue`; else `deadlineEscalation(deadline, now).label.toLowerCase()`.
  - `export function meetingNoticeClock(input: { noticePostBy: string; noticePostedAt: string | null }, now: Date): TimeLeftClock` — unposted: `open` (or `overdue` once `noticePostBy <= now`); posted: `met_late` if `noticeShortfall(new Date(noticePostBy), new Date(noticePostedAt))` is non-null, else `met`. `deadline = noticePostBy`, `postedAt = noticePostedAt`.
  - `AttentionItem` gains `clock: TimeLeftClock | null` (compliance rows: `item.clock ?? null`) and `basis: TimeLeftBasis` (`'statute' | 'product_default' | 'governing-docs'`, exported from `meeting-status.ts`).
- `tierOf` becomes `deadlineLevel({ state: 'open', deadline, postedAt: null }, now)` with `calm → null` (sorting unchanged; the `?? 'aware'` fallback stays).

- [ ] **Step 1: Write failing tests** in `deadline-level.test.ts`:
  - `deadlineLevel({state:'open',deadline:+5d})` → `'urgent'`; `+20d` → `'aware'`; `+40d` → `'calm'`.
  - stale open: `deadline = now - 1 minute`, `state:'open'` → `'critical'`, and `isPastDue` → `true`.
  - `met_late`, `met`, `no_clock`, `not_applicable` → `null`; `out_of_window` → `'critical'`.
  - `meetingNoticeClock({noticePostBy: now+3d, noticePostedAt: null})` → `{state:'open'}`; posted 2 days after deadline → `'met_late'`; posted before → `'met'`; unposted with past deadline → `'overdue'`.
- [ ] **Step 2: Extend attention-queue test:** a compliance row carries `clock` from `item.clock` and `basis` from `item.clock.basis`; a meeting row carries `basis:'statute'`; a hearing row `basis:'governing-docs'`; tiers and order identical to before (existing cases untouched).
- [ ] **Step 3: Run** `pnpm test apps/web/src/lib/meetings/__tests__/deadline-level.test.ts apps/web/__tests__/dashboard/attention-queue.test.ts` → FAIL (not defined).
- [ ] **Step 4: Implement** the three exports and the `AttentionItem` fields. Hearing rows: `clock = { state: 'open', deadline: sendByIso, postedAt: null }`.
- [ ] **Step 5: Run** the same command → PASS; then `pnpm test apps/web/__tests__/dashboard` → PASS.
- [ ] **Step 6: Commit** `Deadlines: one level helper and one notice clock for the time-left chip`.

### Task 2: `TimeLeft` chip

**Files:**
- Create: `apps/web/src/components/shared/time-left.tsx`
- Modify: `apps/web/src/components/layout/next-deadline.tsx` (delete local `Pips`, import from `time-left.tsx`)
- Test: `apps/web/__tests__/components/shared/time-left.test.tsx`

**Interfaces:**
- Consumes: Task 1 `TimeLeftClock`, `TimeLeftBasis`, `isPastDue`, `EscalationTier`.
- Produces:
  - `export function Pips({ level }: { level: EscalationTier }): JSX.Element` — four `i` elements in `aria-hidden` span with `data-pips`; filled count calm 1, aware 2, urgent 3, critical 4; fill `bg-content-secondary` / `bg-status-info` / `bg-status-warning` / `bg-status-danger`; unfilled `bg-edge-strong`. Keep the existing `PIP` size class.
  - `export function TimeLeft(props: { clock: TimeLeftClock; level: EscalationTier | null; basis: TimeLeftBasis; now: Date; timeZone: string; short?: boolean }): JSX.Element | null`
- `NextDeadline` maps its tones: `danger → Pips level="critical"`, `warning → Pips level="urgent"` (same pixels as today).

Behaviour (spec 5.2 table): returns `null` when `level === null`. `open`/`overdue`: `<Pips>` + `formatTimeLeft(deadline, now, { overdue: isPastDue(clock, now) })` + `formatDeadlineStamp(deadline, timeZone)`. `met_late`: "Posted {noticeShortfall(deadline, postedAt).shortfallLabel} late", no pips. `out_of_window`: "Owed now", pips critical. Root carries `data-basis={basis}`. `short`: words abbreviated ("9d", "2d over", "5h"), and the root gets `aria-label="Due in 9 days, Wed, Dec 3, 2026 · 5:00 PM, urgent"` / `"2 days overdue, …, critical"`.

- [ ] **Step 1: Write failing tests:**
  - open +9d, level urgent → text contains `9 days left`, `[data-pips] i` count 4 with 3 filled.
  - stale open (deadline now−5m) with `level:'critical'` → text contains `overdue`, never `left`.
  - met_late (deadline D, postedAt D+3d): render with `now = D+4d` and again with `now = D+200d` → identical text `Posted 3 days late`; no `[data-pips]`.
  - `out_of_window` → `Owed now`.
  - `level:null` → renders nothing.
  - zone: deadline `2026-12-04T06:00:00Z`, `timeZone:'America/New_York'` → text contains `Dec 4` and `1:00 AM`; same deadline with `'America/Los_Angeles'` → `Dec 3`.
  - `short` → visible `9d`, `aria-label` matches `/^Due in 9 days, .*urgent$/`.
  - `data-basis` equals the prop.
  - existing `next-deadline` tests still pass unchanged.
- [ ] **Step 2: Run** `pnpm test apps/web/__tests__/components/shared/time-left.test.tsx` → FAIL.
- [ ] **Step 3: Implement.** `now` is a prop; no timers, no `new Date()` inside.
- [ ] **Step 4: Run** it plus every `next-deadline` test file (`git grep -l next-deadline apps/web/__tests__`) → PASS. Revert-check: make the words read `clock.state === 'overdue'` instead of `isPastDue`; the stale-open case goes red; restore.
- [ ] **Step 5: Commit** `Time left: one chip for statutory deadlines; the top bar shares its pips`.

### Task 3: `KeyFigureBand`

**Files:**
- Create: `packages/ui/src/components/shared/key-figure-band.tsx` (no `"use client"`; import-time pure)
- Test: `packages/ui/src/components/shared/__tests__/key-figure-band.test.tsx`

**Interfaces:**
- Produces:
  - `export interface KeyFigure { label: string; value?: string | number; meta?: string; href?: string; status?: React.ReactNode; state?: 'loading' | 'unavailable' }`
  - `export function KeyFigureBand({ figures, linkComponent, className }: { figures: KeyFigure[]; linkComponent?: React.ElementType; className?: string }): JSX.Element`
- Markup: a `<dl>`; each figure a `div` with `<dt>` label (`text-sm text-content-secondary`) and `<dd>` value in `font-display text-3xl text-content` (the `PanelGlance` treatment); meta `text-sm text-content-secondary`. Grid `grid grid-cols-2 cq-md:grid-cols-4 gap-x-6 gap-y-4`; under the band a double rule `border-b-[3px] border-double border-edge-strong pb-4`. Href wraps the value with `linkComponent ?? 'a'`. Web passes `next/link`.

- [ ] **Step 1: Write failing tests:** `state:'unavailable'` renders `Couldn't load` and no digit in that `<dd>`; anti-vacuity probe: a figure `{value: 0}` renders `0` (so the unavailable case is not just "nothing renders"); `state:'loading'` renders a skeleton with `aria-busy`; `href` renders a link with the value as its name; five figures render five `<dt>`.
- [ ] **Step 2: Run** `pnpm --filter @propertypro/ui exec vitest run src/components/shared/__tests__/key-figure-band.test.tsx` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS. Then `pnpm guard:class-resolution` and `pnpm guard:design-tokens` → 0.
- [ ] **Step 5: Commit** `Page kit: key-figure band`.

### Task 4: Condo/HOA dashboard on the canvas

**Files:**
- Modify: `apps/web/src/app/(authenticated)/dashboard/page.tsx`
- Modify: `apps/web/src/components/dashboard/overview/{metric-strip,status-hero,attention-queue-list,week-agenda-list}.tsx`, `apps/web/src/lib/dashboard/quick-actions.ts` (as needed), `components/dashboard/dashboard-announcements.tsx`, `dashboard-esign-pending.tsx` (frame only; keep `timeLeftWords`)
- Modify: `apps/web/e2e/support-access.spec.ts` (delete the `/Welcome, Olivia/` assertion only)
- Modify: `scripts/page-template-baseline.json` (remove `dashboard/page.tsx`), help manifests under `manager|resident/getting-started/your-dashboard.json` if selectors break
- Test: extend `apps/web/__tests__/dashboard/dashboard-page-composition.test.tsx`, `overview-components.test.tsx`

**Interfaces:**
- Consumes: Tasks 1–3.
- Page frame: `<PageLayout template="canvas" header={<PageHeader title="Dashboard" icon={<LayoutDashboard />} description={sentence.headline} status={<StatusGlyph kind={TONE_GLYPH[sentence.tone]} label={sentence.chipLabel} />} actions={uploadDocument} />}>`, with `TONE_GLYPH = { critical: 'overdue', attention: 'attention', good: 'done' }`. No `panel`.
- Body: `<KeyFigureBand>` first (open violations, open maintenance requests, upcoming meetings in 30 days with `meta` = next meeting stamp; `state:'unavailable'` when the meetings read failed, replacing today's omission), then `<div className="grid gap-5 cq-lg:grid-cols-2">` holding sections: Needs attention, This week; then full-width sections: Quick actions, Signatures waiting, Announcements, Compliance activity, Your website, Setup checklist (website card and checklist keep their self-hiding).
- Needs-attention rows render `<TimeLeft clock={item.clock} level={deadlineLevel(item.clock, now)} basis={item.basis} now={now} timeZone={timeZone} />` in place of the stamp in `detail`; `detail` keeps the non-date words ("14 days before the meeting").
- `sentence.body` renders under the Needs attention title only when the audience's band does not already state it (decide in screenshots).
- Delete the "Welcome, {firstName}" heading and the date line. Keep `ErrorBoundary`, `Suspense`, `ClaimRootBanner` (in `banner`).

- [ ] **Step 1: Write failing tests:** composition renders `[data-page-template="canvas"]`, an `h1` "Dashboard", the sentence headline as description, a `dl` band with three labels for a manager; meetings read failed → `Couldn't load` under "Upcoming meetings"; a compliance attention row with `clock.state:'met_late'` shows `Posted … late` and no `overdue`; no heading matching `/Welcome/`.
- [ ] **Step 2: Run** `pnpm test apps/web/__tests__/dashboard` → FAIL.
- [ ] **Step 3: Implement.** Section headings `h2` (spec §11.2). Remove the root `PageBody`.
- [ ] **Step 4: Run** `pnpm test apps/web/__tests__/dashboard apps/web/__tests__/app/dashboard` → PASS; `pnpm guard:page-template`, `pnpm guard:page-header`, `pnpm guard:breadcrumbs` → 0.
- [ ] **Step 5: Commit** `Dashboard: on the page kit, with key figures and time left on every deadline`.

### Task 5: Dashboard holds at 320px

**Files:**
- Modify: `apps/web/src/app/(authenticated)/dashboard/page.tsx` (the "Upload document" action), `apps/web/src/components/website-home/look-preview-frame.tsx` and/or `website-live-card.tsx`
- Modify: `apps/web/e2e/responsive-overflow.spec.ts:54-62` (delete `SKIP_AT_320` and its `ponytail:` comment, and its use at ~:153, if no other entry remains)

- [ ] **Step 1:** Run the dashboard block of `responsive-overflow.spec.ts` at 320 locally with the skip removed (`pnpm agent:live:web`, then `pnpm exec playwright test e2e/responsive-overflow.spec.ts -g dashboard` from `apps/web` with the local stack per CLAUDE.md) → FAIL naming the two bleeds.
- [ ] **Step 2:** Fix: the header action wraps below the title at narrow `cq` widths; the preview frame scales to its own box width. Read `look-preview-frame.tsx` first and extend its existing scaling rather than adding a second mechanism.
- [ ] **Step 3:** Rerun → PASS at all 8 widths.
- [ ] **Step 4: Commit** `Dashboard: holds at 320px; the overflow test no longer skips it`.

### Task 6 (controller): PR 1 gate

- [ ] Full `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm perf:check` → all green.
- [ ] Screenshots with real rows at 1440, 1280, 768, 375, 320: `root_sunset` (manager), `board_member` (board), `tenant` (resident) pinned to Sunset Condos; a sandbox `met_late` row and a `product_default` HOA row (Palm Shores).
- [ ] Owner approves screenshots → push and open PR → "merge when green" per owner.

---

## PR 2 — branch `page-kit/b7-2-apartment-overview` (after PR 1 merges)

### Task 7: Apartment dashboard

**Files:** `apps/web/src/app/(authenticated)/dashboard/apartment/page.tsx`, `components/dashboard/apartment-*.tsx`, baseline line; test `__tests__/dashboard/apartment-metrics-cards.test.tsx`, `__tests__/app/dashboard/apartment-esign-card.test.ts`.

- Same frame as Task 4 (title "Dashboard", no greeting). Band: occupancy, lease expirations, revenue, maintenance (managers); maintenance only otherwise. Delete the hand-built `MetricCard`.
- Wrap in `ErrorBoundary` as `dashboard/page.tsx:148` does.
- `loadPendingSigners` failure → section "Signatures waiting" shows `Couldn't load signatures` with "Try again" (a link reloading the page), not hidden. Keep the "Quick actions" heading text (`demo-flows.spec.ts:226`).
- [ ] Tests first: e-sign read throws → `Couldn't load signatures` visible (revert-check: restore `return []`, test goes red); metrics throw → error boundary text renders inside the page, and the page `h1` is still present.
- [ ] Implement, run `pnpm test apps/web/__tests__/dashboard apps/web/__tests__/app/dashboard` → PASS. Commit `Apartment dashboard: on the page kit; a failed read says so`.

### Task 8: Portfolio overview

**Files:** `apps/web/src/app/(authenticated)/dashboard/overview/{page,overview-client}.tsx`, `components/overview/*`, baseline line; create `apps/web/__tests__/overview/overview-client.test.tsx`.

- `PageLayout template="list"`, header "Overview". Communities as `RecordRow`s (name as `RECORD_TITLE_LINK` to that community's dashboard, type, compliance score as `StatusGlyph` + word, critical/urgent counts as plain text). Activity and Upcoming events as `Section`s. Delete root `p-6` (both branches).
- Error: `SectionError` with `onRetry={refetch}` inside the layout; loading: header + skeleton sections.
- [ ] Tests first: error → `h1` "Overview" present and "Try again" calls refetch (revert-check: restore the early return); success renders one row per card.
- [ ] Implement, run, commit `Overview: on the page kit; the title stays when it fails to load`.
- [ ] Controller gate as Task 6 (personas: `site_manager` Sunset Ridge; `pm_admin` for overview).

---

## PR 3 — branch `page-kit/b7-3-compliance` (after PR 1; opus review)

### Task 9: Compliance frame

**Files:** `apps/web/src/components/compliance/compliance-command-center.tsx`, `app/(authenticated)/communities/[id]/compliance/{page,loading}.tsx`, baseline line, `manager/compliance/*.json` manifests; test `components/compliance/__tests__/compliance-command-center.test.tsx`.

- `PageLayout template="canvas" records="table"`, header "Compliance" with existing actions. `banner`: below-threshold `AlertBanner` (unchanged words) or "Requirements are now in effect" as `AlertBanner status="warning"` (same title, same count text; delete the hand-built box).
- Band (only when loaded and not first run): Readiness `{pct}%` meta `{satisfied} of {applicableTotal} items satisfied`; Posting windows meta `Due inside 7 days`; Overdue meta `Past deadline`; Needs board action meta `Approvals and reviews pending`. Delete local `KpiCard`. Keep `aria-label="Compliance summary"` on the band's wrapper so the help manifest holds.
- Error: `SectionError` with `onRetry={refetch}` inside the layout. CAM/Board toggle: selected state ink (`bg-surface-muted text-content font-medium`), keep `aria-pressed`.
- Keep the queue + inspector `cq-xl` grid and every dynamic import.
- [ ] Tests first: error → `h1` "Compliance" present (revert-check: restore early return); toggle selected has no `interactive` class; band hidden in first run.
- [ ] Implement, `pnpm test apps/web/src/components/compliance apps/web/__tests__/compliance` → PASS; `pnpm perf:check` green. Commit `Compliance: on the page kit; the title stays when it fails to load`.

### Task 10: Compliance deadlines from the clock

**Files:** `components/compliance/compliance-queue.tsx` (`deadlineCell`), `compliance-detail-panel.tsx`; delete the `ComplianceChecklistItem` component and its helpers from `compliance-checklist-item.tsx` (keep `ChecklistItemData` and its type imports), delete `components/compliance/__tests__/compliance-checklist-item.test.tsx`; tests `compliance-queue.test.tsx`, `compliance-detail-panel.test.tsx`.

- Queue Deadline cell: `satisfied` → `Posted`; rolling with no deadline → `Rolling {n} mo` (unchanged); otherwise, when `item.clock` is present, `<TimeLeft short clock={item.clock} level={deadlineLevel(item.clock, now)} basis={item.clock.basis} now={now} timeZone={timeZone} />`, falling back to `—` when `item.clock` is absent or the chip returns null. Detail panel: full form. `timeZone` is already a prop of the command center; thread it down.
- [ ] Tests first: met_late row (`status:'overdue'`, `clock.state:'met_late'`) shows `Posted 3 days late`, not `overdue`; deadline `2026-12-04T06:00:00Z`, `timeZone:'America/New_York'` → `Dec 4`; HOA row → `[data-basis="product_default"]`; satisfied → `Posted`. Revert-check: pass `item.status`-derived state → met_late case red.
- [ ] Implement, run, `pnpm guard:service-dead-exports` → 0. Commit `Compliance: deadlines read the record's clock in the community's time zone`.
- [ ] Controller gate (personas `cam` Sunset Condos; `founding_admin` Palm Shores for the HOA row; a sandbox met_late row).

---

## PR 4 — branch `page-kit/b7-4-meetings` (after PR 1; opus review)

### Task 11: Meetings frame and the silent all-clear

**Files:** `components/meetings/meetings-page-shell.tsx`, `app/(authenticated)/communities/[id]/meetings/{page,loading}.tsx`, baseline line; test `__tests__/meetings/meetings-page-shell.test.tsx`.

- `PageLayout template="canvas"`, header "Meetings & Calendar", action "Create Meeting" (unchanged). The existing `Tabs` (Calendar/Schedule/Minutes, `aria-label="View"`, `?view=`) move to the page's `tabs` slot unchanged in role and name.
- When `meetingsQuery.isError` and `canWrite`: render `SectionError` "We couldn't check notices and minutes owed" with `onRetry={meetingsQuery.refetch}` where the Next notice strip sits; the Minutes tab shows no count.
- Calendar (`MonthGrid` + `DayDetailPanel`) is one full-width `Section`.
- [ ] Tests first: `useMeetings` errors, `canWrite` → the error text and "Try again" visible on the Calendar view (revert-check: delete the `isError` branch → red); success unchanged.
- [ ] Implement, `pnpm test apps/web/__tests__/meetings` → PASS. Commit `Meetings: on the page kit; a failed read no longer looks like nothing is owed`.

### Task 12: Meeting deadlines as time left

**Files:** `components/meetings/{next-notice-strip,meeting-schedule,meeting-minutes-list}.tsx`; their tests.

- Notice strip and schedule "Notice window" cell: `<TimeLeft clock={meetingNoticeClock(m.deadlines/m.noticePostedAt, now)} level={deadlineLevel(...)} basis="statute" … short={inTable} />`. Minutes list: for meetings the list already marks as owed, a clock `{ state: isPast ? 'overdue' : 'open', deadline: deadlines.minutesPostBy, postedAt: null }`; meetings whose minutes are done keep their existing words.
- Attestation dialog untouched (assert its text in the existing test stays byte-identical).
- [ ] Tests first: strip shows `days left` for an unposted notice 10 days out; a notice posted late in the schedule shows `Posted … late`.
- [ ] Implement, run, commit `Meetings: notice and minutes deadlines read as time left`.

### Task 13: The three meeting routes

**Files:** `app/(authenticated)/meetings/page.tsx`, `meetings/[id]/page.tsx`, `communities/[id]/meetings/[meetingId]/minutes/author/page.tsx`, baseline lines.

- `/meetings`: no community → `redirect('/select-community')`; delete the hint JSX.
- `/meetings/[id]`: add `// page-template:exempt — redirects via redirectIntoCommunity` beside the existing `breadcrumbs:exempt`.
- Author page: render through the `focus` wrapper pattern in `components/documents/author/author-pages.tsx:18-46` (`AuthorMessagePage` for invalid ids; the create wrapper with `targetMeetingId`). Add a prop to that wrapper only if it lacks `targetMeetingId`; do not edit `create-and-redirect.tsx`.
- [ ] `pnpm guard:page-template` → passes with the three lines gone. Commit `Meetings: the redirect and draft routes leave the page baseline`.
- [ ] Controller gate (personas `cam`, `board_president` Sunset Condos; `tenant`).

---

## PR 5 — branch `page-kit/b7-5-pm-communities` (after PR 1)

### Task 14: Portfolio communities

**Files:** `app/(authenticated)/pm/dashboard/communities/page.tsx`, `components/pm/PmDashboardClient.tsx`, `components/pm/communities/*`, baseline line; tests `__tests__/pm/pm-dashboard-client.test.tsx`.

- `PageLayout template="list" records="table"`; header "Communities" visible with the count as description. Toolbar as `SectionToolbar`. Table to about five columns; folded data goes under the community name (decided from screenshots). Keep bulk selection, cards view, site-setup banner (`banner` slot), every existing error/empty state.
- [ ] Tests first: header `h1` visible text; table has ≤ 5 `columnheader`s besides the selection column. Implement; `pnpm perf:check` green; `shell.spec.ts:474` three rows at 1440 still true. Commit `Portfolio: communities on the page kit`.

### Task 15: Portfolio templates

**Files:** `app/(authenticated)/pm/portfolio/templates/page.tsx`, `components/pm/portfolio/PortfolioTemplatesManager.tsx`, baseline line; test `__tests__/components/PortfolioTemplatesManager.test.tsx`.

- `PageLayout template="list"`; delete `PageBody`. Save form as a `Section` with the shared `Select`/`Input` (`border-edge-control`); templates as `RecordRow`s (rename/apply on the row are its own controls, delete stays behind its confirm); no access → `SectionFirstRun`-shaped plan-locked state "Portfolio templates come with Operations Plus" + "Upgrade now" (owners) per spec §5.7.
- [ ] Tests first: no access → `Upgrade now`; `isError` → error text, never "no templates". Implement, run, commit `Portfolio: templates on the page kit`.
- [ ] Controller gate (`pm_admin`).

---

## PR 6 — branch `page-kit/b7-6-pm-reports-website` (after PR 1)

### Task 16: Portfolio reports

**Files:** `components/pm/reports/{PmReportsClient,ReportFilters}.tsx`, the five report components, `app/(authenticated)/pm/reports/{page,loading}.tsx`, baseline line; create `__tests__/pm/pm-reports-client.test.tsx`.

- `PageLayout template="canvas"`; filters in `SectionToolbar`; `Tabs` value from `?report=` (`maintenance|compliance|occupancy|violations|delinquency`, default `maintenance`, unknown → default; `replaceState` as other tabbed pages do). Each report: `KeyFigureBand` (its three figures), chart `Section` full width with the last point's value labelled, table `Section` ≤ 5 columns. Keep dynamic imports, `ChartEmptyState` error/empty paths.
- [ ] Tests first: `?report=occupancy` selects Occupancy; unknown value → Maintenance; report `isError` → error state, no band figures of 0. Implement, run, commit `Portfolio: reports on the page kit; the open report is in the address`.

### Task 17: Website overview

**Files:** `app/(authenticated)/pm/website/page.tsx`, `components/website-home/website-home.tsx`, baseline line; tests `__tests__/components/website-home/website-home.test.tsx`, `__tests__/accessibility/website-home-axe.test.tsx`.

- `PageLayout template="canvas"`; tabs (`?tab=`) in the `tabs` slot unchanged; delete `PageBody`; the preview frame a full-width `Section`; status banner in `banner`. Owns `not-applicable-dialog.tsx` (no edits expected).
- [ ] Tests: existing pass; axe test passes. Implement, run, commit `Website: overview on the page kit`.
- [ ] Controller gate (`cam` Sunset Condos; `founding_admin` Palm Shores).

---

## After all six

- [ ] Baseline lost exactly 12 lines vs `origin/main` before PR 1; `pnpm guard:page-template` green on `main`.
- [ ] Update `.claude/rules/design.md` + `DESIGN.md` together (same PR as the last page): the key-figure band and time-left chip now exist; drop them from "Not built yet".
- [ ] Offer the owner the separate statutory follow-up: the dashboard's Needs attention keeps late-posted records for 12 months (`needsAttention` reads `status`).
