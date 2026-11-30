# Page kit rollout: design-system review

Date: 2026-11-29. Reviewed at `4b9d2d8fa` (main). The findings describe that commit.

**Fixed since, in the follow-up change:** P1 1, 2, 3, 6, 7, 12 and 15, plus these P2 items:
the Directory's hidden balances, ARC filter counts, the Notifications and Visitors empty
filters, the E-Sign library, the document editor's save mark (and the loop behind it, which
re-saved an open draft every five seconds), and a violation that fails to load. Gate
check-in now warns when the denied list could not be checked; it still lets the check-in
through, which is a product decision left open.

**Fixed in the shared-parts change (2026-11-30):** P1 4, 10, 11 and 13, and P1 14 except the
shell's `role="list"` (batch 6); `SectionHeader` wrapping, `SectionError`'s icon and leading
word, `StepStrip`'s ink mark, and the Board and Insurance place marks. Also found while
scanning those pages and fixed: the unnamed ledger entry-type select, and the assessment
card's Edit button nested inside the card's button.

Scope: the pilot and batches 1–5 (Packages, Visitors, Emergency Alerts, Announcements,
Notifications, Directory, Audit Trail, Violations, ARC, Community Board, Contracts,
Leases, Move In/Out, Operations, both imports, Documents, E-Sign, Payments, Reserves,
Storm Damage, Insurance). Judged against `.claude/rules/design.md`, `DESIGN.md`, and
`docs/superpowers/specs/2026-11-21-page-anatomy-design.md`, with the owner's later
decisions taking precedence.

How it was checked:

- Ten design guards run: all pass.
- 57 screens photographed at 1440 and 375 wide in a local sandbox with real rows, with an
  automated accessibility scan on each. Nothing was checked on the live site.
- Three code reviews. Their P1 findings and the P2s listed here as "code" were re-read in
  the source. Lower findings marked "reviewer" were not re-checked.
- The worst behaviours were reproduced in a browser by forcing API failures and using
  only the keyboard. These are marked "reproduced".

Not checked: performance, Safari, tablet widths, sheets and dialogs other than those
named, plan-locked and lapsed states, the admin console.

## Verdict

The frame is aligned. Every moved page has the same header, title face, place mark,
width, radius and section box, with no horizontal page overflow and no unresolved colour.

What sits inside the frame is only partly aligned. The rollout moved pages into the
frame and, by its own rule ("each page keeps what it can do today"), carried the old
contents across. The guards check the frame, so they cannot see the rest. Most defects
below predate the rollout; those the kit introduced are marked "new".

## P1: a person is misled or blocked

| # | Finding | Where | Evidence |
|---|---|---|---|
| 1 | A failed load of money data reads as good news: "No delinquent units. All units are current", $0 billed and overdue, "No payments received yet", "No ledger entries found" | `finance/delinquency-table.tsx:31,174`, `finance-kpi-row.tsx:68-102`, `ledger-table.tsx:158,235`, `recent-payments.tsx:30,46` | reproduced |
| 2 | A failed load of the Denied list reads "No denied-entry records yet", at a gate | `visitors/DeniedVisitorsTab.tsx:163-168` | reproduced |
| 3 | Emergency alert: when saving the alert fails, "Next: Confirm" does nothing and says nothing | `emergency/BroadcastComposer.tsx:253-263`; the error only renders in the next step, `:732` | reproduced |
| 4 | Emergency alert: focus drops to the page on every step, including the 10-second undo, so a keyboard user must hunt for the only way to stop it | `BroadcastComposer.tsx:759-789` | reproduced (step change); code (undo) |
| 5 | The payment window is not a dialog: no role or name, Tab reaches the page behind it, Escape does nothing, the close button has no name, and the dim stops short of the top of the screen. Create and Edit Assessment are built the same way, with labels not tied to their fields | `finance/payment-dialog.tsx:87`, `assessment-manager.tsx:406,598`. Online payments are switched off per community by default | reproduced |
| 6 | Package log: choosing "Other" for the carrier removes the box after one letter and saves that letter | `packages/PackageLogForm.tsx:141-148` | reproduced |
| 7 | Work orders and reservations ask staff for a database "Unit ID", not a unit number, so work can land on the wrong unit | `operations/WorkOrderCreateSheet.tsx:114`, `ReservationCreateSheet.tsx:162` | code |
| 8 | Elections (held for attorney review): pressing Enter on "View Details" closes the card, so a keyboard user cannot open an election | `board/board-elections-panel.tsx:222-234` | reproduced |
| 9 | Elections: a failed ballot's error is drawn behind the open confirmation | `elections/election-vote-form.tsx:75,118` | code |
| 10 | **New.** On a phone the status overlaps the page title (Violation detail, 16px). Any detail page with a long word and two statuses can do it | `shared/page-header.tsx:78-92` (the row cannot wrap) | reproduced |
| 11 | On a phone the E-Sign template's PDF escapes its frame and is cut off on both sides | `esign/templates/[id]/template-detail-client.tsx` | photographed |
| 12 | Documents: after a failed load, the error sits above a skeleton that never ends | `documents/document-library.tsx:296-311` (`settled` needs success; #1478) | reproduced |
| 13 | Signing-request page: explanations and roles at 2.37:1 contrast (4.5:1 required). Same disabled-text colour on the ARC denial rule text and violation guidance | `esign/submission-detail.tsx` (9 places), `violations/ArcDecisionForm.tsx:138,159`, `ArcSubmissionForm.tsx:234,246,258`, `ViolationStatusTransition.tsx:298` | measured |
| 14 | Automated scan failures rated critical: tabs that point at no panel (Documents, E-Sign, Payments), an unnamed status select (Storm Damage), and (shell, batch 6) `role="list"` with no list items on every desktop page | `esign-page-shell.tsx:119`, `AdminPaymentsTabs.tsx:88`, `document-library.tsx:514`, `storm-damage-section.tsx:99` | measured |
| 15 | Silent failures on other actions, because the app has no global error handler: package pickup, denied-list edits, revoke pass, move-in steps, e-sign cancel, reminder and archive | `PackagePickupDialog.tsx:34`, `DeniedVisitorsTab.tsx`, `ChecklistDetailView.tsx:172`, `submission-detail.tsx:106-135`, `template-detail-client.tsx:201` | code |

## P2: departs from the design system

### Systemic

- **Status has no single source.** `STATUS_CONFIG` calls itself the single source, but the
  moved pages carry about 20 private status-to-glyph tables, and about 35 status pills remain.
  Results a user can see:
  - Expired: red solid on Contracts, Insurance and E-Sign; orange ring on Visitors.
  - Submitted: orange "needs attention" on ARC; grey "not started" on Operations and Storm.
  - Open: half-filled on polls and elections; grey on Operations.
  - Archived: green check on Storm Damage; grey on E-Sign templates.
  - Closed: green check on polls and elections; a neutral badge in the election dialog and
    forum thread.
  - Canceled: grey on Emergency and Elections; "Cancelled" on Operations, Leases and E-Sign.
  - Still pills: Directory, Leases, Documents, Assessments, package and denied-list columns,
    Reserves, the ARC slide-over, the election dialog, the delivery report.
  - Emergency delivery report prints raw words, and "sent" is coral, which reads as an error.
- **Errors have two devices and the rules require both.** `design.md` says AlertBanner;
  the kit says SectionError. The moved pages use AlertBanner 76 times and SectionError 24.
  SectionError is colour only: no icon, no leading word (spec §13).
- **Confirmation has three devices.** Kit dialogs, native browser `confirm()` in eight files,
  and hand-built overlays in three. Spec §8 asks for one.
- **Record titles have two colours.** Coral links on Emergency, Announcements, Violations,
  Contracts and Directory; ink on ARC, Forum, Operations, Documents and E-Sign. Coral is
  reserved for actions and links, so pick one rule.
- **Section headings have four looks** at 1440: 20.3/600 (the kit), 18/600 (Directory,
  Documents, resident ARC), 18/500 (Audit Trail, signing request), 22.5/600 (Emergency form).
- **Progress steps have three looks:** `StepStrip` (imports), `builder-stepper` (E-Sign),
  arrows (Emergency). `StepStrip` marks the current step in coral; spec says ink.
- **Hand-built boxes** fell from 348 to 279 lines app-wide, with about 205 in the moved
  pages. Worst: E-Sign builder (12px radius), election dialogs (20px), Emergency delivery
  report (boxes in a section), resident payment tiles (red and amber tints, no icon, two
  tiles showing the same number).
- **Icons.** Two headers disagree with the sidebar: Board (ballot vs speech bubbles) and
  Insurance (umbrella vs shield, and the shield is Compliance's). In the sidebar, one icon
  serves several things: Documents, Leases and Contracts; Visitors and Directory; ARC and
  Move In/Out.
- **Form fields.** #1562 missed the Violations report form, review filters and unit picker,
  the ARC decision form, and the whole Emergency composer: still `border-edge-strong`.
- **Denied and plan-gated redirects are silent.** 71 redirects send the main dashboard a
  reason and it reads none of them (the community picker and portfolio pages do read it). Two spellings: `feature-not-available` and `feature-unavailable`.

### New with the kit

- **`SectionHeader` inside a bare `Section` is inset 16px** while the text under it starts at
  the page edge (Master Policy, Wind Mitigation). On Assessments it lines up with the card
  text, so this is minor.
- **`SectionHeader` cannot wrap**: at 375 the Assessments description becomes a five-line
  column beside the button.
- **The page-template guard passes a page when one of its views is moved.** Visitors is
  counted done, but residents still get the old "My Visitors" page.
- **"Continue setup" sits in two places**: above the header on Directory, under the tabs
  on Documents. Spec: one slot, above the header.

### Phones

- Records start far down: Documents 1217px, Violations 990px on an 812px screen, because
  filters wrap into many rows. The spec wants one sideways-scrolling row; the component
  wraps on purpose for keyboard access. This needs a decision.
- Titles truncate to a few letters beside a short status: "Landsca…", "Annual Me…",
  "Board Minut…".
- The Packages table is 753px in a 341px box, so "Mark Picked Up" is off screen. Visitors
  pins that column; Packages does not. Leases hides the lease end date.

### Page by page

- Emergency form: hand-built controls throughout, raw severity words, no required marks.
- Documents: an owner sees the manager's columns and figures ("21 statutory records ·
  18 covered", "Missing", "Not linked"). Spec §5.8 says residents get none of these.
- ARC: counts go to 0 once a filter is picked (`ArcSubmissionsTab.tsx:74-85`). Nothing
  confirms a submitted request (`?submitted=1` is never read). Deny is one click.
- Operations "All": "Load more" replaces the list (`operations-hub.tsx:692`).
- Violations: notes written with a notice or hearing show as "Resolution notes"; any load
  error shows as "not found".
- Visitors: an empty "Today" offers "Register first visitor" even when visitors exist.
- Documents editor: the pill always says "Not saved yet"; it watches a save never called.
- E-Sign builder: a failed library load says "Nothing in your library yet".
- Payment return page: "Invalid return URL. No payment intent ID found."
- E-Sign and the poll page show two filled buttons in one region; the poll's is per-card,
  so arguably separate regions.
- Reserves says nearly the same disclaimer three times on one card.
- Tables: E-Sign is `text-sm`; cells override to `text-sm` on ledger, delinquency and
  documents (reviewer).

## P3: polish (reviewer unless noted)

Mixed Title Case and sentence case on buttons and headings; `11/29/2026` and browser-locale
dates beside "Nov 29, 2026" (code); "1 days", "1 fields"; database ids shown ("Lease #1",
"Unit ID n", "document IDs 12, 14"); developer sentences on missing-parameter pages;
skeletons that do not match the page; in-progress teal and done green are close at 16px.

## The rules themselves need fixing first

- `DESIGN.md` still says "Page titles are not painted" and that Fraunces was removed.
- `DESIGN.md` gives table rows as 40px; `design.md` says about 43px at `text-base`.
- `design.md` requires AlertBanner, `getStatusConfig` and `EmptyState` in "State Handling"
  and Colors, and SectionError, StatusGlyph and SectionFirstRun in "Page templates".
- Spec §0 (the six rules) was to open both files and does not.
- Spec §16 planned guards for hand-built boxes, icons and panel copy. None exists.

## Suggested order

1. False "all clear" and silent failures (P1 1–3, 6, 7, 12, 15).
2. Dialog and keyboard (P1 4, 5, 8, 9, 14), contrast (13).
3. Kit fixes, one change each, every page benefits: header wrap (10), SectionHeader wrap
   and indent, SectionError icon, StepStrip ink.
4. One shared status-to-glyph table; migrate pages to it.
5. Correct the two rule files, then add the missing guards.
6. Then batch 6, so it does not repeat the pattern.

Avoid overlap: branch `page-kit/b5-cleanup` already changes `payment-portal.tsx` and
`recent-payments.tsx` (loading, failed download, row keys). It does not make the payment
window a dialog or fix the false empty states.
