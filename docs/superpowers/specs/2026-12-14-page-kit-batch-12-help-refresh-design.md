# Page kit batch 12: help content refresh

Status: draft for the owner, 2026-12-14. Nothing is edited or committed until the
owner approves this document and its plan
(`docs/superpowers/plans/2026-12-14-page-kit-batch-12-help-refresh.md`).

Parent: `2026-11-21-page-anatomy-design.md` (the rollout's final phase).
Evidence: `docs/superpowers/reports/2026-12-14-help-content-audit.md` (article-by-article
audit) and the capture run recorded in section 4.

## 1. Intent

The owner's words: "I want fresh screenshots/gifs and everything." Every help article
a manager or resident reads should describe the screen they see today, with pictures
taken from that screen. The redesign changed every page at once: titles paint in the
page header, filters sit in section toolbars, first-run states fold into the page,
list rows lost their Edit and Delete, and navigation is one sidebar in three forms
with no phone tab row and no top-bar More.

## 2. Scope (owner, 2026-11-21; reaffirmed 2026-12-02)

1. All 103 articles under `apps/web/src/content/help/{manager,resident}` (recounted
   2026-12-14: 103).
2. All 93 manifests under `scripts/help-capture/manifests` (303 stills, 0 clips), and
   every image they produce, re-captured from the redesigned app and indexed in
   `media-index.json`.
3. The example data the shots rely on: `scripts/config/demo-data.ts`,
   `scripts/fixtures/demo-data.json`, `scripts/help-capture/fixtures.ts`.

Out of scope: help-center and dialog code (batch 10), FAQ content, the `/mobile`
app, marketing pages, admin console.

## 3. What the measurement found

### 3.1 Articles (audit report, 103 articles)

| Verdict | Count |
|---|---|
| ok | 56 |
| wording (labels, places, small facts) | 25 |
| steps-wrong (a step describes a control or flow that changed) | 22 |
| screen-gone | 0 |

The cross-cutting changes behind most findings:

- **Navigation.** Both `getting-around` articles still describe phone tabs under the
  top bar with **More** at the right. Today: a full sidebar from 1280px, an icon rail
  from 768 to 1279px with **Open navigation** in the top bar, and a drawer below
  768px. The only **More** left is the trailing sidebar section that an Essentials
  root manager's slim nav gets (`nav-config.ts:690-731`). Several articles put items
  in the wrong sidebar group (Violations and ARC are under **Management**, not
  Admin; Move In/Out is beside Leases, not under it; a resident's item is
  **Violations**, not Report Violation).
- **Row actions moved to the record's page.** Announcements, violations, ARC and
  visitors describe row buttons that are now on the record page or in a row's
  "More actions" menu.
- **Late-posted records.** Four compliance articles say a record posted late shows
  "Overdue" for a year. The owner decided on 2026-12-08 that it reads **Posted
  late** and is recorded, not owed. The articles change to match; this is not a
  question.
- **Dashboards.** The status card, "Welcome" and "Recent Activity" are gone; the
  header sentence, the key-figure band and **Compliance activity** replaced them,
  and the setup checklist moved to the bottom.
- **Factual errors that predate the redesign:** "no sidebar link" for Emergency
  Alerts; no control to mark a requirement not applicable (there is **Doesn't apply
  to us**); residents "cannot comment" on their own maintenance request; units
  "cannot be edited or deleted".

### 3.2 Manifests and media

See section 4 for the capture run. In short: the shots that fail anchor on ids and
classes the redesign removed (`#roster-title`, `#insurance-summary-heading`,
`#storm-damage-heading`, `#reserve-transparency-heading`, `div.max-w-lg`,
`button[aria-label^="Violation #"]`, `table` on pages that no longer have one), on
buttons that moved into menus (e-sign **Clone**, visitors **Revoke**), or on crops
that now fall below the 900px viewport (the dashboard setup checklist).

Shots that *pass* still need a look: a capture that resolves its selectors can show
a skeleton, an empty state or the wrong control. Every new image is reviewed by eye.

Other gaps:
- **No clips exist.** The "GIF" frame exists (`MediaFrame` labels a looping clip
  "GIF") but only through an article's `heroMedia` frontmatter, which no article
  uses. See decision O1.
- **Ten articles have no manifest.** Five have numbered steps and no pictures
  (website editor: edit words and photos, publish, urgent notice, design, domain).
- **Date fills rot.** Six manifests type fixed dates (`2026-09-10` … `2026-11-30`);
  the hearing and meeting-notice warnings they illustrate depend on the date being a
  few days ahead of capture day.
- **Join a community can never capture**: public search hides `isDemo`
  communities and every seeded community is a demo (`community-search-service.ts:52`).
- **`scripts/fixtures/demo-data.json` is stale and unread**: no code reads it, and it
  lacks the three root managers and Fran Founding that `demo-data.ts` has. See O2.
- Four shots were never captured (`doc-cats-apt`, `em-r`, `bal-clear`, `pay-form`);
  `FIRST-RUN.md` gives the reasons, which still hold.

## 4. Capture run, 2026-12-14

Against the worktree sandbox (`agent:live:web`, demo seed + `help:capture:fixtures`
+ `demo:enable-gates`), `pnpm help:capture --all`, 1440x900.

**210 of 303 shots captured; 93 failed, in 43 of the 93 manifests.** Five of the 93
were expected (`tp-public`, `doc-cats-apt`, `em-r`, `bal-clear`, `pay-form`; see D12),
so 88 are real. By Playwright step: 62 waited for a selector that never appeared, 17
clicked one that was not there, 8 and 2 could not measure or scroll to a target, and 4
cropped outside the viewport.

| Manifest | Failed | Cause (from the audit and the log) |
|---|---|---|
| manager/leases/renewing-a-lease | 9 of 9 | `#roster-title` removed |
| manager/leases/adding-a-lease | 8 | `#roster-title` removed |
| manager/leases/editing-a-lease, lease-statuses, move-out-and-holdovers, recording-a-renewal, unit-offline | 2 each | roster anchor; tiles and list header gone |
| manager/leases/expiry-alert-windows, managing-leases, transferring-units | 1 each | as above |
| manager/violations/review-violations | 5 of 5 | rows are links now; **New violation** is a link; hearing is date-and-time |
| resident/getting-started/join-community | 4 of 4 | search hides demo communities (3); switcher name now "Switch community, current: …" (1) |
| resident/esign/sign-document | 4 of 4 | "Signing as" lost its colon; sticky bar is a `<footer>` |
| manager/building/insurance-hub | 3 | heading ids removed |
| manager/payments/create-assessment | 3 | card role, "Late fee" case, dialog wrapper |
| manager/pm/onboard-community | 3 | add flow controls renamed (to confirm while fixing) |
| manager/residents/invite-residents | 3 | `Resend invitation` label and add form changed |
| manager/violations/arc-review | 3 of 3 | no table, no **Review** button; a slide-over |
| manager/esign/esign-template, send-for-signature | 2 each | **Clone** moved into the More menu |
| manager/getting-started/your-dashboard | 2 | checklist moved below the fold; sign-in card gone |
| manager/residents/units | 2 | no `<table>`; add flow changed |
| resident/announcements/read-announcements | 2 of 2 | no **View details**, no per-row Pinned |
| resident/building/insurance | 2 | heading ids removed |
| resident/payments/balance, pay-dues | 2 each | one each expected (D12); "Late fee"/"Paid on" case; wrappers |
| resident/violations/report-violation, review-violations | 2 each | **Submit report**; rows are links |
| 15 more manifests | 1 each | visitors **Revoke** in a row menu; reserves and storm heading ids (manager and resident); `cp-upload` dialog; meeting upload panel; `mt-save`; `tia-card`; `au-export` (**Download CSV**); `mt-detail` (managers only); `vn-notice`; plus `tp-public`, `doc-cats-apt`, `em-r` (expected) |

**Of the 210 that captured, 170 are right as they stand and 40 are not** (every image
looked at against its step; the audit report's appendix lists each):

| Problem | Count | Examples |
|---|---|---|
| Crop cuts off the control or is a sliver | 23 | `rp-export` is 200x24 px; `acc-pw` cuts New Password; `el-results` misses **Certify Results**; `tp-ack` clips the checkbox text |
| The step's words no longer match the image | 9 | **Log Package** / **Awaiting pickup**; "Unit ID" is a Unit picker; "Report Violation" is **Violations** |
| Wrong target or wrong state | 5 | `dash-m` crops the figures, not the header sentence; lease shots taken before the step that changes the row (`unit-offline/step-5`, `recording-a-renewal/step-1`) |
| Empty or still loading | 3 | `org-unlinked` skeleton rows; `gap-over` has nothing overdue; `pay-hist` has no payments |

So the honest starting point is **170 usable of 303**, not 210.

Two causes run through the 40 besides stale selectors:
- **Lease shots change data.** The lease manifests click through real flows (take a
  unit offline, send an offer), so a shot's state depends on which shots ran before it
  in the same sandbox. The lease captures need a reset sandbox and a fixed order, and
  a shot that shows a result must perform its own preceding steps.
- **Missing example rows.** Nothing overdue (`gap-over`), no open deposit for a
  transfer (`transferring-units/step-6`), no payment history (`pay-hist`), no
  notifications (`ntf-center`), no audit event with old and new values (`au-meta`).
  The capture fixtures add these.

Also seen: the transparency settings shot shows a `localhost:3101` address
(`tp-settings`), and the key-figure numerals draw a stray dot above "4" (`dash-m`).
The second is an app rendering bug to look at separately, not a help fix.

## 5. Decision ledger

Normative for builders: a builder who disagrees files a finding instead of stopping.
**(owner)** marks the owner's decisions; the rest are ours, with the cost if wrong.

- **D1. One PR per help area, six PRs** (plan section 2). Each PR carries its
  articles, their manifests and their regenerated images together, so a reviewer
  sees words and pictures side by side. Cost if wrong: more merges of
  `media-index.json` (sorted keys; areas are contiguous blocks, so conflicts are
  rare and mechanical).
- **D2. Tooling first.** PR 1 adds what every later PR needs: relative date fills,
  the join-community fixture, the shot-level viewport, and the getting-started
  articles (navigation is shared by every area). Cost if wrong: PR 1 is the long pole.
- **D3. Relative dates in fills.** `fill` values may contain `{date:+N}` (and
  `{datetime:+N@HH:MM}`), resolved at capture time against the capture day, so a
  14-day or 48-hour warning shows the same way whenever the shots are retaken.
  Cost if wrong: a few lines in `capture.ts` and a unit test.
- **D4. A non-demo community for Join a community.** `fixtures.ts` adds one local-only
  condominium with `isDemo: false` and an invented name, so search finds it. It is a
  condo, because an apartment shows a fixed "Tenant" line where the article describes
  the Owner/Tenant choice. `fixtures.ts` already refuses any non-loopback database.
  Cost if wrong: one extra row in sandboxes.
- **D5. Selectors use roles and visible labels**, per `AUTHORING.md`; no class
  selectors and no ids unless the component sets one for this purpose. Where a page
  has no accessible name to anchor on, the builder adds an `aria-label` to the
  section in the component (one-line change, in the same PR) rather than a class
  selector. Cost if wrong: small component diffs in content PRs.
- **D6. Every shot keeps its step callout** (outline + number). A shot whose control
  moved is re-aimed at where the control is now, not dropped.
- **D7. Highlight crops stay inside 1440x900.** A target below the fold is scrolled to
  (`scrollTo`) before the crop, not captured at a taller viewport.
- **D8. Articles describe what a reader sees at 1440 and say what differs on a phone**
  in one sentence where it matters (the drawer, the sideways-scrolling filter row).
- **D9. Spelling and words follow the app**: "Canceled", the status words of the
  feature's status map, "Posted late", the sidebar labels in `nav-config.ts`.
- **D10. `updatedAt` moves to the PR's date** on every article whose text changes; an
  article whose only change is new pictures keeps its date.
- **D11. Manifest-less articles with steps get manifests** (the five website-editor
  articles). The five without steps stay text-only.
- **D12. The four never-captured shots stay uncaptured**, for the reasons in
  `FIRST-RUN.md` (they would need SMS on, live Stripe, or a persona that does not
  exist). `FIRST-RUN.md` is rewritten to describe this run.
- **D14. Example rows come from `help:capture:fixtures`, never from the demo seed.**
  `seed-demo.ts` also feeds the production demo reset, so rows that exist only for
  pictures (an overdue record, an open deposit, payment history, notifications, an
  audit change, the non-demo join community) go into `scripts/help-capture/fixtures.ts`,
  which refuses any non-loopback database. `demo-data.ts` changes only if a shot needs a
  persona or community that does not exist (none found so far). Cost if wrong: none to
  production.
- **D15. A shot that shows a result performs its own steps.** Lease and other flows
  that change data are captured in a reset sandbox, in manifest order, and a "result"
  shot repeats the actions that lead to it rather than relying on an earlier shot.
- **D16. No shot shows a `localhost` address.** Where a page prints its own URL, the
  crop leaves it out.
- **D13. `HELP_RENDER_VERSION` is not bumped**: content changes change the content
  hash, which is in the cache key. Bump it only if a PR changes component markup.

## 6. Owner questions

- **O1. GIFs.** No clip exists today, and steps can only show stills. Options:
  1. *(recommended)* A short looping clip at the top of each of the 17 featured
     guides (`featured: true`), using the existing `heroMedia` frontmatter. No app
     code changes; `capture.ts` already records clips (≤ 8 s, ≤ 1.5 MB). PR 1
     measures one clip's size before the others are made.
  2. Clips inside steps as well. Needs `Step`/`Figure` to resolve clips and the
     capture to index them (small app change plus a `HELP_RENDER_VERSION` bump).
  3. Stills only.
- **O2. `scripts/fixtures/demo-data.json`.** Nothing reads it and it has drifted.
  *(recommended)* delete it; or regenerate it from `demo-data.ts`.
- **O3. Phone pictures.** Every shot is taken at 1440 wide, but residents mostly use
  phones. *(recommended)* Add phone-width shots (375x812) where the phone screen
  differs in a way the steps depend on: both `getting-around` articles (the drawer)
  and the resident articles whose main action sits in a phone-only place. Or: phone
  shots for every resident article; or desktop only.

## 7. Done means

- `pnpm help:capture --all` against a fresh sandbox reports 0 failures, apart from
  the four shots in D12.
- Every image was looked at, at 1x, and shows the control its step names.
- `pnpm guard:help-content` passes with no uncaptured-shot warnings beyond D12.
- Every article's steps were checked against the screen, not only against the code.
- `scripts/config/demo-data.ts` and the capture fixtures produce every row the
  shots show; O2 is done.
- Each PR merged on the owner's go-ahead with every check green on its exact head.
