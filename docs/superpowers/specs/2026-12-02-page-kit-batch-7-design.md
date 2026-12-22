# Page kit batch 7: dashboards, Compliance, Meetings, portfolio pages

Date: 2026-12-02. Status: draft for the owner's approval (revision 2, after a
hostile review against `origin/main`; every code claim below was checked there).
Parent spec: `docs/superpowers/specs/2026-11-21-page-anatomy-design.md` (cited as "spec §n").
Rollout order: `docs/superpowers/plans/2026-11-24-page-kit-rollout-order.md`, batch 7.

## 1. Intent

Move the last group of ordinary signed-in pages onto the page kit: the three
dashboards, Compliance, Meetings and the four portfolio (PM) pages. They are
where a manager looks first and where "time is always visible" is kept or
broken. Today Compliance and Meetings print statutory deadlines as dates, and
five hand-built versions of a figure row exist (dashboard `MetricStrip`,
Compliance's local `KpiCard`, apartment `MetricCard`, the PM reports'
`KpiCard`s, and Payments' `FinanceKpiRow`).

## 2. Goals, non-goals, anti-goals

Goals
- The 12 baseline lines for these pages leave `scripts/page-template-baseline.json`.
- Two new parts, built once: the key-figure band and the time-left chip.
- Every statutory deadline on these pages reads as time left, from the record's
  own clock, never a bare date.
- No failed read on these pages is drawn as zero, empty or "all clear".
- The dashboard's 320px skip in `apps/web/e2e/responsive-overflow.spec.ts` is deleted.

Non-goals
- **No change to `PageLayout`.** `template="canvas"` is already used by the
  document editor (`author-editor-client.tsx:186,221`) and the e-sign builder
  (`esign-builder.tsx:127,628`), whose PDF step needs the whole width. A page
  that wants two columns writes one grid class; the band is the first child.
- `StatuteChip` (owner, 2026-12-02). Citations stay where they are.
- A new `daysLeft` formatter. `formatTimeLeft`
  (`packages/shared/src/compliance/time-left.ts`) is already the shared rule.
- `contract` and `event` wording. Nothing in this batch needs it: the week
  agenda already groups by weekday with "Today", and the e-sign card's
  `timeLeftWords` is not statutory. Both stay as they are.
- Any change to deadline maths: `calculatePostingDeadline`, the clock in
  `packages/shared/src/compliance/scoring/clock.ts`, `meeting-calculator.ts`,
  `notice-window.ts`, `notice-warning.ts`, the compliance score.
- `FinanceKpiRow` (Payments, already moved) and the admin-shared `KpiCard`.
- Help article and screenshot refresh (owner: after all pages move).

Anti-goals
- A deadline graded differently on two pages, or a level and words that
  disagree (red pips beside "less than 1 hour left").
- A record already posted late that keeps counting "days overdue".
- A failed load that makes a page look calm.
- Changing the "Post notice" attestation wording (§718.112(2)(c)).
- A page that loses its h1 when its data fails to load.

## 3. Constraints

- `.claude/rules/design.md` "Page templates" and the owner's carried
  decisions: `border-edge-control` on fields; no Edit/Delete on list rows;
  tables about five columns; descriptions approved from screenshots;
  photograph each page with real rows at 1440, 1280, 768 and 375 before a PR;
  merge one PR at a time (adjacent baseline lines conflict).
- Perf budgets (`scripts/perf-check.ts`) cover `/dashboard`,
  `/pm/dashboard/communities` and Compliance. Compliance lazy-loads its
  first-run view and `NotApplicableDialog` to stay under budget; keep that.
- E2E strings: `demo-flows.spec.ts` (apartment `/quick actions/i`,
  `/compliance/i`), `meeting-create-spacebar.spec.ts` ("Meetings & Calendar",
  "Create Meeting"), `shell.spec.ts` (no "As of" stamp on the dashboard; three
  portfolio rows at 1440), `support-access.spec.ts` (greeting; it already
  proves identity with the "Olivia Owner" profile button, so that line is
  simply removed).
- Help-capture manifests pin DOM (`compliance-dashboard.json` clips
  `section[aria-label="Compliance summary"]`; `meeting-notices.json` selects
  `role=tablist[name="View"]`; `your-dashboard.json` selects headings and
  sections). Each PR greps `scripts/help-capture/manifests` for its routes and
  updates the selectors it breaks, as batch 2 did (#1554, #1557, #1559). No
  recapture.
- `packages/ui` does not depend on `@propertypro/shared`, so anything that
  calls `formatTimeLeft` lives in `apps/web`.
- Builders on sonnet; Compliance and Meetings reviewed on the most capable model.

## 4. Approaches considered

1. **Parts together with the main dashboard (chosen by the owner, 2026-12-02).**
2. Parts first, alone: parts approved without a page to judge them on.
3. Each page builds its own: more copies of what this batch unifies.

## 5. The two parts (PR 1)

### 5.1 Key-figure band (`KeyFigureBand`, `packages/ui/src/components/shared/key-figure-band.tsx`)

A row of headline figures (spec §11.1, §11.4), the first child of the page
body, so it is full width (no batch 7 page has a side panel). Each figure:
label, value in the display face at `3xl` (the same treatment as
`PanelGlance`, `side-panel.tsx:108-140`), an optional one-line meta, an
optional link. No box per figure; a double `--border-strong` rule under the
band. Two up on a phone, up to four by the `cq` box.

Per figure: loading (skeleton), value, or `unavailable` ("Couldn't load",
never 0). Today the dashboard omits the meetings figure when its read fails
(`quick-actions.ts`); it becomes "Couldn't load". When the read behind the
whole page fails, the page omits the band and its error carries the failure.

### 5.2 Time-left chip (`TimeLeft`, `apps/web/src/components/shared/time-left.tsx`)

The chip renders a deadline's **clock**, never a status:

| Input state | Shows | Pips |
|---|---|---|
| `open` with a deadline | "9 days left" (`formatTimeLeft`) + date | by level |
| `overdue` | "2 days overdue" + date | 4, danger |
| `met_late` | "Posted 3 days late", fixed; never counts on | none |
| `out_of_window` | "Owed now" (the existing word) | 4, danger |
| `met`, `no_clock`, `not_applicable`, no deadline | no chip; the page keeps its words | none |

- **Compliance rows pass `item.clock`** (`ChecklistClock`: `state`, `deadline`,
  `postedAt`, `basis`), the same field the shell's Next deadline reads
  (`lib/compliance/next-deadline.ts`). Never `item.status`: a record posted
  late keeps status `overdue` for 12 months (`clock.ts:205`).
- **Meeting notices** build the same shape from `meeting.deadlines` and
  `noticePostedAt` (open, overdue, or met late via `noticeShortfall`).
- **Level** comes from one helper beside `deadlineEscalation` in
  `lib/meetings/meeting-status.ts`: overdue or out of window is critical,
  otherwise `deadlineEscalation(deadline, now)`. The chip's `overdue`
  words and its level read the same `now`, so they cannot disagree. The
  dashboard's `tierOf` calls the same helper; its `?? 'aware'` fallback for
  board-action items stays for sorting only.
- **Basis** is a required prop (owner rule, spec §12): `statute`,
  `product_default` (HOA rows, §720) or `governing-docs` (hearing notices). It
  changes no wording in this batch; it is what will stop a future statute
  chip landing on a non-statute row.
- **Form:** four pips (calm 1, aware 2, urgent 3, critical 4; hidden from
  assistive tech), the words, then the date via `formatDeadlineStamp(iso,
  timeZone)`: the community's zone, never the viewer's. Colours: calm grey,
  aware info, urgent warning, critical danger; never coral. A short form for
  table cells with a full accessible name ("Due in 9 days, Wed Dec 3, urgent").
- `now` is passed in (no timers), as `NextDeadline` does. The shell's
  `NextDeadline` imports its pips from this file instead of drawing its own.

## 6. The pages

Six PRs. The owner approves PR 1's screenshots before it is pushed; PRs 2 to 6
start after PR 1 merges and can be built in parallel, merging one at a time. A
later change to a part is its own small PR.

### 6.1 PR 1: parts + condo/HOA dashboard (`/dashboard`)

- `PageLayout template="canvas"`, no panel. Header: "Dashboard" (visible),
  description = the status sentence headline (wording unchanged), status glyph
  from its level, "Upload document" (managers; must fit at 320px).
- The "Welcome, {firstName}" heading and date line go (spec §5.2).
- Band: open violations, open maintenance requests, upcoming meetings (30
  days) with the next meeting as its meta line; per audience as today.
- Sections, two columns where the box allows (`grid gap-5 cq-lg:grid-cols-2`):
  Needs attention (each row a `TimeLeft`; `AttentionItem` gains the row's
  clock), This week, Quick actions, Signatures waiting, Announcements,
  Compliance activity, then the website card and setup checklist as sections
  (they are not side-panel positions: `side-panel.tsx` allows only At a
  glance, Needs attention, Shortcuts, About). The sentence's body sits under
  the Needs attention title only when it says something the band does not.
- 320px: fix the "Upload document" bleed and the live card's preview iframe,
  then delete `SKIP_AT_320`'s `dashboard` entry.

### 6.2 PR 2: apartment dashboard + portfolio overview

- `/dashboard/apartment`: same frame and shared sections. Band: occupancy,
  lease expirations, revenue, maintenance (managers); maintenance only for
  others. Wrap in the same `ErrorBoundary` the condo page uses: there is no
  `error.tsx` under `(authenticated)`, so a metrics failure today reaches
  `app/error.tsx` above the shell and the sidebar disappears. A failed e-sign
  read shows "Couldn't load signatures" instead of hiding the card.
- `/dashboard/overview`: `list` template. Communities as rows (name, type,
  score as glyph + word, critical/urgent counts, Go to Dashboard), then
  activity and upcoming events as sections. The error path keeps the header
  and gets "Try again". Remove the root `p-6`.

### 6.3 PR 3: Compliance — statutory

- `canvas`, `records="table"`. The detail inspector stays in the body beside
  the queue (its `cq-xl` grid), not in a side panel.
- Band: readiness, posting windows within 7 days, overdue, needs board action.
- Deadline column: `TimeLeft` short form from `item.clock`. Today the column
  prints `toLocaleDateString` with no zone (`compliance-queue.tsx:30-34`): a
  deadline at 1:00 AM Eastern shows the previous day to a viewer on Pacific
  time. Detail panel: the full form.
- The error path renders inside the layout, keeping the h1.
- "Requirements are now in effect" (a hand-built tinted box) becomes an
  `AlertBanner` in the `banner` slot. The CAM/Board toggle shows the selected
  choice in ink, not coral.
- Delete `ComplianceChecklistItem` (the component, not the type): it is
  rendered only by its own test, and its `deadlineLabel` reads `status`, so it
  is the met-late bug waiting to be reused.

### 6.4 PR 4: Meetings + the three meeting routes — statutory

- `/communities/[id]/meetings`: `canvas`. Title and "Create Meeting" stay.
  Calendar / Schedule / Minutes keep the same `Tabs` component (as Documents'
  view switch does) in the toolbar, so `?view=` and the help manifests hold.
- **Fix:** when the meetings list fails, the owed-minutes count and the Next
  notice strip say they could not be checked, with "Try again"
  (`meetings-page-shell.tsx:114-118` turns the failure into 0 and null today).
- Notice strip, schedule notice column, minutes list: `TimeLeft`. The
  attestation dialog's words do not change.
- `/meetings/[id]`: `// page-template:exempt — redirects via redirectIntoCommunity`
  (the guard only recognises a literal `redirect(`, `verify-page-template.ts:106`).
  `/meetings`: redirect to `/select-community` instead of its hint.
  Minutes-author page: the same `focus` wrapper `author-pages.tsx:35-44`
  already gives `CreateAndRedirect`; no change to that shared component.

### 6.5 PR 5: portfolio communities + templates

- `/pm/dashboard/communities`: `list`, `records="table"`, 7 columns down to
  about 5 (screenshots decide what folds under the name). Run `pnpm perf:check`.
- `/pm/portfolio/templates`: `list`; templates as rows, the save form as a
  section, the plan-locked state (spec §5.7) instead of the inline upsell;
  native selects to the shared `Select`.

### 6.6 PR 6: portfolio reports + website

- `/pm/reports`: `canvas`. Selected report in the URL (`?report=`, default
  Maintenance, so the help manifest is unaffected). Each report: band, one
  full-width chart (existing recharts wrapper, last value labelled), table
  of about five columns.
- `/pm/website`: `canvas`, tabs unchanged; `PageBody` goes.

## 7. Shared files and order

| File | Owner PR | Others |
|---|---|---|
| `key-figure-band.tsx`, `time-left.tsx`, the level helper in `meeting-status.ts` | 1 | import only |
| `components/dashboard/*` | 1 | PR 2 imports |
| `website-live-card.tsx`, `look-preview-frame.tsx` | 1 | PR 6 imports |
| `compliance-activity-feed.tsx` | 3 | PR 1 imports |
| `not-applicable-dialog.tsx` | 6 | PR 3 imports |
| `scripts/page-template-baseline.json` | all | merge one at a time |

## 8. Proof

- Unit tests for `TimeLeft`: one case per row of the table in 5.2, including
  `met_late` not counting on (two `now` values, same words) and a passed
  deadline with stale `status` (level and words agree). Revert-check: point
  the chip back at `status` and the met-late case goes red.
- `KeyFigureBand`: `unavailable` never renders 0 (anti-vacuity probe).
- Revert-checks for the Meetings silent all-clear, the h1 on error
  (Compliance, Overview) and the apartment error boundary.
- Screenshots with real rows at 1440, 1280, 768, 375 (and 320 for the
  dashboard), including a met-late compliance row (seed or sandbox insert).
- Full `pnpm lint`, `pnpm typecheck`, `pnpm test` before each push;
  `pnpm perf:check` for PRs 1, 3 and 5.

## 9. Left to the builder

Exact `cq` widths for the two-column grid, canvas section icons, component
names inside feature folders, PM table columns (from screenshots), section
order on the dashboard (from screenshots).

## 10. My calls (for the owner to check)

1. No greeting on either dashboard.
2. Chip colours: calm grey, aware info, urgent warning, critical danger.
3. Citations stay where they are.
4. Meetings' views move into the toolbar on the same Tabs component.
5. PM reports' selected report goes into the URL.
6. `NextDeadline` uses the shared pips.
7. No contract/event wording in this batch.
8. Meetings gets no figure band; the Next notice strip leads.
9. A whole-page failure omits the band.
10. `/meetings` with no community goes to the community picker.
