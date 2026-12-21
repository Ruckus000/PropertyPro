# Help content audit against the redesigned app (2026-12-14)

Read-only audit of every article under `apps/web/src/content/help/{manager,resident}` (103) and every manifest under `scripts/help-capture/manifests` (93), checked against the source on `main` at `a64e13885`. Five reviewers, one per group. Each finding cites file:line; claims were not all re-verified by hand, so treat each as a lead to confirm while editing. "Clip" in these notes means a shot's `clipTo` crop: no manifest contains a clip (all 303 shots are stills).


<!-- group A -->

## Group A help audit (leases, apartment, resident/apartment, residents)

Audited 2026-12-14 against worktree source. Paths below are relative to `apps/web/src` unless noted. Manifests are under `scripts/help-capture/manifests/`.

### Cross-cutting facts (verified, referenced by several articles)

- Leases page = `app/(authenticated)/dashboard/leases/page.tsx` -> `components/leases/roster/LeaseRosterPage.tsx`. There is **no list header and no tiles**. Layout: `PageHeader` (title "Leases", `LeaseRosterPage.tsx:326-338`) with **New lease** as the header action (hidden on first run, where the section shows **Add the first lease**, `:362-376`); a `SectionToolbar` with `QuickFilterTabs` (`aria-label="Filter units"`, tone ink, `:401-411`): **All units**, **Renewals due within N days**, **Vacant and moving out**, **Month-to-month**, each with a count badge (`:198-210`); a figures strip `dl[aria-label="Unit figures"]` (`:381-392`): Vacant, Average days empty, Pre-leased, Moving out, Offline, Renewals with no offer; below the toolbar a row with the search box ("Search unit, resident or email"), **Unit / Lease end** sort buttons, **Past leases (N)** (or **Back to all units**) and the **Expiry alerts: 30, 60, 90 days** dropdown (`:413-455`). Side panel (`panel` prop `:304-336`): occupancy glance ("93.2% occupied", "Occupied N of M units") and, if holdovers exist, an attention block "N leases have run past the end date..." with **Show renewals due**.
- The visible list heading no longer exists. `TITLES[filter]` is only the `aria-label` of the `Section` (`:378`); a `SectionHeader` is drawn only for Past leases (`:379`). **No element has id `roster-title` anywhere in `apps/web/src`** (grep empty), so every manifest selector that uses `#roster-title` or `section[aria-labelledby="roster-title"]` is dead.
- Unit panel (`UnitPanel.tsx`) is still a right-side slide-over (`components/shared/slide-over-panel.tsx:46`, `side="right"`), title `Unit N`, buttons/sections as the articles describe (verified `UnitPanel.tsx:146-182, 228-358`). All lease dialogs keep their titles/labels/ids (verified against `dialogs/*.tsx`). The articles' dialog-level text is correct; the damage is the page-level text and manifest selectors.
- Sidebar: `components/layout/nav-config.ts:390-396` - "Management" group holds Leases, Move In/Out, Packages, Visitors (siblings); "Admin" group holds Directory. No "More" tier is shown to users.
- `grep -i "cancelled|more menu|top bar|side panel|tabs under"` over all 20 articles: no hits (only "sidebar" mentions, all fine except move-in-out.mdx:17).

---

### manager/leases/adding-a-lease
Verdict: steps-wrong

- L25 "**New lease** is in the list header, next to **Expiry alerts**." Code: **New lease** is the page header's action, top right (`LeaseRosterPage.tsx:326-338`). **Expiry alerts** is in the row under the filter tabs (`:413-455`), not beside it. On a community with no leases the header button is absent and the section shows **Add the first lease** (`:362-376`). Fix: "**New lease** is at the top right of the page header (on a new community, select **Add the first lease** in the page body)."
- L65 "listed when you select the **Vacant** tile, in the **Moving out** group." Code: filter tab is **Vacant and moving out** (`:208`); groups Vacant / Moving out / Offline unchanged (`lib/leases/roster-model.ts:415-417`). Fix: "select **Vacant and moving out**".
- L25 "a vacant unit's row ends with **New lease**" OK (Renewal column action, `RosterTable.tsx:255-265`, label `roster-model.ts:478`). L25/L53 unit-panel buttons **New lease** / **Pre-lease this unit** OK (`UnitPanel.tsx:149,168`). L71 **Expiry alerts** menu with **Lease settings** / **Allow household members on leases** OK (`AlertWindowsMenu.tsx:89-107`). Dialog fields, toast "Lease created for Unit N." verified in `LeaseFormDialog.tsx`/`form-kit.tsx`.

#### Manifest
- Every shot (step-1..step-8) that opens the dialog clicks `section[aria-labelledby="roster-title"] > div:first-child button:text-is("New lease")` - `roster-title` is gone, and the button is now in `[data-page-header]`. All 7 dialog shots would time out. Replace with `role=button[name="New lease"] >> nth=0` (as packages.json does for its header button).
- step-1 `clipTo: section[aria-labelledby="roster-title"] > div:first-child` - dead. Clip `[data-page-header]` (it holds the button) or the toolbar row.
- step-2 `clipTo: div.space-y-2:has(> label[for="lf-unit"])`, step-7 `div.space-y-2:has(> label[for="lf-notice-days"])` - class-based wrapper; check it still matches `Field` in `dialogs/form-kit.tsx` (dialogs not redesigned, so probably fine, but fragile).
- ids `#lf-residents`, `#lf-rent`, `#lf-zero`, `#lf-deposit`, `#lf-held`, `#lf-depository`, `#lf-notice-days`, `#lf-notes`, `input[name="lf-term"]` (generated as `${idPrefix}-term`, `form-kit.tsx:525`), `#lf-residents-list` (`form-kit.tsx:635`) all exist.
- `waitFor [aria-label="Filter units"]` OK.

### manager/leases/deposit-notice
Verdict: ok

- No page-level claims to fix. Unit-panel text "**Deposit (§83.49)**", **Amount / How it is held / Written notice**, "Deposit notice is due by / was due by", **Deposit** in three places, dialog options verified (`UnitPanel.tsx:136-142,277-358`, `DepositDialog.tsx`).

#### Manifest
- step-1 fills `#dp-received = '2026-09-10'`: the 30-day notice date (2026-10-10) is now past, so the panel will show "Deposit notice **was due by**" (amber) rather than "is due by". The article text covers both, so not wrong, but the screenshot will show the late branch. step-3/4 `#dp-u-sent = '2026-09-15'` is within 30 days of receipt, fine. Consider computing dates relative to today.
- All selectors (`button[aria-label="Open Unit 103"]`, `h2:text-is("Unit 103")`, `#dp-*`, `input[name="dp-task"][value="update"]`, `h3:text-is("Deposit (§83.49)")`) verified.

### manager/leases/editing-a-lease
Verdict: ok

- All steps verified: **Edit lease** button (`UnitPanel.tsx:180`), toast "Lease for Unit N updated." (`LeaseFormDialog.tsx:491`), stale banner "This lease changed since you opened it." + **Reload** (`:515-520`), "Rent is not recorded for this lease. Edit the lease to add it." (`UnitPanel.tsx:120`).

#### Manifest
- No suspect selectors. `tr:has(button[aria-label="Open Unit 104"])` is valid (roster rows are `<tr>`, `RosterTable.tsx:207,216-218`).

### manager/leases/ending-a-lease-early
Verdict: ok

- Text verified: **End early** between **Resident gave notice** and **Transfer to another unit** (`UnitPanel.tsx:176-178`), dialog titles/labels/toast (`MoveOutDialog.tsx:132,152-160`), **Cancel early end** (`UnitPanel.tsx:171`).

#### Manifest
- step-3/step-4 `fill #mo-move-out = '2026-10-31'`: a date in the past relative to 2026-12-14. `MoveOutDialog.tsx:199-200` then shows "In the past. The lease closes now and the unit shows as vacant from ...", and step-4 would not show the unit as **Ending** / **Ending early** as the article's step 4 describes. The article depends on a future last day. Use a date computed from today (e.g. end of next month) or one within the seeded lease term.

### manager/leases/expiry-alert-windows
Verdict: steps-wrong

- L24 "It is in the list header, between **Past leases** and **New lease**". Code: it is the last control in the row under the filter tabs, after the **Unit / Lease end** sort and **Past leases (N)** (`LeaseRosterPage.tsx:413-455`); **New lease** is in the page header, not adjacent. Fix: "It is in the row under the filter tabs, at the right, after **Past leases**."
- L32 "The **Renewals due** tile changes to **Ending within** the new widest window". Code: the filter tab label becomes "Renewals due within N days" (`:207`). Fix: "The **Renewals due within** tab changes to the new widest window".
- L18, L53 "Renewals due" / "Expiring" wording otherwise fine. Menu text, presets, "Only the root manager can change this.", toasts verified (`AlertWindowsMenu.tsx`).

#### Manifest
- step-1 `clipTo: section[aria-labelledby="roster-title"] > div:first-child` - dead; clip the toolbar row instead (e.g. the container of `button:has-text("Expiry alerts:")`).
- `button:has-text("Expiry alerts:")`, `[role="menu"]`, `[role="menuitemradio"]:has-text("60, 90, 120 days")`, `[aria-label="Filter units"]` OK.

### manager/leases/lease-statuses
Verdict: steps-wrong

The article is built around four tiles. They are now filter tabs plus a figures strip plus a side-panel glance.
- Frontmatter title "Unit statuses, tiles and next steps" and L20 heading "Filter the list with a tile": no tiles. Also `components/leases/roster/help-slugs.ts` comment "Tiles, statuses..." (cosmetic).
- L24 "Select **All units**, **Renewals due**, **Vacant** or **Month-to-month**. The selected tile gets a coloured bar along its bottom edge". Code: tabs "All units", "Renewals due within N days", "Vacant and moving out", "Month-to-month", with count badges; selected = grey fill + semibold (`quick-filter-tabs.tsx` ACTIVE_INK), no bar (`LeaseRosterPage.tsx:198-210`).
- L28 "Selecting the selected tile again, or selecting **All units**" - still true (`:407`).
- L34 "The line below it shows ... **24 occupied · 92.3% occupancy** ... the tile adds **· 2 offline**". Code: side-panel glance "92.3% occupied" with "Occupied 24 of 26 units" (`:304-320`; denominator excludes offline), and an **Offline** figure in the strip (`:214`).
- L35 "The line below says **Ending within 90 days · 3 without an offer**. ... A red line, such as **1 past end date**". Code: tab label "Renewals due within 90 days"; figure **Renewals with no offer** (`:215`); holdovers appear as the side-panel attention block "N leases have run past the end date with no renewal or move-out." + **Show renewals due** (`:322-336`).
- L36 "The line below shows **Avg. N days empty** ... how many are pre-leased, moving out or offline. Selecting it shows **Vacant and moving out**, in three groups". Code: figures **Vacant**, **Average days empty**, **Pre-leased**, **Moving out**, **Offline** (`:211-216`); filter tab label is already "Vacant and moving out"; groups verified (`roster-model.ts:415-417`).
- L37 Month-to-month count: now a tab count. L43-L85 (statuses, Lease end colours, Renewal column labels) verified against `LeaseStatus.tsx`, `RosterTable.tsx:53-110`, `ACTION_LABEL`: OK.
- Suggested rewrite: retitle "Unit statuses, filters and next steps"; "Filter the list" using the tabs under the page header; move the occupancy/overdue/empty-days facts into a "Figures on the page" paragraph naming the strip and the side-panel glance.

#### Manifest
- step-1/step-2 `waitFor #roster-title:text-is("Renewals due")` and `#roster-title:text-is("All units")` - dead, both shots will time out. Wait on `[aria-label="Filter units"] button[aria-pressed="true"]` with text instead.
- `clipTo [aria-label="Filter units"]` OK; the group div wraps only the tabs, so the clip will not include the figures/occupancy the article describes (clip the Section or add a second shot).

### manager/leases/managing-leases
Verdict: steps-wrong

- L29 "The four tiles at the top are also filters: ... The list heading changes to match, for example **Renewals due** or **Vacant and moving out**." No tiles; no visible list heading (`:378` aria-label only). Fix: "The filter tabs under the page header ... **All units**, **Renewals due within N days**, **Vacant and moving out**, **Month-to-month** ... The count on each tab is the number of rows it lists." Drop the heading sentence.
- L28 step title "Filter with a tile" -> "Filter with the tabs".
- L47 "**New lease** in the list header" -> page header top right (or **Add the first lease** on first run).
- L66 "the **Expiry alerts** menu in the list header" -> the row under the filter tabs.
- L67 link text "Unit statuses, tiles and next steps" follows the retitle of lease-statuses.
- L71 "Select **Past leases** in the list header ... The button shows how many there are." Button is "Past leases (N)" in the row under the filter tabs (`:437-444`); **Back to all units** correct (`:432-436`); sort button reads **Most recent** in Past view.
- L33 search placeholder, **Unit / Lease end**, floor grouping, collapse, "Show N more" verified (`:419-446, RosterTable.tsx:186-205`). L37 unit panel "on the right" verified.

#### Manifest
- step-2 `clipTo: section[aria-labelledby="roster-title"] > div:first-child` - dead. Clip the row containing the search input.
- step-1 `[aria-label="Filter units"]`, step-3 `button[aria-label="Open Unit 101"]` / `h2:text-is("Unit 101")` OK.

### manager/leases/move-in-out
Verdict: wording

- L17 "Both checklists appear on **Move In/Out**, under **Leases** in the sidebar." Sidebar: Leases and Move In/Out are sibling items in the **Management** group (`nav-config.ts:390`), not nested. Fix: "**Move In/Out**, in the sidebar next to **Leases**".
- L26 tabs **All / Move In / Move Out** verified (`ChecklistListPage.tsx:181-185`); cards show "Unit - Lease #N" (`:69`); **Back to checklists** is a page-header button (`ChecklistDetailView.tsx:64-68`); **Notes** toggle and step buttons verified (`components/shared/checklist-stepper.tsx:134`, `packages/db/src/constants/move-checklists.ts:64-68`).

#### Manifest
- All selectors verified: `div:has(> button[aria-pressed])` (QuickFilterTabs buttons are direct children of the ScrollRow div), `[data-testid="checklist-cards"]` (`ChecklistListPage.tsx:231`), `a:has-text("Lease #")`, `text=Back to checklists`, `label[for^="step-"]` (`checklist-stepper.tsx:90`). No suspects.

### manager/leases/move-out-and-holdovers
Verdict: wording

- L37 "The unit is listed in the **Moving out** group under the **Vacant** tile." -> "under **Vacant and moving out**".
- L61 "The **Renewals due** tile adds a red line such as **1 past end date**." -> the side panel shows "N lease(s) ... run past the end date with no renewal or move-out" with **Show renewals due** (`LeaseRosterPage.tsx:322-336`).
- L65 **Resolve holdover** opens the unit panel (`:117-118` onRowAction) OK. All dialog text verified (`MoveOutDialog.tsx`).

#### Manifest
- step-7 `fill #mo-move-out = '2026-09-30'` is in the past; article L75 covers the past-date branch, so acceptable, but confirm the holdover lease in the fixture really ended before then (dialog requires date within rules).
- `button[aria-label="Resolve holdover, Unit 106"]` OK (`RosterTable.tsx:257`). No dead selectors.

### manager/leases/recording-a-renewal
Verdict: ok

- Verified: row button label "Record renewal, Unit N" (`RosterTable.tsx:257`), dialog title/body (`RecordRenewalDialog.tsx`), **Signed renewal** section (`UnitPanel.tsx:290`).

#### Manifest
- No suspect selectors.

### manager/leases/renewing-a-lease
Verdict: wording

- L24 step title "Select Renewals due" / L25 "The **Renewals due** tile counts leases..." -> tab "Renewals due within N days" with a count badge; sort goes to **Lease end** automatically (`pickFilter`, `LeaseRosterPage.tsx:130-134`) OK.
- L70 "listed in the **Moving out** group under **Vacant**" -> **Vacant and moving out**.
- L94 "Select the **Month-to-month** tile" -> tab.
- Dialog/row text verified (`OfferDialog.tsx`, `OfferResponseDialog.tsx`, `UnitPanel.tsx:155-167`).

#### Manifest
- Shots step-1..step-6 `click [aria-label="Filter units"] button:has-text("Renewals due")` then `waitFor #roster-title:text-is("Renewals due")` - waitFor is dead, all six shots time out. step-1 `clipTo section[aria-labelledby="roster-title"]` dead. Replace with `button[aria-pressed="true"]:has-text("Renewals due")`; clip the Section via `section[aria-label="Renewals due"]` (the Section's aria-label is `TITLES[filter]`, `:378`).
- Row buttons `button[aria-label="Send offer, Unit 101"]`, `Record response, Unit 101`, `Record renewal, Unit 101` OK; `h2:has-text("renewal offer")` matches "Send renewal offer . Unit 101" (`OfferDialog.tsx:181`).

### manager/leases/transferring-units
Verdict: ok

- Verified dialog title "Transfer to another unit . Unit", fields, **Record transfer**, "No other unit can take a new lease right now." (`TransferDialog.tsx`).

#### Manifest
- No suspect selectors (`#tr-unit`, `#tr-start`, `#tr-notice-days`, `#tr-carry`, `#tr-reason`, `input[name="tr-term"]` exist).

### manager/leases/unit-offline
Verdict: wording

- L37 "The **All units** tile counts it as offline, and the **Vacant** tile lists it in the **Offline** group." -> "The **Offline** figure above the list counts it, and **Vacant and moving out** lists it in the **Offline** group."
- Dialog text verified (`OfflineDialog.tsx`); **Take offline** / **Bring back online** buttons (`UnitPanel.tsx:147,150`).

#### Manifest
- step-3/4 `fill #ol-until = '2026-11-30'` ("Expected back") is already past (today 2026-12-14). No validation on it (`OfflineDialog.tsx` only checks `since`), but the row/dialog will show an overdue "Back Nov 30"; use a future date.

### manager/leases/upcoming-lease
Verdict: ok

- Verified: **Upcoming lease** / **Signed renewal** sections with Edit / Cancel before move-in / Deposit (`UnitPanel.tsx:289-307`), dialog titles "Edit upcoming lease", "Edit renewal term", "Renewal dates follow the current lease.", "Cancel upcoming lease", **Keep lease**, **Delete lease** (`LeaseFormDialog.tsx:497`, `CancelLeaseDialog.tsx`).

#### Manifest
- No suspect selectors. `button[aria-label="New lease, Unit 305"]` OK.

---

### manager/apartment/packages
Verdict: steps-wrong

- L20 "Open **Packages** in the sidebar. **Log Package** is at the top right of **Package Logging**." Code: page title is **Packages** (`components/packages/packages-staff-page.tsx:176-180`), the header button is **Log a package** (`:130-135`); **Log Package** is only the dialog title and its submit button (`PackageLogForm.tsx:88,218`). On an empty community the button is inside the page body ("No packages logged yet", `:156-167`). Fix: "Open **Packages** in the sidebar and select **Log a package** at the top right."
- L26 "select **Log Package**" (submit) OK.
- L30-32 step title "Find it under Pending" / "select **Pending**". Code: filter tabs are **All**, **Awaiting pickup**, **Picked up** (`:121-125`); no **Pending**. Fix: "select **Awaiting pickup**".
- L32 **Mark Picked Up** OK (`package-columns.tsx:121`), L36-38 **Picked Up By**, **Confirm Pickup** OK (`PackagePickupDialog.tsx:70,97`; dialog title "Mark as Picked Up"). Carriers OK (`PackageLogForm.tsx:25`).

#### Manifest
- Already updated: uses `Log a package`, `/^Awaiting pickup/`, `role=dialog[name="Log Package"]`, `role=dialog[name="Mark as Picked Up"]`. No suspects. (pk-pending `clipTo 'table'` fine.)

### manager/apartment/visitors
Verdict: steps-wrong

- L46 "To refuse or cancel a pass, select **Revoke**, give a specific reason, and select **Revoke Pass**." Code: there is no **Revoke** button. Revoke is in a per-row overflow menu: icon button "More actions for <name>" -> menu item **Revoke pass** (`components/visitors/visitor-columns.tsx:310-325`); the dialog is "Revoke Visitor Pass" and submit **Revoke Pass** (`use-visitor-staff-actions.tsx:199,240`). Fix: "Open the row's **More actions** menu, choose **Revoke pass**, ...".
- L54 and L56 (figure alt) "**Denied List** tab". Code: tab label is **Denied list** (`visitors-staff-page.tsx` TabsTrigger value="denied"). The button **Add to Denied List** is correct (`DeniedVisitorsTab.tsx:184`, dialog title "Add to Denied List").
- L20 filters **Today / Expected / Checked In / All** + **Guest type** select OK (`visitor-filters.ts:7-12`, `visitors-staff-page.tsx` Select aria-label "Guest type"). **Register Visitor** is the header action (top right), not mentioned positionally - fine. Warning dialogs "Denied list not checked", "Denied-list match found", **Try Again**, **Check In Anyway**, **Cancel** verified (`DeniedMatchWarning.tsx:48,106-122`). Statuses verified (`visitors-staff-page.tsx` STATUS map).

#### Manifest
- vs-revoke: `click role=button[name=/^Revoke$/] >> nth=0` and the preceding `waitFor` - no such button now; times out. Replace with: click `role=button[name=/^More actions for/] >> nth=0`, then `role=menuitem[name="Revoke pass"]`.
- vs-deny `role=tab[name="Denied list"]` OK; `role=tabpanel >> text=No denied-entry records yet.` OK (`DeniedVisitorsTab.tsx:202`).
- vs-reg `role=button[name="Today"]` OK (visitor tabs carry no count badge); vs-list `/^All$/` OK.

### resident/apartment/packages-visitors
Verdict: wording

- L18, L20 "**My Packages**" -> actual title is **My packages** (`components/packages/packages-resident-page.tsx:83`). Rows show carrier, tracking number and "Received <date>", plus "Ready to collect" (`:30-38`) - the article's "when it arrived" is fine.
- L26-34 Visitors: **Register Visitor**, guest types, **Visitor Name**, **Purpose**, arrival, **Share**, QR, **My Visitors**, **Active / Upcoming / Past** verified (`VisitorResidentView.tsx:196,291-302`, `VisitorRegistrationForm.tsx`). Note: the resident Visitors view is not on `PageLayout` (page just renders `PageHeader title="My Visitors"` + this view, `app/(authenticated)/dashboard/visitors/page.tsx:80`), so the tabs are still the default pill style - the article does not say otherwise.

#### Manifest
- pk-mine `waitFor text=My packages` OK (matches title). Manifests capture `community: condo` for an article in the apartment category; condo has `hasPackageLogging`/`hasVisitorLogging` true (`packages/shared/src/features/community-features.ts:43,121`) so it works, but the screenshots will show a condo, not an apartment. Switch to `apartment` with an apartment tenant if the article should match its category.

---

### manager/residents/invite-residents
Verdict: ok

- Verified: sidebar **Directory** under **Admin**; **Residents** tab; **Add resident** top-right in header once residents exist, centred empty-state button with **Import CSV** before (`directory-page-client.tsx:622-628, 705-711, 1022-1036`); unit panel **Add resident** (`unit-detail-panel.tsx:200`); form labels Full name / Email / Phone / Role / **Send invitation email** / **Save resident** (`resident-form.tsx`, `add-resident-dialog.tsx:87`); **More actions** -> **Import from CSV** (`:666-686`); **Download CSV template**, "Import N Residents" (`import-residents-client.tsx:383,623`); resident panel **Remove from community**, confirm **Remove resident**, unit panel **Remove** (`resident-detail-panel.tsx:161`, `directory-page-client.tsx:601`); **Send invite / Resend invite** (`directory-badges.tsx:84`).

#### Manifest
- rs-resend: `clipTo li:has(button[aria-label^="Resend invitation"]) >> nth=0` and `waitFor button[aria-label^="Resend invitation"]` - no `aria-label` starting "Resend invitation" exists in `components/directory` or `components/residents`; residents are table rows (`residents-table.tsx`), and the action is the text button **Resend invite** / **Send invite** inside the resident panel or unit panel. Dead selector; shot will time out. Rework: open a resident (click a name button), clip the panel (`role=dialog`) containing `button:has-text("Resend invite")`.
- rs-add/rs-form: `role=button[name="Add Resident"]` matches **Add resident** (Playwright name match is case-insensitive substring). Route `/dashboard/residents?communityId=` is a 308 to `/dashboard/directory?tab=residents` (`directory-href.ts`); fine but prefer the direct route.
- rs-import `role=button[name="Download CSV template"]` OK; `[data-page-header]` OK.

### manager/residents/join-requests
Verdict: ok

- Verified: tab **Join requests** with badge, sidebar Directory badge (`nav-config.ts:251 badgeSignal pendingJoinRequests`), inline copy "On your roster. Approving links them to this unit." / "Not on your roster..." (`components/join-requests/admin-review-list.tsx:141-145`), owner roster-check copy, **Approve**, **Deny**, "Reason for denying (sent to requester)", **Confirm deny** (`:164-215`), 30-day wait copy (`directory-page-client.tsx` requests tab).
- Minor: L38 "**Deny** opens a **Reason for denying** box" fine.

#### Manifest
- No suspects: `role=tabpanel`, `role=button[name="Approve"]`, `role=button[name="Deny"] >> nth=0`, `textarea[id^="deny-notes-"]` all exist (`:178-190`).

### manager/residents/units
Verdict: steps-wrong

- L32 "Units cannot be edited or deleted on this page, so check the number before you add it." False now: the unit panel has **Edit unit** and **Delete** (`components/directory/unit-detail-panel.tsx:296-312`), a form titled "Edit unit N" (`unit-form-dialog.tsx:125`), and a confirm "Delete unit N?" that refuses units with residents, a ledger balance or open violations (`directory-page-client.tsx:575-584`). Fix: replace with "To fix a number, open the unit and select **Edit unit**. **Delete** removes a unit only if it has no residents, balance or open violations." Keep the advice about join-request numbers.
- L24-26 step: **Add unit** is the header action (shown once at least one unit exists) or the empty-state button; the dialog title is "Add a unit" and submit is **Add unit** (`unit-form-dialog.tsx:125,226`). Add "at the top right of the **Units** tab".
- L16-18 Figure "Units list with unit, building and floor": the Units tab defaults to **Cards** view, with **By building** and **Split** alternatives (`directory-page-client.tsx:203`, `directory-toolbar.tsx:26-31`); it is not a table. Apartment rent line (`unit-form-dialog.tsx:159`, "Monthly rent ($)") only on Add; edit says rent comes from the active lease (`:211`). Consider naming the view toggle.
- L14 "sidebar under **Admin**" OK.

#### Manifest
- un-list: `waitFor table` and `clipTo table` - the Units tab renders `<ul>` cards/list (`units-views.tsx:48,260,356`), no `<table>`; will time out. Use a wrapper that exists (e.g. the `role=tabpanel`) or `[data-testid]`-style anchor.
- un-add `role=button[name="Add unit"]` OK. Route `/dashboard/units` redirects (permanent) to the Directory Units tab.

---

### Summary

| Article | Verdict | # findings | # suspect selectors |
|---|---|---|---|
| manager/leases/adding-a-lease | steps-wrong | 2 | 3 (all 7 dialog shots + step-1/2/7 clips) |
| manager/leases/deposit-notice | ok | 0 | 1 (past date, soft) |
| manager/leases/editing-a-lease | ok | 0 | 0 |
| manager/leases/ending-a-lease-early | ok | 0 | 1 (past date, hurts the article) |
| manager/leases/expiry-alert-windows | steps-wrong | 2 | 1 |
| manager/leases/lease-statuses | steps-wrong | 6 | 2 (+1 clip gap) |
| manager/leases/managing-leases | steps-wrong | 6 | 1 |
| manager/leases/move-in-out | wording | 1 | 0 |
| manager/leases/move-out-and-holdovers | wording | 2 | 1 (past date, soft) |
| manager/leases/recording-a-renewal | ok | 0 | 0 |
| manager/leases/renewing-a-lease | wording | 3 | 2 (6 shots) |
| manager/leases/transferring-units | ok | 0 | 0 |
| manager/leases/unit-offline | wording | 1 | 1 (past date) |
| manager/leases/upcoming-lease | ok | 0 | 0 |
| manager/apartment/packages | steps-wrong | 2 | 0 (manifest already updated) |
| manager/apartment/visitors | steps-wrong | 2 | 1 (vs-revoke) |
| resident/apartment/packages-visitors | wording | 1 | 1 (condo vs apartment) |
| manager/residents/invite-residents | ok | 0 | 1 (rs-resend) |
| manager/residents/join-requests | ok | 0 | 0 |
| manager/residents/units | steps-wrong | 3 | 1 (un-list `table`) |

## Group B audit: manager/website + manager/compliance (read-only, 2026-12-14)

Paths are relative to `apps/web/src` unless noted. MDX line numbers are file lines (frontmatter included).
Shared facts verified:
- Sidebar (`components/layout/nav-config.ts`): Website = Management section (l.206-215, `/pm/website`); Compliance, Contracts, Audit Trail = Admin section (l.384-390). Contracts and Audit Trail carry `navTier: 'more'` (l.262, l.360), so on the slim Essentials root-manager nav (`buildSlimNavSections`, l.699-727) they sit under "More", not "Admin".
- Website page (`components/website-home/website-home.tsx`): tabs Overview / Records / Versions / Settings (l.129-133), `PageLayout template="canvas"`.
- Editor top bar (`components/pm/site-editor-v3/EditorTopBar.tsx`): Page / Pages & design labels show only from 1536px (l.336, icon + aria-label below); Help and Preview labels same (l.433, l.449); mode switch `hidden lg:flex` (l.278); device buttons from `xl` (l.379); Back label "Website" in Advanced from `xl` (l.246). "Draft saved" words: Advanced from 1920px, Simple from 1280px, check mark only otherwise (`StatusLine.tsx` l.107-125). Missing-records words from 1680px (`RecordsAttention.tsx` l.47-50). Requirements pill words from 2048px (`RequirementsPill.tsx` l.127).

---

### manager/compliance/compliance-dashboard
Verdict: steps-wrong

- L46 (step 4) "A record posted more than 30 days after ... shows **Overdue** instead, for a year after it was posted." Code: `statusLabel` returns "Posted late" first (`components/compliance/compliance-pill-mapping.ts:30`), badge neutral (l.47), Deadline cell shows TimeLeft "Posted N late" (`components/shared/time-left.tsx:70-75`), it is excluded from the Overdue figure and Overdue chip (`isOwedOverdue`, `compliance-calculator.ts:123`) and from Action needed (`:74`). Readiness meta says ", N posted late" (`compliance-command-center.tsx:239`). Fix: "shows **Posted late** (neutral badge, 'Posted N late' in the Deadline column) for a year. It is recorded, not owed: it is not counted under Overdue or Action needed, and it does not count toward Readiness."
- L56 and L52-56 "There is no control on the Compliance dashboard to mark a requirement not applicable." False. The Selected record panel shows **Doesn't apply to us** for a conditional record with no document, to people who can write (`compliance-detail-panel.tsx:158-170`); it opens the "Doesn't apply: <title>" dialog with **Mark as not applying** (`website-home/records/not-applicable-dialog.tsx:114,184`, mounted at `compliance-command-center.tsx:382`). The first-run list has the same button per row (`compliance-first-run.tsx:104-105`). Fix: describe both places; on the Website page it is the **Records** tab (not "section"), under "These may not apply to you:" (`website-home/missing-records-alert.tsx:298-299`, button l.203-213).
- L28 "chips above the **Required records queue**" - the chips sit inside the queue section, under its heading (`compliance-queue.tsx:176-225`). Chip text carries counts ("Action needed 3"). A **Posted late N** chip appears when any record is posted late (l.212-216); the list omits it. Fix: add "**Posted late** (shown only when one exists)".
- L40 (step 3) The upload dialog also requires **Received or created on** (`received-on-field.tsx:17`; button disabled without it, `upload-document-modal.tsx:308`). The article only mentions it in posting-requirements. Fix: add "Check **Received or created on**; the 30-day clock runs from it." Board-designated viewers see **Link existing document** instead of Upload document (`lib/utils/compliance-cta.ts:41-42`); the header also has an **Upload record** button acting on the selected row (`compliance-command-center.tsx:201`).
- L62 "**Board view**, at the top right, shows how many records need board action." Toggle is `CAM view | Board view`, shown only to managers or board designations (`compliance-command-center.tsx:177-192`); the count in board view is the banner text, which only appears when something is overdue or due in 7 days (l.216-229). The KPI band already shows **Needs board action** at all times. Fix: say the toggle changes the banner's wording and defaults for board seats; point to the KPI figure.
- Missing: a brand-new community sees the first-run screen (`ComplianceFirstRun`, "Your association's posted records appear here" / "Your 30-day posting window has started"), with no KPI band or chips until something is posted (`compliance-command-center.tsx:133-136, 302-312`). Add one sentence so the article's first screenshot is not a surprise. Deadline column is a `TimeLeft` chip (short); mention once.
- Article also says "Quarterly: capture the dashboard" fine; "Canceled" spelling not at issue.

#### Manifest
- `cp-upload` (waitFor and clipTo, 2 uses): `div.max-w-lg:has(h3:text-is("Upload Document"))` is broken. The upload modal is now the shared Radix `Dialog` (`upload-document-modal.tsx:119-131`, `DialogContent size="md"` = `sm:max-w-[35rem]`, `packages/ui/src/components/ui/dialog.tsx:56`), title is `DialogTitle` (h2), no `max-w-lg`. Replace with `role=dialog[name="Upload Document"]`.
- `cp-upload` click `tr:has-text("Current Insurance Policies") >> role=button`: ok only while that row is unsatisfied (a satisfied row's button is "View document" and opens a new tab). Fragile against seed state; pin by name: `role=button[name="Upload document"]` (or "Upload current document").
- `cp-kpis` waitFor `section[aria-label="Compliance summary"]` (command-center l.315) exists, but is absent in the first-run state; fragile if the condo seed has nothing posted.
- `cp-done` does not show the claimed change: it clicks the **Satisfied** chip and highlights the first row's status. Step 4 text is about a row changing after upload; either retitle the shot or capture the row after upload.
- Not broken: `role=group[name="Filter records"]` (queue l.198), `role=button[name=/^Action needed/]`, `queue-heading` (l.179), `Upload & Link` (modal l.311), `Category:` (l.176), `role=button[name=/^Satisfied/]`.
- Proposed extra shot: `role=button[name=/^Posted late/]` chip on a seeded posted-late record (needs seed support) for step 4.
- No past-dated fills in this manifest.

---

### manager/compliance/compliance-score
Verdict: wording

- L19 "**Action needed**, **Needs board action** and **Overdue** do not count." Missing **Posted late**, which also does not count (status `overdue` is not `satisfied`; `buildComplianceSummary` counts only `status === 'satisfied'`, `compliance-calculator.ts:121`). Add it.
- L19 "Overdue also appears in the **Overdue** card." The card counts owed overdue only (`isOwedOverdue`, l.123); a posted-late record is excluded and reported as ", N posted late" in the Readiness line (command-center l.239).
- L26 "It was posted more than 30 days after ... The row is **Overdue** for a year after it was posted." Conflicts with the late-posted rule. Row word is **Posted late**; it stays out of Satisfied for 12 months but is recorded, not owed. Fix: "The row reads **Posted late** for a year. It does not count as satisfied during that time, and it is not counted as overdue."
- L16 "The card" fine: Readiness figure + meta "X of Y items satisfied" matches `command-center.tsx:238`.

#### Proposed shots (no manifest)
- `cs-readiness`: route `/communities/{cid}/compliance`, role `cam`, community `condo`; waitFor `section[aria-label="Compliance summary"]`; clipTo same; highlight `section[aria-label="Compliance summary"] >> text=Readiness`. Illustrates "X of Y items satisfied".
- Optional `cs-late` (needs a posted-late record in the seed): clipTo `section[aria-labelledby="queue-heading"] >> tr:has-text("Posted late")`, highlight `... >> text=Posted late`.

---

### manager/compliance/fix-compliance-gaps
Verdict: steps-wrong

- L26-28 (**Not applicable**) "There is no control on the Compliance dashboard to mark a requirement not applicable." False, see compliance-dashboard (`compliance-detail-panel.tsx:158-170`). Also "listed in the **Records** section of **Website**" is a tab: Website page > **Records** tab, rows under "These may not apply to you:" (`missing-records-alert.tsx:298`). Fix: "Select the record, then **Doesn't apply to us** in the **Selected record** panel (only for records that apply in some cases and have no document), choose a reason, **Mark as not applying**. The same button is on the Website page's **Records** tab."
- L42-44 callout "A record posted more than 30 days after ... stays **Overdue** for a year." Wrong per late-posted rule: it reads **Posted late**, recorded not owed, outside Overdue and Action needed (`compliance-pill-mapping.ts:30,56`). Keep the "it will not count as satisfied for a year" point. Fix wording and title ("Late records stay late" is fine as a title).
- L18-20 **Overdue**: add that **Posted late** rows need no action (they have their own filter chip, `compliance-queue.tsx:212-216`).
- L22-24 **Action needed**: chip also includes overdue rows (`needsAttention`, `compliance-calculator.ts:73-93`); fine as written. "Record minutes" verified (`components/calendar/meeting-detail-modal.tsx:315`).
- L38 **Document on file** verified (`compliance-detail-panel.tsx:136`), except meeting-notice/minutes rows show different checks (l.128-131).

#### Manifest
- `gap-over` clicks `role=button[name=/^Overdue/]` (chip, "Overdue N"); fine. clipTo `queue-heading` section fine. With 0 overdue records it renders "No records match these filters." (queue l.227-228): seed-dependent, not a selector fault.

---

### manager/compliance/posting-requirements
Verdict: wording

- L49 "A late record shows **Overdue** on that reminder clock, not because the statute sets one." Conflicts with late-posted rule. A record not yet posted past the 30 days is **Overdue**; one posted after it reads **Posted late** (recorded, not owed). Fix: "A record not posted within 30 days shows **Overdue**; one posted after that reads **Posted late**. For an HOA this is PropertyPro's reminder, not a statutory deadline."
- L27 "enter the date the association received or created it" matches **Received or created on** (`received-on-field.tsx:17`). ok.
- Rest (categories, thresholds, Mark applicable) consistent with CTA labels (`compliance-cta.ts`). L57 "no record can be overdue or due soon" below threshold: consistent with the below-threshold banner (`command-center.tsx:207-213`).

#### Proposed shots (no manifest, no `<Step>` blocks)
- Optional `pr-received`: route `/communities/{cid}/compliance`, role `cam`, community `condo`; click `section[aria-labelledby="queue-heading"] >> tr:has-text("Current Insurance Policies") >> role=button` (unsatisfied row); waitFor `role=dialog[name="Upload Document"]`; clipTo that dialog; highlight `#compliance-upload-received-on` (or `text=Received or created on`). Shows the clock's start date next to L27.

---

### manager/compliance/sirs
Verdict: ok

- Step 1 "In **Documents**, select **Upload Document**": button text is "Upload Document" but its accessible name is "Open upload panel" (`components/documents/document-library.tsx:498-500`). Visible label matches; no change needed unless a manifest ever targets it by role name.
- Step 2 titles verified (`packages/shared/src/compliance/templates.ts:214,224`); **Re-link or replace** verified (`compliance-cta.ts:39`); Settings label "Tenants can view inspection reports" exists (`components/settings/access-settings-card.tsx`). Statute text not assessed.

#### Manifest
- `sirs-rows`: selectors resolve (`queue-heading`, row titles, `td >> nth=0`). Only risk: SIRS rows exist for condos only (fine, manifest uses condo). No suspect selectors.

---

### manager/website/audit-trail
Verdict: wording

- L23 "**Download** saves the current list as a spreadsheet (CSV)": the header button is now labelled **Download CSV** (`components/audit/audit-trail-page.tsx:43`, rendered at `AuditTrailViewer.tsx:182`). It is a link in the page header, top right; **Print record** replaces it once a person or item is selected (l.171-178). Fix: "**Download CSV**".
- L9 "under **Admin**": true except on the slim Essentials root-manager nav, where it is under **More** (`nav-config.ts:360`). Optional caveat.
- L11 filter names verified (`lib/audit/audit-catalog.ts:22-29`); "Choose a time period on the right": the period picker is **When**, beside the search box, not in the filter row (`audit-trail-page.tsx:52-56`, `AuditFilters.tsx:260`). Fix: "next to the search box".
- L17 "Select any event to open its details": row is a full-row button opening a Sheet (role dialog). ok.
- 10,000 cap verified (`app/api/v1/audit-trail/route.ts:66`).

#### Manifest
- `au-export`: `role=link[name="Download"]` still resolves (Playwright substring match on "Download CSV") but is no longer exact; tighten to `role=link[name="Download CSV"]`. Its clipTo spans from the search box to the header link, which now sit in different bands (header vs section), so the clip will be tall; clip to the header action instead.
- `au-filters`, `au-meta`: `role=combobox[name="Search for a person, document, or unit"]` (`AuditFilters.tsx:109,114`), `role=radiogroup[name="Show"]` (l.227), `button[data-audit-row]` (`AuditEntry.tsx:295`), `role=dialog` (Sheet): all present.

---

### manager/website/contracts
Verdict: wording

- L10 "**Expiration Alerts** lists contracts ending within **90**, **60** and **30** days, and ones that have expired." Section copy is "Contracts ending within 90 days, and ones that have expired." and each row is a glyph + "Expires in N days"/"Expired" (`components/contracts/contracts-list-page.tsx:143-168`). No 60/30 split shown. Fix: "within 90 days".
- L6 "under **Admin**": slim-nav caveat as audit-trail (`nav-config.ts:262`).
- Everything else verified: page title "Contracts & Vendors" (list l.87), **Add contract** link (l.93), "New Contract" (`contract-form-page.tsx:27`), field labels and **Save contract**/**Save changes** (`contract-form.tsx:309-516`), **Edit** (detail l.67), **Bids** section and **Add bid**/**Save bid**/**Vendor name**/**Bid amount ($)** (`contract-add-bid.tsx:80-149`), sealed-bid copy (detail l.130-137).

#### Manifest
- `ct-alerts`: waits for heading "Expiration Alerts", which renders only when `alerts.length > 0` (list page l.127); seed-dependent. Selector otherwise valid (`section:has(h2:text-is(...))`, `section.tsx:15,40`).
- `ct-bids`: `role=table[name="Contracts"]` (list l.187) and `heading "Bids"` fine. If the first contract is still sealed the bids table is replaced by "Bidding is sealed" (detail l.129-138); the shot is still valid (Add bid button present), but the caption "Bids recorded on a contract" may show no table.
- `ct-add`, `ct-form` (`#contract-title`, `form:has(#contract-title)`): fine.

---

### manager/website/edit-words-and-photos
Verdict: wording

- L26 "select **Add photos to hero**": button text is "Add N photo(s) to hero" (`inspector/forms/fields/HeroPhotosField.tsx:684`). Fix: "select **Add** (N) **photos to hero**" or "the button that reads 'Add 3 photos to hero'".
- L48 "The top bar shows **Draft saved** after each change." In Advanced the words show only from 1920px; below that a check mark with a hover title (`StatusLine.tsx:107-125`). Simple shows words from 1280px. Fix: add "(a check mark on narrower screens)".
- L4-6 Simple path verified: Website page **Edit website** (`website-home.tsx:` actions), Simple row **Welcome** (`SimpleMode.tsx:76`). Advanced welcome form has **Button label/Button link** (`HeroForm.tsx:252,261`) ok; **Heading**/**Body** (`TextForm.tsx:93,114`) ok; **Photos**, **Alt text**, **Decorative**, **Choose one of our photos**, **Change photo**, **Use this photo** ok; "up to 8" ok (`MAX_HERO_PHOTOS = 8`); **Upload a photo** / **Choose from your photos** ok (`AddImageFlow.tsx:30-31`); Esc closes (`Inspector.tsx:101-108`).
- L12-14 "A label in its corner shows which one you picked": `data-testid="selected-section-label"` (`canvas/SectionShell.tsx:100-103`). ok.

#### Proposed shots (no manifest)
All with role `cam`, community `condo`, viewport 1440x900.
- Intro/Simple: route `/pm/website-editor?communityId={cid}&mode=simple`; waitFor `role=complementary[name="Edit your website"]` (`SimpleMode.tsx:70`); click `role=button[name=/Welcome/]` if the row is collapsed; clipTo that aside; highlight `role=textbox[name=/Headline/]`.
- Step 1 (select a section): route `...&mode=advanced`; click `role=group[name="Announcements section"]` (reuse ov-editor's trick); waitFor `[data-testid="selected-section-label"]`; highlight the label.
- Step 3 (photos): route `...&mode=advanced`; click `role=group[name="Welcome section"]`; highlight `text=Add photos` (label for `#hero-photo-add-1`); clip to the inspector (`aside` containing "Photos").
- Step 4 (our photos): same selection; highlight `role=button[name="Choose one of our photos"]`.
- Step 5 optional: click `role=button[name=/Add a part after/] >> nth=0`, waitFor `role=dialog[name="Add a part"]` (`AddPartDialog.tsx:49`), highlight the Image option.

---

### manager/website/export-data
Verdict: ok

- L9 "Select your initials at the top right, then **Data Export**": profile menu trigger `aria-label="<name> account menu"`, item "Data Export" (`components/layout/profile-menu.tsx:86,140-144`). Also reachable as **Data export** in the Settings menu (`lib/settings/settings-menu.ts:107-109`). Sections "Quick CSV export"/"Download CSV export"/"Full archive"/"Prepare full archive"/"Download part N" verified (`components/settings/export-page.tsx:68`, `export-button.tsx:64`, `export-job-card.tsx:97,224,325`), dialog "Confirm your identity"/**Confirm** (`components/auth/reauth-modal.tsx:62,90`).

#### Manifest
- All selectors resolve (`#reauth-password` at reauth-modal l.69-71 is the input id). No suspect selectors.

---

### manager/website/florida-website-rules
Verdict: wording

- L37 "In Advanced, a button in the top bar shows whether these sections are on your site and visible": it is a shield icon button; its words ("Required items: all set", "Required item missing", "Records: X of Y posted") show only from 2048px, otherwise icon with a hover title (`RequirementsPill.tsx:104-127`). Fix: "an icon button (a shield)".
- L40 "On a wide screen it says so in words": true from 1680px (`RecordsAttention.tsx:47-50`); below that it shows the warning icon and the number only. ok as written.
- L39 three record states verified (`website-home/missing-records-alert.tsx:63-65`); it is the **Records** tab of the Website page (`website-home.tsx:129-133`). ok.

#### Proposed shots (no manifest, no `<Step>` blocks)
- Optional `fw-records`: route `/pm/website?communityId={cid}&tab=records`; waitFor `role=tab[name="Records"]`; clipTo `section#records` (`missing-records-alert.tsx:336`); highlight first status text (`text=Not posted yet`).

---

### manager/website/publish-website
Verdict: ok

- Verified: **Publish** with change count (`EditorTopBar.tsx:451-470`), **Review and publish** (`PublishSheet.tsx:385`), "N problems are stopping this publish" (l.1209-1210), **Fix this** (l.1235), **Publish later instead** (l.983), **Schedule publish** / **Publish changes** (l.1044-1061), **Discard changes** + confirm (l.1039,1082-1092), Website page returns with `?published=1` banner (`site-status-banner.tsx:7-8`), **Review and publish** on the draft strip (`website-home.tsx:216`), **Restore previous version** / **See earlier versions** (`your-site-card.tsx:171`), Florida sections are warnings only (`PublishSheet.tsx:549-552`).
- Minor: L10 says Publish "is at the top right" - correct at every width (it is the only always-labelled button).

#### Proposed shots (no manifest)
- Step 2: route `/pm/website-editor?communityId={cid}&mode=advanced&publish=1`; waitFor `role=dialog[name="Review and publish"]`; clipTo it; highlight `role=button[name="Publish changes"]`. Needs a seeded unpublished change or the sheet shows "Nothing to publish yet".
- Step 3: same dialog with `role=checkbox[name="Publish later instead"]` clicked, highlight `role=button[name="Schedule publish"]`.
- Step 1: route `...&mode=advanced`; highlight `role=button[name=/^Publish/]`; clip to the top bar `div.h-\[60px\]` (or `banner` landmark if present).

---

### manager/website/transparency-page
Verdict: ok

- Steps verified: "Transparency Settings" palette entry (`lib/constants/feature-registry.ts:670`), **Enable public transparency page** switch, **Preview what your transparency page will look like** link, **Acknowledge the page's scope** checkbox, **Save Settings**, "Page is live" glyph (`components/transparency/transparency-toggle.tsx:167,178,198,220,232`), the four section titles exist (`document-checklist-section.tsx:29`, `meeting-notice-table.tsx:31`, `minutes-availability-grid.tsx:21`, `portal-status-section.tsx:29`).
- Optional: the same toggle is also on Website page > **Settings** tab under "Transparency page" (`website-home.tsx:344-348`), and **Transparency** is in the Settings menu (`settings-menu.ts:112`). A simpler path than ⌘K for step 1.

#### Manifest
- `tp-settings`: `role=switch[name="Enable public transparency page"]` (Label htmlFor switch), `role=link[name="Preview what ..."]` ok. `tp-ack`: `role=checkbox[name="Acknowledge the page's scope"]` ok (apostrophe is a plain `'` in the manifest vs `&apos;` rendering to `'`). `tp-public`: headings ok. No suspect selectors. Note: if the condo seed already acknowledged, the checkbox still renders. Fine.

---

### manager/website/urgent-notice
Verdict: wording

- L34 "select **Remove notice**. You have a few seconds to undo." There is a confirm dialog first ("Remove the urgent notice?", confirm **Remove notice**), then a 10 second Undo (`panels/UrgentNoticeForm.tsx:301-311`, `use-undoable-notice-remove.ts:31`). Fix: add "confirm, then you have 10 seconds to undo".
- L14-16, L22, L26 labels: when a notice already exists the field reads **Replace the notice** and the button **Replace notice** (`UrgentNoticeForm.tsx:268,328`); optional label is "Take it down automatically (optional)". Add one line.
- L36-38 callout: panel title is "Publish your website first" (`UrgentNoticeForm.tsx:241-249`). ok.
- L8-10 Settings tab, "Urgent notice is at the top": `LiveSiteSettings.tsx:66`. ok. 240 limit: `URGENT_NOTICE_MAX_LENGTH`; counter shows characters left.

#### Proposed shots (no manifest)
- Steps 1-4 single shot `un-form`: route `/pm/website?communityId={cid}&tab=settings`; waitFor `role=textbox[name="Notice text"]`; clipTo `[data-testid="live-site-settings"] > div:has(> h3:text-is("Urgent notice"))`; highlight `role=button[name="Post notice"]`. Requires the community to have been published at least once, else the card shows "Publish your website first" (seed check; do NOT click Post notice on production).
- Optional step 3: highlight `role=textbox[name=/Take it down automatically/]` (datetime-local; the textbox role may not match, use `#urgent-notice-expiry`). Leave it unfilled to avoid a past-dated value.

---

### manager/website/website-branding
Verdict: ok

- Verified: Advanced **Pages & design** > **Design** tab (`settings-tabs.ts:20-23`), "Your own colours" heading `#design-custom-heading` (`DesignPanel.tsx:151-153`), the three **Use my own ...** switches and **Use my own body font**, **Save colours** (`StylingPanel.tsx:249-318`), Essentials upgrade copy (l.236), Website page > **Settings** > **Logos** with **Site logo**/**Square logo** (`LogosSection.tsx:28-35`; live on upload, toast "updated on your website"), **Your domain**/**Connect**/**Check status**/**Live** (`DomainPanel.tsx`), Templates in the Communities toolbar (`components/pm/PortfolioTools.tsx:33`).
- Nit: **Pages & design** is icon-only below 1536px (name still "Pages & design"); L17 may add "(an icon in narrower windows)".

#### Manifest
- `wb-colors`: tabpanel name "Design", `section[aria-labelledby="design-custom-heading"]`, `Save colours` ok. Note the shot needs a Professional-plan community or it shows the upgrade note instead of switches.
- `wb-domain`: `[data-testid="live-site-settings"] > div:has(> h3:text-is("Use your own domain"))` ok (`SettingsCard` is a div with a direct h3, `settings-card.tsx:6-9`); `role=textbox[name="Your domain"]` ok.

---

### manager/website/website-design
Verdict: ok

- Four looks verified by name (Bayfront, Heritage, Palm Grove, Plain & Simple); **Look** row in Simple (`SimpleMode.tsx:91`), **Keep <look name>** / **Keep my current look** (`panels/LookChooser.tsx:156`), **Colours & fonts** (`DesignPanel.tsx:106`), Edit website then Look; Website page quick edit "Look" links to `&item=look` (`website-home.tsx:288-290`).

#### Proposed shots (no manifest)
- Steps 1-3: route `/pm/website-editor?communityId={cid}&mode=simple&item=look`; waitFor `role=complementary[name="Edit your website"]`; clipTo that aside (the four looks); highlight the **Keep my current look** button only after picking a look (click first look radio; `role=button[name=/^Keep/]`). Note it writes a draft look, so run on a throwaway fixture community (`agent-*`).
- Step 4: route `...&mode=advanced&view=settings&tab=design`; waitFor `role=tabpanel[name="Design"]`; highlight `#design-colours-heading`.

---

### manager/website/website-domain
Verdict: ok

- Verified: "Your PropertyPro address" + **Copy** (`LiveSiteSettings.tsx:74-95`), **Your domain** / **Connect** / **Find one** (`DomainPanel.tsx:172-186`, `DomainFinder.tsx:62`), record table headers **Type/Name/Value**, **Check status**, **Live**, **View site**, **Remove** (`DomainPanel.tsx:139,149,199,206,253-260`). Live without Publish, matches settings copy.

#### Proposed shots (no manifest)
- Steps 2-4: reuse the `wb-domain` card (`/pm/website?communityId={cid}&tab=settings`, `[data-testid="live-site-settings"] > div:has(> h3:text-is("Use your own domain"))`); highlight `role=button[name="Connect"]`. Do not connect a domain on production. For step 3 the pending state with the records table needs a fixture; skip or mock.

---

### manager/website/website-editor-overview
Verdict: wording

- L33 "Advanced needs a laptop or tablet." Advanced requires 1024px: below it the mode switch is hidden and a gate shows (`EditorTopBar.tsx:278`, comment l.411-415; `EditorShell` gate). A portrait tablet (768-1023px) does not get Advanced. Fix: "Advanced needs a screen at least 1024 pixels wide, such as a laptop or a tablet on its side."
- L28, L45-50 "**Page** and **Pages & design**" and L40-41 "**Help**", "Preview": below 1536px these three are icon-only (names kept as aria-label/title) (`EditorTopBar.tsx:336,433,449`). Add "(icons only on narrower screens)".
- L35-41 "The rest of the top bar" omits **Preview** (Advanced only, `EditorTopBar.tsx:436-451`), which the figure alt (l.15) lists. Add a bullet.
- L39 "**Draft saved** appears after each change": words from 1920px in Advanced (check mark below), from 1280px in Simple (`StatusLine.tsx:107-125`).
- L22 link text "Choose a look" vs target article title "Change the look". Align.
- L30 device buttons show from 1280px (`EditorTopBar.tsx:379`): "On a wider screen" ok.
- L38 missing-records link: words from 1680px, otherwise a number (`RecordsAttention.tsx:47-50`). ok.
- L41 "**Publish** ... takes you back to your Website page" ok (`?published=1`).
- L52 settings list matches `LiveSiteSettings.tsx` order. ok.

#### Manifest
- `ov-editor`: `role=group[name="Announcements section"]` (`canvas/SectionShell.tsx:76-81`), `[data-testid="selected-section-label"]` (l.102), `role=textbox[name="Empty-state message"]` (`inspector/forms/SorEmptyTextForm.tsx:156`) all exist. 1440 viewport: labels for Page/Pages & design/Help/Preview are icon-only (<1536px), so the figure alt text ("Page and Pages & design, Help, Preview") will not match what is drawn; either shoot at 1600 width or edit the alt. Also at 1440 the "Draft saved" words are collapsed to a check. Selectors otherwise fine; the shot depends on the condo seed having an Announcements section on its home page.

---

### manager/website/website-pages
Verdict: ok

- Verified: **Editing page** menu with **Add or manage pages** (`EditorTopBar.tsx:512,562`), **Add a page** / **Page name** / **Web address** / **Add page** (`panels/PagesPanel.tsx:1006-1069`), 20-page cap (l.153), reorder arrows and keyboard handle (l.1175,1231-1240), gear "Page settings for <name>" (l.1251), **Show in navigation** (l.1464), **Remove page** vs **Delete page** (l.1513), live-vs-draft save note (`settings-tabs.ts:52`).

#### Manifest
- `pg-panel`: `role=tabpanel[name="Pages"]` (`SettingsView.tsx:155-161`, labelled by the "Pages" tab), `role=list[name="Site pages"]` (`PagesPanel.tsx:1134`), `#settings-panel-pages` ok. No suspect selectors.

---

### manager/website/website-search
Verdict: ok

- Verified: Settings tab order (`LiveSiteSettings.tsx:105-154`), **Page title** (60) / **Description** (160) / **Let search engines list this site** / **Save search settings** (`panels/SitePanel.tsx:273,291,310,409`; limits `lib/site-editor/site-settings.ts:40-41`), "Sharing image" heading and **Add an image** (label of the file input, not a button; l.515,534), "Page by page" with **Page**, **Title**, **Description**, **Save page settings** (`settings/PageSeoCard.tsx:61,74,145,175`).

#### Proposed shots (no manifest, no `<Step>` blocks)
- Optional `ws-search`: route `/pm/website?communityId={cid}&tab=settings`; waitFor `role=textbox[name="Page title"]`; scrollTo it; clipTo `[data-testid="live-site-settings"] > div:has(#site-seo-title)`; highlight `role=button[name="Save search settings"]`. Do not click Save.

---

### manager/website/website-sections
Verdict: ok

- Verified: **Add a part** buttons are named "Add a part after <section>" (`canvas/SectionInserter.tsx:34`), dialog "Add a part" (`AddPartDialog.tsx:49`), catalog has **Quick links**, **Board members** (`panels/add-catalog.ts:168,180`); toolbar buttons are icon buttons named "Move <label> section up/down", "Hide/Show <label> section", "Duplicate <label> section", "Remove <label> section" (`canvas/FloatControls.tsx:102-174`; tooltips are Move up... titles "Hide"/"Show"); **Show again** exists on the hidden placeholder (`SectionShell.tsx:138`); Remove confirms, Undo window 10 s (`undoable-remove-context.tsx:50`); the welcome section has no toolbar (`SectionShell.tsx:140`); Alt+Arrow (l.70-74); Florida-required remove restriction (`FloatControls.tsx:176-179`).
- Nit: "**Move up**, **Move down**" are not literal button names; readers using a screen reader hear "Move Text section up". Acceptable.

#### Proposed shots (no manifest, no `<Step>` blocks)
- Optional `sec-toolbar`: route `/pm/website-editor?communityId={cid}&mode=advanced`; click `role=group[name="Announcements section"]`; waitFor `role=button[name="Remove Announcements section"]`; clipTo `role=group[name="Announcements section"]`; highlight the four toolbar buttons (`role=button[name=/Announcements section$/]`). Do not click Remove on production.

---

### Summary

| Article | Verdict | # findings | # suspect selectors |
|---|---|---|---|
| compliance/compliance-dashboard | steps-wrong | 6 | 1 broken (cp-upload, 2 uses), 3 fragile |
| compliance/compliance-score | wording | 3 | 0 (no manifest) |
| compliance/fix-compliance-gaps | steps-wrong | 3 | 0 |
| compliance/posting-requirements | wording | 1 | 0 (no manifest) |
| compliance/sirs | ok | 0 (1 nit) | 0 |
| website/audit-trail | wording | 3 | 1 loose (au-export) |
| website/contracts | wording | 1 (+1 caveat) | 0 (ct-alerts seed-dependent) |
| website/edit-words-and-photos | wording | 2 | 0 (no manifest) |
| website/export-data | ok | 0 | 0 |
| website/florida-website-rules | wording | 1 | 0 (no manifest) |
| website/publish-website | ok | 0 | 0 (no manifest) |
| website/transparency-page | ok | 0 | 0 |
| website/urgent-notice | wording | 2 | 0 (no manifest) |
| website/website-branding | ok | 0 (1 nit) | 0 |
| website/website-design | ok | 0 | 0 (no manifest) |
| website/website-domain | ok | 0 | 0 (no manifest) |
| website/website-editor-overview | wording | 5 | 0 (alt/viewport mismatch in ov-editor) |
| website/website-pages | ok | 0 | 0 |
| website/website-search | ok | 0 | 0 (no manifest) |
| website/website-sections | ok | 0 (1 nit) | 0 (no manifest) |

Cross-cutting: three articles claim a late-posted row shows "Overdue for a year" (compliance-dashboard L46, compliance-score L26, fix-compliance-gaps L42-44, posting-requirements L49); two claim there is no Not-applicable control on Compliance (dashboard L56, fix-gaps L28). No screen described in either section is gone. No manifest has past-dated fills.

## Help audit, group C (manager: account, announcements, board, building, documents, emergency, esign, getting-started)

Paths below are relative to `apps/web/src/` unless noted. Today = 2026-12-14. No manifest fill carries a date, so there are no past-dated fills to flag.

Cross-cutting (affects several articles)
- Shared failure in building manifests: every `section[aria-labelledby="...-heading"]` / `#...-heading` selector is dead. Grep for `insurance-summary-heading`, `wind-mitigation-heading`, `reserve-transparency-heading`, `storm-damage-heading` across `apps/web/src` returns nothing. `SectionHeader` (packages/ui/src/components/shared/section.tsx:40) only sets an `id` when a caller passes one, and these pages pass none.
- The `Clone` / `Archive` buttons on e-sign template pages now sit inside a "More" dropdown (template-detail-client.tsx:306-346), so every manifest step that does `waitFor role=button[name="Clone"]` will time out.

---

### manager/account/delete-account
Verdict: ok
- Every label checks out: **Delete My Account** (components/settings/account-settings-client.tsx:448-451), **Confirm Deletion** (:514), **Cancel Deletion** (:431), **Delete anyway** (:604), the "Type DELETE to confirm" field (:480), "Confirm your identity" -> **Confirm** (components/auth/reauth-modal.tsx:62,89), and "N days remaining in cooling period" (:411). The account page is on the settings template.
- Line 8: the path "initials -> Settings -> Account" matches (profile-menu.tsx:107; settings-menu.ts "Account"). You could add "or Account in the settings menu"; optional.
#### Manifest
- No suspect selectors. `role=textbox[name="Type DELETE to confirm"]` matches the label text exactly.

### manager/account/notifications
Verdict: ok
- Labels verified in components/settings/notification-preferences.tsx: Email frequency (:138), Immediate/Daily digest/Weekly digest/Never (:152-155), Announcements, Meeting notices, In-app notifications, Calendar event reminder timing (:205), Meetings, Community assessment due dates (:258), Save Preferences (:272), "Preferences saved." (:131).
- Line 18: "Where your plan includes the insurance hub, you can also turn Insurance alerts on or off." Code also requires a manager: `showInsuranceAlerts={membership.isAdmin && features.hasInsuranceHub}` (app/(authenticated)/settings/page.tsx:126). Suggest "As a manager, where your plan includes the insurance hub...".
- Line 32 bell and "View all notifications" / "Mark all read" / "Unread only": verified (notification-dropdown.tsx:32,72; notifications-page-client.tsx:191,209).
- Line 6: "Select **Notifications** in the settings menu" is true, but on `/settings` it is an in-page jump link (settings-menu.ts section()). Fine.
#### Manifest
- No suspect selectors. `ntf-center` waits for `role=button[name="Mark all read"]`, which the toolbar always draws (notifications-page-client.tsx:209).

### manager/account/profile-password
Verdict: ok
- Full Name, Email (read-only, "Contact support to change your email address."), Phone (optional), Save Changes, Current Password, New Password, Confirm New Password, Update Password: all match account-settings-client.tsx:205-335. The Profile/Password headings are `h2` from `SectionHeader`.
- Line 16 step 3 "Select Save Changes: takes effect right away": the button is disabled until the form is edited (`!profileDirty`, :252). Optional addition.
#### Manifest
- No suspect selectors.

### manager/announcements/post-announcement
Verdict: wording
- Line 48: "To remove one, select **Delete** on it and confirm; you can bring it back with **Show deleted**, then **Restore**." List rows carry no Edit/Delete/Restore any more (announcement-list.tsx:5-6). Edit, Delete and Restore are header buttons on the announcement's own page (announcement-detail-actions.tsx:78-110). **Show deleted** is a header link on the list (announcements-list-page.tsx:56). Fix: "Open the announcement and select **Edit** to change it, or **Delete** to remove it (then confirm). To bring one back, select **Show deleted** at the top of Announcements, open it, then select **Restore**."
- Line 16: "It is at the top right of Announcements": correct, a link-button in the page header. The button is hidden for non-writers.
- Line 26-28: the audience options are filtered by community type. Apartments get no **Owners only** or **Board members only** (announcement-composer.tsx:63-75). Only matters if this article is shown to apartment managers; wrap in `<OnlyFor types="condo_718 hoa_720">` or add a sentence.
- Line 40: "emailed based on each person's settings": unchanged.
#### Manifest
- `div.space-y-2:has(> #announcement-title)`, `div.space-y-2:has(> #announcement-audience)` (announcement-composer.tsx:207,236) and `div:has(> #announcement-pinned)` (:253): currently resolve, but they depend on the `space-y-2` class. Brittle: swap to `role=textbox[name="Title"] >> xpath=..` style or add a stable data attribute.
- `role=button[name="Publish announcement"] >> xpath=..`: ok (submitLabel :128).

### manager/board/board-forum
Verdict: ok
- Board tabs (Polls / Forum / Elections) are ink-underline tabs in the `tabs` slot (components/board/board-chrome.tsx:57-124), so "Open **Board**, then **Forum**" is right.
- New Thread (board-forum-panel.tsx:58), Title, Body, Create Thread (create-thread-dialog.tsx:64-84), Pin/Unpin Thread and Lock/Unlock Thread (forum-thread-detail.tsx:138,146), Post Reply (:270), Delete reply (:209), 8,000 limit (:252): all verified.
- Pin/Lock/Delete reply live on the thread's own page, and the article already says "Open the thread", so no change.
#### Manifest
- `nav[aria-label="Board sections"]` (board-chrome.tsx:101) exists. `nav[aria-label="Board sections"] + div` depends on the nav being a direct sibling of the `[data-page-grid]` div in page-layout.tsx:106-111. It works today but is brittle. Better: `['nav[aria-label="Board sections"]', 'section[aria-label]']`, or `[data-page-grid]`.
- `#thread-title`: the real id is `thread-title` (create-thread-dialog.tsx:64) -> ok.

### manager/board/create-poll
Verdict: ok
- Create Poll (header, or the first-run block when empty), Title, Description, Poll type with Single Choice / Multiple Choice, Add Option, 2-20 options, End date: all verified (components/board/polls/create-poll-dialog.tsx:70-157). Polls have no edit/close API (app/api/v1/polls has only route + vote/results/my-vote).
#### Manifest
- `role=dialog >> role=combobox` (pc-type): "Poll type" label has no `htmlFor` (create-poll-dialog.tsx:94) but the Radix trigger is still a combobox; first combobox in the dialog. Ok. `role=dialog >> input[placeholder="Option 1"]` ok (:129).

### manager/board/run-election
Verdict: ok
- Snapshot Eligibility (board-elections-panel.tsx:111), View Details (:262), Admin actions (election-admin-actions.tsx:60), Open Election / Close Election / Certify Results / Cancel Election, "Results document ID (optional)" (:165): verified. The "select the draft election to expand it" step matches the `article role="button"` card (:222-231).
- Line 8 callout: "the elections page says attorney review is required": the pending page says "Elections will appear after attorney review is complete." (board-elections-pending.tsx:29). Close enough; could quote it.
#### Manifest
- el-actions: `article[role="button"]:has-text("Draft")` works because the status word is "Draft" (board-elections-panel.tsx:34). `div.rounded-xl:has(> div > h3:text-is("Admin actions"))` matches election-admin-actions.tsx:58-60. Class-based, so brittle but resolves.
- el-results: `div.space-y-4:has(> div.rounded-lg > div > span:text-is("Quorum"))` resolves (election-results-section.tsx:48,72-74). It needs a closed or certified election, and the fixture supplies one (scripts/help-capture/fixtures.ts:500). Class-based; brittle.
- The Admin-actions box is inside the details dialog, so `scrollTo` is relative to the dialog scroller; fine.

### manager/building/insurance-hub
Verdict: ok (article), manifest broken
- Master Policy header + Add Policy (insurance-summary-section.tsx:211,205), dialog fields Policy type / Carrier / Expiry date / Coverage summary / Deductibles / Agent email (insurance-policy-form-dialog.tsx:118-187), Edit on the card (insurance-summary-section.tsx:147-149), wind-mitigation Inspection report / Form / Form revision / Inspection date / Valid until / Add Report (wind-mitigation-form-dialog.tsx:225-386): all verified.
- Line 15: "Add Policy is at the top right of Master Policy": true only once a policy exists. When empty, Add Policy is inside the empty state (:245). Fine.
- The second section's heading is "Wind Mitigation" (wind-mitigation-section.tsx:275), not "Wind-mitigation report". Optional.
#### Manifest
- BROKEN `section[aria-labelledby="insurance-summary-heading"]` (all three shots) and `#insurance-summary-heading`: no element has that id/attr (`<Section bare>` + `<SectionHeader title="Master Policy">`, insurance-summary-section.tsx:210-211). Fix: add `id="insurance-summary-heading"` to `SectionHeader` and `aria-labelledby` to `Section` in source, or select `section:has(h2:text-is("Master Policy")) >> role=button[name="Add Policy"]`.
- BROKEN `section[aria-labelledby="wind-mitigation-heading"]` (insm-wind): same pattern (wind-mitigation-section.tsx:274-275). Use `section:has(h2:text-is("Wind Mitigation")) >> role=button[name="Add Report"]`.
- `#wm-document:has-text("Choose an uploaded document")`, `role=dialog[name="Add wind-mitigation report"]`, `role=dialog[name="Add master policy"]`, `#pol-agent-email`: ids and titles are present.

### manager/building/reserve-register
Verdict: wording
- Line 17 (step 1): "Select **Add Asset**": still true, but the button is now in the page header (reserve-transparency-section.tsx:203-208), not on the cards. When the register is empty it moves into the empty state. Wording is fine; optional "at the top right".
- Line 5 / Figure: "years left, **Due this year**, or **Past expected life**": verified (:50-54).
- "select **Edit** on its card": still true (cards keep their own controls, :134-136).
#### Manifest
- BROKEN `#reserve-transparency-heading` (waitFor) and `section[aria-labelledby="reserve-transparency-heading"]` (rv-list): not in source. The section is now `<Section bare ... aria-label="Reserve Register">` (reserve-transparency-section.tsx:216). Fix: `section[aria-label="Reserve Register"]` and wait on `role=heading[name="Reserve Register"]`.
- rv-add: `role=dialog[name="Add reserve asset"]` and `#ra-year` ok.

### manager/building/storm-damage
Verdict: ok (article), manifest broken
- Report Damage in the page header (storm-damage-section.tsx:160), Status menu with Logged / Reviewed by management / Archived (types.ts:52-56, :100-108): verified.
#### Manifest
- BROKEN `#storm-damage-heading` and `section[aria-labelledby="storm-damage-heading"]`: the section is now `aria-label="Storm Damage"` (storm-damage-section.tsx:170). Fix: `section[aria-label="Storm Damage"]` / `role=heading[name="Storm Damage"]`.

### manager/documents/find-documents
Verdict: wording
- Line 12 (step 1): categories are now a filter row in the section toolbar, and the page has List / Board / Timeline ink tabs (document-library.tsx:510-523). Not mentioned anywhere; add "The page opens on the **List** tab."
- Line 20 (step 3): "Its preview opens beside the list." True at `xl` (1280px) and up only. Below that the list hides and a **Back to list** button appears (document-library.tsx:667,751). Add "On narrower screens it replaces the list; select **Back to list**."
- Line 23-26 (step 4): "Select **Download** above the preview": Download is a button in the inspector action row (document-inspector.tsx:165-167) and a link in the viewer header (document-viewer.tsx:296). Fine.
- Line 51: "A deleted document is in the **Board** view, in the **Deleted** column": true but "Board" is now a tab named **Board** beside **List**. Say "on the **Board** tab". Restore is in the inspector (document-inspector.tsx:167-172).
- Line 42: "Select **Unlinked**": this is a filter in the toolbar and it only appears for uploaders (document-library.tsx:633-642). Fine for a manager article.
#### Manifest
- `role=button[name="All"s] >> xpath=..`: QuickFilterTabs buttons; ok. `div.h-full.flex-col.rounded-md:has(h3)` (doc-viewer) matches document-viewer.tsx:264 but is class-based and brittle.
- `tr:has-text("Annual Budget")` and `role=button[name=/^Annual Budget/]`: depend on DocumentsTable rendering `tr`, and on the table title being a button; unverified but plausible.
- doc-cats-apt: `role=button[name="Rules"s]` - seed dependent, ok.

### manager/documents/organize-library
Verdict: ok
- Unlinked filter, "**—** in the **Category** column", Board view / Deleted / Restore, "no way to change a category": consistent with code. The same Board-tab wording tweak as find-documents (line 21).
#### Manifest
- `div.flex-wrap:has(> p:has-text("statutory records"))`: matches the toolbar filters div (document-library.tsx:613-616); class-based and brittle; the `<p>` text is `<b>N</b> statutory records`, so `has-text` still works.

### manager/documents/tenant-inspection-reports
Verdict: ok
- Tenant access section, "Tenants can view inspection reports" switch, "...decided to share them" (components/settings/access-settings-card.tsx:35-42; settings-page.tsx:144-150). Section also reachable from the **Tenant access** item in the settings menu (settings-menu.ts, hidden for apartments). Optional: "or choose **Tenant access** in the settings menu".
#### Manifest
- `text=has decided to share them` matches rendered text. Ok.

### manager/documents/upload-document
Verdict: ok
- **Upload Document** top right (document-library.tsx:500), upload panel opens in the body, **choose files** (document-upload-queue.tsx:253), **Add a description** (:600), `Post N now` (:329), **Save as draft** (:326), **Replace the old one** / **Keep both** (:451-452), **Confirm redaction before uploading** (redaction-attestation-field.tsx:50), **Replace file** (document-replace-file.tsx:53), **Take off the site** (document-posting-control.tsx:91), **Post now** (:137): all verified.
- Line 8: "The upload panel opens below it": it opens at the top of the page body under the header. Fine.
#### Manifest
- `role=button[name="Open upload panel"]` (aria-label, document-library.tsx:498) and `[data-page-header]` (shared/page-header.tsx:69): ok.

### manager/emergency/emergency-broadcast
Verdict: steps-wrong
- Line 18 (step 1): "There is no sidebar link. Press Ctrl+K ... choose Send Emergency Broadcast." Wrong: nav-config.ts has an **Emergency Alerts** item in the **Community** group (nav-config.ts:'emergency', label 'Emergency Alerts', visibility owner_or_admin, featureKey hasEmergencyNotifications), added by audit F-14. The list page header has a **Send alert** button (components/emergency/emergency-list-page.tsx:132-133; the list page title is "Emergency Alerts"), and the first-run block carries the same button. Suggested replacement: "Open **Emergency Alerts** in the sidebar and select **Send alert**. (Ctrl+K, type 'emergency', **Send Emergency Broadcast** still gets you there; feature-registry.ts:557.) The alert has four steps: Template, Compose, Recipients and Confirm." Also retitle the step "Select Send alert".
- Line 45-52 (step 6/confirm): the Confirm step now also has **Send now** / **Send later** radios and a **Send on** date field (BroadcastComposer.tsx:715-780; "Sends within 5 minutes after this time"). The article never mentions scheduling. Add one sentence, or note that **Send later** replaces the "I understand..." tick with a date.
- Line 22-26: step 3 field names verified: Severity, Title, Email body, SMS body, **Next: Recipients** (BroadcastComposer.tsx:503-569). Audience is a select only when the community offers more than "All residents" (:584-601); Channels SMS/Email (:606-640). Verified.
- Line 54-56 "View Delivery Report": button exists after send (BroadcastComposer.tsx:910); the persistent delivery report is the **Delivery** section on the alert's own page (emergency-detail-page.tsx:331; stats Total/Sent/Delivered/Failed, DeliveryReport.tsx:41-62). Mention that you can reopen it from the Emergency Alerts list: open the alert.
#### Manifest
- em-btn drives the command palette (`role=combobox[name="Search pages, actions, and settings"]` CommandInput.tsx:28; `role=dialog[name="Command palette"]` CommandPalette.tsx:453). Still valid, but the figure then contradicts the new step 1. Replace with a shot of the Emergency Alerts page header (`[data-page-header]`, highlight `role=link[name="Send alert"]`).
- `h2:text-is("Choose a Template")`, `#severity`, `#audience`, `h2:text-is("Confirm & Send")`, `role=button[name="Next: Recipients"]` / `"Next: Confirm"`, `label:has-text("I understand this will immediately alert") input` all resolve. `div.space-y-4:has(> h2:text-is(...))` are class-based wrappers (brittle).
- em-stats: `role=link[name="Hurricane Preparation Advisory"]` is the list-row title link (emergency-list-page.tsx:116-120), fixture dependent; `div.grid:has(> div > div:text-is("Delivered"))` matches DeliveryReport.tsx:50 (class based).

### manager/esign/esign-template
Verdict: wording
- Line 8 "E-Sign is in the sidebar under **Admin**": correct (NAV_SECTIONS Admin: compliance, directory, contracts, esign, audit-trail).
- Line 40-44 "Changing a template": **Edit Fields** is a header button, **Clone** and **Archive** are under **More** (template-detail-client.tsx:285-346), **Restore** is a header button on an archived template and also in More. All match.
- Template builder: "New Template" header link (esign-page-shell.tsx:121), step labels, Name / Type / Description, Add Role, Signer Role / Field Type headings (field-palette.tsx:84,128), Width/Height shown as "Width (% of page)" / "Height (% of page)" (builder/field-panel.tsx:145,154). Line 36 could say "Width (% of page)".
#### Manifest
- BROKEN (waitFor timeout): `role=button[name="Clone"]` in tpl-build, tpl-clone (and snd-form, snd-exp, see send-for-signature). Clone is a menu item inside the "More actions" dropdown, not rendered until opened. Fix: wait on `role=link[name="Edit Fields"]`, or on `role=button[name="More actions"]`.
- BROKEN tpl-clone `clipTo ... role=button[name="Archive"]`: Archive is a menu item. Open the menu first (`click role=button[name="More actions"]`), then clip to `role=menu`; alt text "Template page with Edit Fields, Clone and Archive" then holds.
- `h1:text-is("E-Sign")`, `role=tablist[name="View"]`, `role=link[name="New Template"]` (esign-page-shell.tsx:134,121,163), `role=region[name="E-sign templates"]` (templates-view.tsx:151), `h3:text-is("Field Type")`: ok. `div:has(> h3:text-is("Field Type")) button:has-text("Signature")`: fine but structure-dependent.

### manager/esign/send-for-signature
Verdict: ok
- Verified labels: Send Document (esign-page-shell.tsx:128), Send for Signing, Order (**Everyone at once** / **One after another, in order**, step-recipients.tsx:297-298), Expires after, Email each recipient their link, Ask each signer for a code..., Finish the Document and File in Documents (finalize-banner.tsx), Change Expiration, Cancel Request, Send Again, Download Signed Document (submission-detail.tsx), Send Reminder / Resend Invitation / Copy Link / Correct Details / More actions (request/signer-card.tsx), Send New Code, Let Through Without Code, Ask for Code Again, Emailed code.
- Tabs **Requests**, **Waiting on**, **Templates** (esign-page-shell.tsx:50-52) match the text.
#### Manifest
- BROKEN snd-form, snd-exp: `waitFor role=button[name="Clone"]` after opening a template (see esign-template). Replace with `role=link[name="Send for Signing"]` (template-detail-client.tsx:~297, header link).
- `#builder-signing-order`, `#builder-expiry`, `#builder-message`, `section:has(h2:text-is("Recipients"))`, `section:has(h2:text-is("How it goes out"))` (step-recipients.tsx:155,284) ok. `input[id^="recipient-name-"]` assumed ok.
- snd-track: `div.xl\:col-span-2` (submission-detail.tsx:269) resolves but is a layout class; brittle. `a[href^="/esign/submissions/"]:not([href*="/new"])` ok (request-row.tsx:170).

### manager/getting-started/getting-around
Verdict: steps-wrong
- Line 20 (Step 1): "On a phone, the same pages are tabs under the top bar; swipe along them, and **More** at the right holds the rest." Gone. The shell has one sidebar in three forms (components/layout/app-shell.tsx:16-18, app-sidebar.tsx, sidebar-list.tsx): full sidebar from 1280px (collapsible with the **Collapse sidebar** / **Expand sidebar** top-bar button, app-top-bar.tsx:73, `hidden xl:flex`), icon rail 768-1279px, and a drawer below 768px. The top bar's **Open navigation** menu button (app-top-bar.tsx:84-87, `xl:hidden`) opens the drawer; it shows on every width below 1280, so a phone and a tablet both use it. There is no tab row and no top-bar More menu (grep of components/layout confirms). Suggested replacement for the last sentence: "On a tablet the sidebar shrinks to a row of icons; select the menu button at the left of the top bar (**Open navigation**) to open the full list. On a phone, the same button opens the list as a drawer. On a wide screen, the **Collapse sidebar** button next to it folds the sidebar to icons."
- Line 20: groups are wrong. NAV_SECTIONS (nav-config.ts): no heading (Dashboard); **Community** (Documents, Meetings, Announcements, Board, Operations, Insurance, Reserves, Storm Damage, Emergency Alerts); **Management** (Leases, Move In/Out, Packages, Visitors, Payments, Website, Violations, ARC Requests); **Admin** (Compliance, Directory, Contracts, E-Sign, Audit Trail). **Violations** is under **Management**, not **Admin**. Payments and Violations are also visible to some residents, so "As a manager you also see Management" is loose. Suggested: "**Admin** has **Compliance**, **Directory**, **Contracts**, **E-Sign** and **Audit Trail**; **Violations** and **ARC Requests** are under **Management**." Group headings fold and unfold when selected (sidebar-list.tsx:160-185); worth a sentence. On the Essentials plan a root manager sees a trailing **More** group (nav-config.ts:704-731); mention it if needed.
- "Items marked **Pro**": the Pro pill is `PlanBadge variant="pro"`, hidden in rail form (sidebar-list.tsx:112-115). Selecting a locked row opens an upgrade dialog (app-sidebar.tsx:169). Fine, but add "(in the icon rail, the item opens an upgrade dialog)" if desired.
- Line 33-35 "Open help": top-bar **?** (`aria-label="Open help"`, app-top-bar.tsx:113-118) is `hidden md:flex`, so on a phone it is absent; the page header **Help** button is `Open help for this page` (shared/page-header-help-button.tsx:38). Article claim is correct. `?` key only on pointer devices (help-widget-provider.tsx:91-100): correct.
- Line 41 (Figure): help dialog: **Next: <title>** footer (help-docs-modal.tsx:335-338), **Browse all help** (help-docs-modal-search-panel.tsx:289), open-in-new-tab (`Open full help page`, :257), phone sheet (:363-373): correct. Nothing on a "help side panel".
- Line 43 account menu: **Settings**, **Help Center**, **Data Export**, **Log out**: verified (profile-menu.tsx:107-157). It also holds **Switch Community** / **Add Community** for some users.
- Line 26 search: **Search documents, residents, meetings** button and ⌘K (app-top-bar.tsx:97-103): verified.
#### Manifest
- gs-nav-m: `role=navigation[name="Main navigation"]` (sidebar-list.tsx:153) exists; at the default desktop viewport it captures the full sidebar, so the "-m" suffix and the article's "On a phone" framing no longer match. If a phone shot is wanted, capture the drawer: click `role=button[name="Open navigation"]` at a 375px viewport, then clip to `role=dialog`. Check the drawer role in app-shell.tsx.
- gs-help: `role=button[name="Open help"]` and `role=button[name=/account menu/i]` exist (app-top-bar.tsx:115; profile-menu.tsx:86). OK at md and up.
- gs-helppanel: `role=dialog >> role=heading[level=1]`: unverified; the dialog's sr-only `SheetTitle`/`DialogTitle` level not checked. Low risk.

### manager/getting-started/your-dashboard
Verdict: steps-wrong
- Line 11-13 "The status line ... The first card is a single sentence... Below it ... Next meeting": there is no first card. The one-sentence headline is the page header's description, with a status chip (**Up to date** / **Needs attention** / **Late items**) in the header (app/(authenticated)/dashboard/page.tsx:309-317; lib/dashboard/status-sentence.ts). The "N of 9 checklist documents are posted." line is `sentence.body`, shown as the description of the **Needs attention** section (:327-333). **Next meeting** is not a label any more: it is the meta line under the **Upcoming meetings** figure, "Next: <title>, <date>" (:300-303). Suggested: "The header of the page is a single sentence ... with a chip..., and the line under **Needs attention** says how many checklist documents are posted. The **Upcoming meetings** figure shows the next meeting's title and date."
- Line 45 (Quick actions): "At the top right, next to **Welcome**": there is no Welcome title; the header reads **Dashboard** (page.tsx:313) and has the **Upload document** button (:320). Under the cards is a **Quick actions** section with plain links, not buttons; "Sign" reads "Sign N documents" (lib/dashboard/quick-actions.ts:35). The section is `Quick actions` (components/dashboard/overview/quick-actions.tsx:19-20). Rewrite: "At the top right of **Dashboard**, **Upload document** opens your documents. The **Quick actions** section lists up to four shortcuts: **New announcement**, **Upload document**, **Schedule meeting** and, when signatures are waiting, **Sign 2 documents**."
- Line 49-51 "The numbers: A row of counts": it is the `KeyFigureBand` (page.tsx:296-298) with **Open violations**, **Open maintenance requests**, **Upcoming meetings** (lib/dashboard/quick-actions.ts:107-132). Add "at the top of the page", and "If a figure can't load it says 'Couldn't load', never 0".
- Line 20 "Needs attention ... **View all**": the link reads **View all in Compliance** (attention-queue-list.tsx:109). "The list shows six rows" (MAX_ROWS: unverified here, check `MAX_ROWS` constant). "**You're all set!**" matches empty-states.ts:114. Row tags **Overdue** / **Due this week** / **Coming up** match (:17), but rows with a deadline show a time-left chip instead.
- Line 24 "This week ... **Nothing scheduled**": verified (week-agenda-list.tsx:26).
- Line 62 **Recent Activity**: now titled **Compliance activity** (page.tsx:360-361), and only for people who can read it. Update.
- Line 64 "If the dashboard cannot load the to-do list or the week, it says so and asks you to refresh": verified (attention-queue-list.tsx:75; week-agenda-list.tsx:11).
- Line 68 Setup checklist: **Finish setting up your community** / **Strengthen your community** and the dismiss X: verified (components/onboarding/onboarding-checklist.tsx:137-139). It now sits at the bottom of the page (page.tsx:376-385), not at the top. Fix "appears at the top".
- Documents to Sign and Recent Announcements: verified; Documents to Sign is below Quick actions, "New announcement" is in the Recent Announcements header for writers (dashboard-announcements.tsx:27-35).
- Apartment section (line ~84): labels are now sentence case: **Occupancy**, **Lease expirations**, **Monthly revenue**, **Maintenance** (open requests) in a `KeyFigureBand` (apartment-metrics.tsx:33-77). Lease figures show only for managers. **Quick actions** section includes **Post Announcement** and **New Maintenance Request** (apartment-dashboard.tsx:49-66). Capitalisation fix only.
#### Manifest
- dash-m: `[data-page-template="canvas"] dl` (KeyFigureBand `<dl>`, key-figure-band.tsx:33). It now clips the figures, not the status card; alt "Status card with a one-sentence summary and the next meeting" no longer matches. Suggest `[data-page-header]` plus the `dl`, and a new alt.
- dash-attn: `section[aria-label="Needs attention"] > div:first-child` and `> ul` ok (attention-queue-list.tsx:57-59, :87).
- dash-week, dash-ann, dash-sign (`section:has(h2:text-is(...))`): ok (SectionHeader `h2`).
- dash-check: `role=region[name=/Setup checklist/]` ok (onboarding-checklist.tsx:143, `section aria-label`); only present for a community mid-setup, fixture dependent.
- dash-apt: `text=Occupancy` ok.

### manager/getting-started/community-digest
Verdict: ok
- "Send the digest to owners", **Community digest** card, weekly by default (components/settings/snowbird-digest-card.tsx:40,62-63,88). It sits under the **Notifications** section (settings-page.tsx:88-92). Step 1 path ok.
#### Manifest
- `text=Community digest` is a loose text match and may also hit the "owners receive it..." description or help text. Low risk; prefer `role=heading[name="Community digest"]` if the card title is a heading.

### manager/getting-started/manage-faqs
Verdict: ok
- "Manage your community's FAQs" link at the help center bottom beside **Contact support** (app/(help)/help/page.tsx:127-134); **Add FAQ** (page header), **Edit** / **Delete** on each row (components/help/help-faq-manage-client.tsx; code is the authority: this page deliberately keeps row Edit/Delete), form titled **Add FAQ** / **Edit FAQ**, **Question**, **Answer**, **Save FAQ** / **Save changes**, delete confirmation dialog: all verified. The page is on `PageLayout` list template titled **Manage FAQs**.
#### Manifest
- `role=button[name=/^Edit /]` matches the row `aria-label="Edit <question>"`. `role=heading[name="Edit FAQ"]` ok (SectionHeader). `role=button[name="Add FAQ"]` ok (appears once in header, or in the empty state).

---

### Summary

| Article | Verdict | # findings | # suspect selectors |
|---|---|---|---|
| account/delete-account | ok | 0 | 0 |
| account/notifications | ok | 1 | 0 |
| account/profile-password | ok | 1 (optional) | 0 |
| announcements/post-announcement | wording | 2 | 3 (brittle) |
| board/board-forum | ok | 0 | 1 (brittle) |
| board/create-poll | ok | 0 | 0 |
| board/run-election | ok | 1 (minor) | 3 (brittle, class-based) |
| building/insurance-hub | ok (manifest broken) | 1 (minor) | 2 broken patterns (4 uses) |
| building/reserve-register | wording | 1 | 2 broken |
| building/storm-damage | ok (manifest broken) | 0 | 2 broken |
| documents/find-documents | wording | 3 | 2 (brittle) |
| documents/organize-library | ok | 1 (Board tab wording) | 1 (brittle) |
| documents/tenant-inspection-reports | ok | 0 | 0 |
| documents/upload-document | ok | 0 | 0 |
| emergency/emergency-broadcast | steps-wrong | 4 | 1 (stale figure) + 3 brittle |
| esign/esign-template | wording | 2 | 2 broken (Clone, Archive) |
| esign/send-for-signature | ok (manifest broken) | 0 | 2 broken (Clone wait) + 1 brittle |
| getting-started/getting-around | steps-wrong | 3 | 1 (stale framing) |
| getting-started/your-dashboard | steps-wrong | 7 | 1 (stale alt) |
| getting-started/community-digest | ok | 0 | 1 (loose) |
| getting-started/manage-faqs | ok | 0 | 0 |

## Help audit, group D (maintenance, meetings, payments, pm, violations, resident/account, resident/announcements)

Source root: apps/web/src (paths below are relative to it). Today = 2026-12-14. Read-only audit.
Article paths: apps/web/src/content/help/<section>/<category>/<slug>.mdx. Manifests: scripts/help-capture/manifests/<section>/<category>/<slug>.json.

Biggest problems first: both violations manifests and both violations/ARC "sidebar under Admin" claims; announcements manifest; assessment manifest; the Operations "statuses cannot be changed" claim; the Meeting-records upload shot.

---

### manager/maintenance/dispatch-work-order
Verdict: steps-wrong
- L52 (callout): "request statuses cannot be changed from **Operations**". Wrong. A manager opens a request (row title, `components/operations/operations-hub.tsx:704-716` `openRequest`) into `RequestDetailSheet`, which shows a **Status** section with `StatusUpdateForm` for admins (`components/operations/RequestDetailSheet.tsx:48,68-74`; form offers only allowed next statuses, internal notes, resolution fields, `components/maintenance/StatusUpdateForm.tsx:26-60`). Fix: say managers open a request from **Requests**, then use **Status** to move it (and reply); keep "work orders cannot be marked complete in the app yet" (no UI hook calls `/api/v1/work-orders/[id]/complete`; work-order rows open nothing, `operations-hub.tsx:737`).
- L32 "If the work is in a unit, enter its **Unit ID**". The field is now a unit picker labelled **Unit (optional)** with options "No unit" / unit labels (`components/operations/WorkOrderCreateSheet.tsx:123-130`, `components/violations/ViolationUnitPicker.tsx:68-100`). Fix: "choose the **Unit** if the work is in one".
- L20 tab list omits **Amenities** (`operations-hub.tsx:85-91`). Also **All** exists only when both requests and work orders are on the plan (`:243-246`, `summaryEnabled`). Fix: "The tabs are **All**, **Requests**, **Work Orders**, **Reservations** and **Amenities**, depending on your plan."
- L26 "top right on the **All** and **Work Orders** tabs": true (`operations-hub.tsx:392-402`, rendered in PageHeader `actions` `:562`). On **Requests** the button is **Submit Request**; fine as written.
- L20 "Requests lists ... title, description and status": true (title button, `preview={request.description}`, status word, `:704-725`).

#### Manifest
No broken selectors found. `section[role="tabpanel"]` (comment at `operations-hub.tsx:593`), `role=tablist[name="Operations tabs"]` (`:572`), `h1:text-is("Operations")` (PageHeader title), `#wo-title/#wo-description/#wo-priority/#wo-vendor/#wo-notes` (`WorkOrderCreateSheet.tsx`) and `?create=work-order` (`:419`) all resolve. Soft: `form:has(#wo-title) button[type="submit"]` is structural but valid.

---

### manager/meetings/meeting-notices
Verdict: ok
- L31 "**Edit**, **Author Minutes** and **Delete** are at the bottom": true, plus **Record minutes** when eligible (`components/calendar/meeting-detail-modal.tsx:299-320`). Optional add. Delete still uses native `window.confirm` (`:64`), so a browser pane auto-cancels it; irrelevant to the article.
- L19/L49 deadline, notice window and status columns, **Compliance deadlines**: managers only (`meeting-schedule.tsx:173`, `meeting-detail-modal.tsx:195`). Article is the manager one, fine. Optional: the Status cell is now a TimeLeft chip ("5d left", "Posted 2d late") while notice is owed (`meeting-schedule.tsx:269-283`); worth one sentence.
- L17 "Open Meetings": sidebar label **Meetings** (nav-config.ts:127-128) but the page h1 is **Meetings & Calendar** (`meetings-page-shell.tsx:221`). Harmless.

#### Manifest
- mt-day: `button[aria-label]:has-text("Board Meeting")`. The day button's aria-label is only the date ("December 14, 2026", `components/calendar/month-grid.tsx:146`); the match works only through descendant text, which is hidden below `md` (`:196`, `hidden ... md:block`) and depends on the seed meeting title "Board Meeting" being in the current month. Fragile, not broken.
- mt-detail / mt-deadlines / min-author: `role=button[name="Board Meeting"s]` (exact-case seed title; the schedule title button, `meeting-schedule.tsx:202-208`). `role=dialog >> div.max-w-2xl` and `div.space-y-3:has(> div:text-is("Compliance deadlines"))` are class based but present today (`meeting-detail-modal.tsx:121,196-199`).
- mt-past: `div:has(> div > h2:text-is("Schedule"))` matches the Card (`meeting-schedule.tsx:311-313`); ok.

---

### manager/meetings/post-minutes
Verdict: wording
- L44 "In **Documents**, select **Upload Document** and choose **Meeting Records**". The button is **Upload Document** (`components/documents/document-library.tsx:498-500`, accessible name "Open upload panel"), but the panel heading is now "Upload documents" or "Add to <category>" (`components/documents/document-upload-queue.tsx:130-134`) and the **Category** select appears per file only after a file is added (`:499-515`, `aria-label="Category for <file>"`). Fix: "select **Upload Document**, add the file, then set its **Category** to **Meeting Records**."
- L70 (Figure caption) "shows ... their post-by date". The Minutes view now shows a TimeLeft chip for owed minutes (`meeting-minutes-list.tsx:129-141`, `basis="product_default"`), and the header badge reads "N sets owed" / "All posted" (`:163-167`). Fix: "shows ... how much time is left to post them".
- L24 "past meetings without minutes also have **Author minutes**": true (`meeting-minutes-list.tsx:142-149`). L56 "**Record minutes** ... **Approved on**": true (`meeting-detail-modal.tsx:309-316,355`; only for a held, board/budget meeting with no minutes, `:86-92`).
- L102 "**Edit** ... **Version History**": true (`documents/document-viewer.tsx:279,288`).
- L84 callout: "**Target post by**" shown on the meeting's Compliance deadlines (`meeting-detail-modal.tsx:206`); true.

#### Manifest
- min-upload: BROKEN. `div.rounded-md:has(> h2:text-is("Upload Document"))` no longer exists (panel is `Section` > `DocumentUploadQueue` > `div.space-y-4 > h2 "Upload documents"`, `document-library.tsx:527-537`, `document-upload-queue.tsx:229-231`); the `role=combobox` category select exists only per file row, so the click sequence cannot succeed with no file. Needs: attach a fixture file first (`setInputFiles`), then open `role=combobox[name=/^Category for /]`, choose option "Meeting Records".
- min-list: ok (`h2:text-is("Minutes")`, `meeting-minutes-list.tsx:162`).

---

### manager/meetings/schedule-meeting
Verdict: wording
- L21 "It is at the top right of the **Meetings** page": true once a meeting exists (`meetings-page-shell.tsx:222`). With no meetings yet the header button is hidden (`canWrite && !firstRun`) and the first-run guide offers **Schedule a meeting** and per-type **Schedule** buttons (`meetings-empty.tsx:66,78,93`). Fix: add "On a community with no meetings yet, select **Schedule a meeting** in the guide."
- L71 "a strip ... names it and its post-by time". The strip is "<title> · notice owed", a TimeLeft chip (time left + date), the window and meeting date, with **Open** and **Post notice** (`next-notice-strip.tsx:85-116`). **Post notice** then **Record it as posted** is correct (`:112,141`). Fix: "names it with the time left to post it".
- L27/L33 form labels **Meeting Type**, **Title**, **Start**, **End**, **Location**, **Agenda**, **This meeting will consider**, **A special assessment**, **Show the agenda on the public website**: all present (`meeting-form.tsx:405-577`). Type option order: Board, Annual, Special, Budget, Committee (`:427-431`).
- L89 warning under the times: true (`meeting-form.tsx:519-526`, `data-testid` + `role="status"`).
- New wording not in article (optional): the Schedule Status cell and the strip show the time-left chip; a late-recorded notice reads "Posted N late" (`components/shared/time-left.tsx:70-75`; `meeting-schedule.tsx:226`, "Notice posted N late").

#### Manifest
- mt-warn: TIME-SENSITIVE. Fill `2026-10-02T12:00` is now 73 days past. The warning still appears (`lib/meetings/notice-warning.ts:80-91`) but reads "the deadline to post notice passed 2 months ago" (shortfall vs `now`), which contradicts the caption "inside its notice window". Use a date computed at run time (for example now + 1 day at 12:00).
- mt-save: `role=dialog >> form >> div.border-t` class based but present (`meeting-form.tsx:597`).
- mt-create/mt-type/mt-form: `[data-page-header]` (`components/shared/page-header.tsx:69`) and `label:has(> span:text-is("..."))` all resolve.

---

### manager/payments/create-assessment
Verdict: wording
- L30 "**Assessments**, **Delinquency** and **Ledger** are next to it": a fifth tab **Refunds** (with a count when money is owed back) exists (`communities/[id]/payments/_components/AdminPaymentsTabs.tsx:53-59,116`). Fix: list **Refunds**.
- L62 "Select **Waive Late Fees** on a unit to remove its late fees": it now asks for a second click, **Confirm waive** (with **Cancel**) (`components/finance/delinquency-table.tsx:136-165`). Fix: "select **Waive Late Fees**, then **Confirm waive**."
- L34/L52 **Create Assessment** (header action, `assessment-manager.tsx:144`), dialog fields **Title**, **Description (optional)**, **Amount ($)**, **Frequency** (Monthly/Quarterly/Annual/One-Time), **Due Day**, **Late Fee ($)**, **Grace Days** (default 15), **Active** on Edit: all true (`:500-590,781-789`). Card **Edit** (`:253`), line items **Generate charges** and **Due date** (`one-time-charges.tsx:123,136`): true. A community with no assessments sees the first-run hero instead of the header button (`:132-137`), fine.

#### Manifest
- as-lines: BROKEN. `div[role="button"]:has(h3:text-is("Monthly Maintenance Assessment"))` matches nothing; the card is a plain `div` with an `h3 > button[aria-pressed]` (`assessment-manager.tsx:211-229`). Use `role=button[name="Monthly Maintenance Assessment"]`. Also `th:text-is("Late Fee")` fails: header is "Late fee" (`:344`, and `hidden md:table-cell`); `:text-is` is case-sensitive.
- as-form: `div.max-w-lg:has(h2:text-is("Create Assessment"))` no longer matches: Dialog width is `sm:max-w-[35rem]` (`packages/ui/src/components/ui/dialog.tsx:55-56`), no `max-w-lg`. Use `role=dialog`. Same for `h2:text-is("Create Assessment")` wait target: DialogTitle renders an h2 (Radix), so the wait is fine.
- as-late / as-save: `div.grid.grid-cols-3:has(input[placeholder="25.00"])` and `input[placeholder="350.00"]` still resolve (`:552,574`), but they are class and placeholder based; placeholder text is the only handle because the labels use generated ids.
- as-create: `div.flex:has(> div > h2:text-is("Assessments"))` resolves (SectionHeader, `packages/ui/.../section.tsx:38-45`).
- as-delinq: ok (`Days overdue` header, `delinquency-table.tsx:88`).

---

### manager/payments/online-payments
Verdict: ok
- L25 "**Settings** is in your account menu at the top right": true (`components/layout/profile-menu.tsx:105-110`, trigger labelled "<name> account menu"). Then **Payments** in the settings menu: true (`lib/settings/settings-menu.ts:102`, admins only).
- L25 **Connect with Stripe** / **Resume Setup**, **Connected**, **Charges**, **Payouts** active: true (`components/finance/connect-status.tsx:35-51,165-166`; the "Active/Pending" words are StatusGlyph).
- L31 fee text (about 3% card, 0.8% bank, association absorbs): matches `fee-policy-settings.tsx:112-118`.

#### Manifest
No broken selectors. `section:has(h2:text-is("Stripe connection"))` and `"Fee policy"` resolve (`connect-status.tsx:123,133`, `fee-policy-settings.tsx:47`); `div:has(> div > div:text-is("Association absorbs fees"))` matches the SectionRow line (`section.tsx:120-129`).

---

### manager/pm/billing
Verdict: ok
- Labels verified: **Current plan** (`components/settings/billing-page-client.tsx:280`), **Billing actions** (`:322`), **Change plan** (`:326`), **Manage subscription**, **View invoices**, **Update payment method**, **Cancel subscription**, each with an **Open** button (`:214-229`), **Past Due** (`:60`), **Payment failed** banner (`:240`), **Review change** / **Confirm change** and the password prompt (`change-plan-form.tsx:291,345,324`).
- L14 "open **Settings** and select **Billing**": Billing is in the settings menu for roles that `canViewBilling` (`settings-menu.ts:101`). Fine.

#### Manifest
No broken selectors. `section:has(> div > div > h2:text-is("Current plan"))` matches Section > SectionHeader div > div > h2.

---

### manager/pm/bulk-send
Verdict: ok
- L18 steps verified: **List view** radio (`components/pm/ViewToggle.tsx:47,55`), bar "N selected" with **Send announcement** and **Upload documents** (`communities/BulkActionBar.tsx:32-38`), phone **More portfolio tools** (aria-label, MoreHorizontal icon, `PortfolioTools.tsx:55-58`) with **Select communities** (`:66`). All still true.
- L24 **Title**, **Body**, **Audience**, **Pin this announcement**, **Review & Send**, **Confirm & Send** (`BulkAnnouncementDialog.tsx:173-236,164`); L36 **Files**, optional description, **Review & Upload**, **Confirm & Upload** (`BulkDocumentDialog.tsx:192-236,183`). True.
- Minor: the checkbox column is hidden below `md` unless select mode is on (`communities/CommunityTable.tsx:141`), consistent with the phone note.

#### Manifest
No broken selectors. `role=radio[name="List view"]`, `role=region[name="Bulk actions"]` (`BulkActionBar.tsx:25-26`), `role=dialog[name="Bulk Announcement"]` (`BulkAnnouncementDialog.tsx:123`), `#bulk-ann-title` all resolve. (The `/^Bulk announcement/` regex mentioned in the brief is not in this manifest; it uses the exact "Bulk Announcement".) pm_admin has 3 communities, so the "gallery" tier plus clicking **List view** gives the grouped table; `table tbody >> role=checkbox` resolves.

---

### manager/pm/onboard-community
Verdict: ok
- L20 **Add Community** top right and in the account menu: true (`PmDashboardClient.tsx:334-347`, `profile-menu.tsx:129-138`); on a phone it is an icon button with aria-label "Add Community".
- L26 fields: **Community name**, **Plan**, **Community type**, **Subdomain**, **Unit count**, **Continue to Payment**, **Community added** confirmed (`add-community-modal.tsx:151-328`, `CommunityAddedModal.tsx:47`). The dialog also has a **Time zone** select and ZIP, and the Plan select comes before Community type; article lists neither. Optional.

#### Manifest
No broken selectors (`role=dialog[name="Add a Community"]`, `#add-community-name`, `#add-community-plan`, `Continue to Payment`).

---

### manager/pm/portfolio-reports
Verdict: ok
- L14 **Reports** in the toolbar, **More portfolio tools** on a phone: true (`PortfolioTools.tsx:32,38-49`). Reports is also a sidebar row on portfolio pages (`nav-config.ts:424-427`); optional mention.
- L20 tabs **Maintenance, Compliance, Occupancy, Violations, Delinquency**, **All Communities**, **Apply**: true (`reports/PmReportsClient.tsx:75-80`, `ReportFilters.tsx:130,180`). L26 **Export CSV** on the table, filters in the URL: true (`ReportFrame.tsx:149`, `ReportFilters.tsx:125`; `shared/csv-export-button.tsx:41`).

#### Manifest
No broken selectors (`role=tablist`, `Apply`, `Export CSV`).

---

### manager/pm/portfolio
Verdict: wording
- L41 "**PropertyPro** at the top left goes there from Reports and Templates". There is no PropertyPro link at the top left now. On portfolio pages the sidebar switcher reads **All communities** (`components/layout/sidebar-tenant-switcher.tsx:62`), the sidebar has a **Communities** row (`nav-config.ts:403-406`), and the breadcrumb root on `/pm/*` is **Communities** (`shell-breadcrumbs.tsx:253-255`). Fix: "**Communities** in the sidebar (or the first breadcrumb) goes there from Reports and Templates."
- L41 "first link in the breadcrumb at the top of every community page": only when you manage more than one community (`shell-breadcrumbs.tsx:81-86,260-263`); with one it is the community name. Fix: add "when you manage more than one community".
- L41 "**Reports** and **Templates** are in the toolbar" true (and in the sidebar; Templates only with the plan, `PortfolioTools.tsx:33`).
- L27 "**All**, **Needs attention** and **Has overdue dues**": the third tab appears only while some community has overdue dues (`communities/CommunitiesToolbar.tsx:180-183`); with one or two communities there are no tabs at all (`:194`). Fix: "**Has overdue dues** appears when any community has overdue dues".
- L15 tiers verified (1-2 chooser, up to 8 gallery, 9-24 grouped list, 25+ table; `lib/pm/communities-page.ts:5-37`); **Card view** / **List view** buttons (`ViewToggle.tsx:46-47`); statuses **Needs attention / On track / Not tracked** and **Unpublished edits** (`communities-page.ts:44-48`, `communities/CommunityStatus.tsx:102`); **Website** button (`communities/CommunityCards.tsx:42`); **Search** with `/` (`CommunitiesToolbar.tsx:79-135`); **Type** select labelled "Type: All" etc. All true.

#### Manifest
No broken selectors. pm-back relies on `nav[aria-label="Breadcrumb"]` (`shell-breadcrumbs.tsx:193`) and a **Communities** link, which exists for pm_admin because it manages three communities. It would not exist for a single-community PM.

---

### manager/pm/roles-access
Verdict: ok
- L14 "open Settings and choose **Roles & access**": true, root manager only (`settings-menu.ts:105`). **Board**, **President** / **Member** / **Clear**, **Members**, **Promote to property manager**, **Property managers** **Revoke**, **Root manager** **Transfer root**: all present (`components/settings/RolesAccessClient.tsx:231-246,384-443,481-508,620-714`). Apartment hides **Board** (`:112`).
- Order on the page is Root manager, Property managers, Members, Board; article lists Board first. Cosmetic.

#### Manifest
No broken selectors (`section:has(h2:text-is("Board"))`, `"Members"`, `role=button[name="President"]`; buttons carry only `aria-describedby`, so the visible name is intact).

---

### manager/violations/arc-review
Verdict: steps-wrong
- L21 "It is in the sidebar under **Admin**". It is under **Management** (`components/layout/nav-config.ts:390` and the comment at `:387-389`). Only a Essentials root manager's slim nav moves it under **More** (`nav-config.ts:697-728`). Fix: "under **Management**".
- L21 "The table lists title, project type, unit, status and submitted date". There is no table; it is a list of rows: status glyph and word, the request title as a link-styled button, a one-line preview, and meta "project type · unit · date" (`components/violations/ArcSubmissionsTab.tsx:153-183`). Fix: describe rows.
- L21 "Use the tabs to show **Submitted**, **Under Review**, **Approved** or **Denied**": these are filter tabs above the list (QuickFilterTabs, ink, with counts) plus **All** (`ArcSubmissionsTab.tsx:44-50,133-144`). Fine, add **All**.
- L27 "Select **Review** on a request". There is no **Review** button; select the request's title, which opens the slide-over (`ArcSubmissionsTab.tsx:165-174,207-233`). Fix accordingly.
- L27/L33 inside the slide-over: **Mark under review**, **Record a decision**, **Review notes**, **Rule or covenant cited**, **Approve**, **Deny** all present (`ArcDecisionForm.tsx:117,126-148,182-213`).

#### Manifest
- arcr-queue: `waitFor table` BROKEN (no table; use `[data-page-header]` + `role=list` or the first title button).
- arcr-panel / arcr-decide: `role=button[name="Review"]` BROKEN (no such button; use the first record title button, for example `role=button[name=/<seed title>/]` or `ul >> button >> nth=0`).
- arcr-decide: `div:has(> h4:text-is("Record a decision"))` BROKEN: it is an `h3` (`ArcDecisionForm.tsx:117`). `#arc-review-notes` and `#arc-rule-reference` resolve.

---

### manager/violations/review-violations
Verdict: steps-wrong
- L20 "It is in the sidebar under **Admin**". It is under **Management** (`nav-config.ts:390`, item `violations-inbox`, label **Violations**, `:226-228`). Same slim-nav caveat as above.
- L20 "Statuses are ... **Hearing Scheduled**": label is **Hearing scheduled** (`lib/violations/vocabulary.ts:28`). Also the status filter is a row of tabs with counts, not a select; **Fined** appears only when fines are on (`lib/violations/violations-view.ts:72`, `violations-page-review.tsx:191-198`). Severity is a select ("Filter by severity"), dates are two date inputs (`:221-247`). Fix: "Use the status tabs, the severity menu and the date range."
- L20 omits the **Review** / **Mine** tabs (Mine only for people who also have a unit; `violations-page.tsx:157-167`). Optional.
- L28 "Select **New violation**": it is a link-styled button in the page header, shown only to staff (`violations-page.tsx:108-114`); it opens a separate page **Report a violation** (`report-violation-page.tsx:170`), not a form in place. Field labels there: **Resident's unit** (lowercase u), **Category**, **Severity**, **Description**, **Photos (up to 3)** (`:202,222-291`).
- L28 "Select **File Violation Report**": the submit button for staff reads **File report** (**Submit report** for residents) (`report-violation-page.tsx:345-350`). Fix.
- L34 "Select the violation in the list to open it, then **Send Notice**". Rows are now links (title) to a case page `/violations/<id>` (`violations-page-rows.tsx:59-65`); there is no in-list expansion. **Send Notice** is a primary button in the case page header (`ViolationDetailView.tsx:205-221,68`), which opens a form titled **Send Violation Notice** with **Notice notes (optional)** and a submit button **Send Violation Notice** (`ViolationStatusTransition.tsx:64-66,433`). Fix: "Select the violation to open its page, then **Send Notice** at the top right."
- L44 "choose the **Hearing Date**": label is **Hearing date and time (<time zone>)**, a datetime picker, with **Hearing Location (optional)** (`ViolationStatusTransition.tsx:280-281,305-306`). Default is 15 days out at 6 PM (`:125-127`), so the 14-day warning shows only when the date is changed.
- L44-48 action list per status verified (`ViolationDetailView.tsx:65-88`): Noticed = **Impose Fine** + **Schedule Hearing**; Hearing scheduled = **Impose Fine**, **Dismiss**, **Resolve**; Fined = **Resolve**; Reported = **Send Notice** only. Resolve/Dismiss titles are **Resolve Violation** / **Dismiss Violation** with **Resolution notes** / **Dismissal reason** required (`:77-86`). Fine fields (**Fine Amount ($)**, **Due Date**, **Fining committee**, **The fining committee approved this fine**, **I accept this disclaimer**) verified (`:323-402`).
- L52 "**Impose Fine** only appears when fines are turned on": true (`ViolationDetailView.tsx:88`).

#### Manifest (all five shots affected)
- vi-inbox: `button[aria-label^="Violation #"]` BROKEN (rows are `li` with a link, no such button); `select:has(option[value="hearing_scheduled"])` BROKEN (status is QuickFilterTabs). `input[aria-label="Filter violations from date"]` still resolves (`violations-page-review.tsx:238`).
- vi-new: `role=button[name="New violation"]` BROKEN: it is a link (`Button asChild` + `Link`), so use `role=link[name="New violation"]`.
- vi-notice / vi-fine / vi-hear: `button[aria-label*="— Noise"]` and `"— Unauthorized Modification"` BROKEN (no row buttons; rows are links with text "Noise · Unit 101"); `div:has(> button[...][aria-expanded="true"])` BROKEN. Rework: click `role=link[name=/Noise/] >> nth=0`, wait for `role=button[name="Send Notice"]` on `/violations/<id>`. `#fine-amount`, `form:has(#fine-amount)`, `fieldset:has(legend:text-is("Fining committee"))`, `#hearing-date`, `[data-testid="hearing-notice-window-warning"]` still resolve.
- vi-hear: `fill #hearing-date "2026-10-08"` is TWO problems: (1) `#hearing-date` is `type="datetime-local"`, so a date-only value is rejected by Playwright as malformed (needs `YYYY-MM-DDTHH:mm`); (2) the date is 67 days in the past, and the warning text would read "67 days inside the 14-day notice window" (`lib/violations/hearing-notice-warning.ts:41-52`) instead of the "inside 14 days" the caption implies. Compute a value like now + 5 days at 18:00.
- vi-fine: `button[aria-label*="— Unauthorized Modification"]` as above; the fine action also needs fines on for the community (seed).

---

### resident/account/delete-account
Verdict: ok
- All verified: **Account** page, **Delete account** section (`components/settings/account-settings-client.tsx:~388-392`), **Delete My Account**, type **DELETE**, **Confirm Deletion**, password step, banner "N days remaining in cooling period", **Cancel Deletion` (`:~410-455`). Path "initials > Settings > Account" is true (`profile-menu.tsx:105`, `settings-menu.ts:77`).
- Not covered (manager case): a root manager sees a second dialog "This leaves communities without a root manager" with **Delete anyway** (`account-settings-client.tsx:~550-610`). Irrelevant for a resident.

#### Manifest
No broken selectors (`role=button[name="Delete My Account"s]`, `role=textbox[name="Type DELETE to confirm"]`, `Confirm Deletion`).

---

### resident/account/export-data
Verdict: ok
- Verified: account menu **Data Export** (`profile-menu.tsx:141-146`), page **Data export** with **Quick CSV export** / **Download CSV export** (`components/settings/export-page.tsx:68`, `export-button.tsx:64`), **Confirm your identity** dialog with **Confirm** (`components/auth/reauth-modal.tsx:62,90`), **Full archive** / **Prepare full archive** / **Download part N** (`export-job-card.tsx:97,224,325`).
- L16 "As a board member you can export ... Other residents cannot": the page also admits managers (`settings-menu.ts:108-110`); fine for a resident article.

#### Manifest
No broken selectors (`button[aria-haspopup="menu"][aria-label$="account menu" i]`, `role=menuitem[name="Data Export"]`, `role=dialog[name="Confirm your identity"]`, `#reauth-password`).

---

### resident/account/notifications
Verdict: ok
- Verified: **Notifications** section in Settings (`settings-page.tsx:80-82`), **Email frequency** (Immediate, Daily digest, Weekly digest, Never), **Announcements**, **Meeting notices**, **In-app notifications**, **Calendar event reminder timing**, **Meetings**, **My assessment due dates**, **Save Preferences**, "Preferences saved." (`components/settings/notification-preferences.tsx:131-272`). Bell with **Mark all read** and **View all notifications** (`components/notifications/notification-dropdown.tsx:32,72`); page has type tabs, **Unread only**, **Mark all read** (`notifications-page-client.tsx:191,209`).
- L44 "Select the bell in the top bar": true on all widths (`app-top-bar.tsx:121`).

#### Manifest
No broken selectors (`role=combobox[name="Email frequency"]` is a native select with label; `Save Preferences`; `Mark all read`).

---

### resident/account/profile-password
Verdict: ok
- Verified: **Profile** (**Full Name**, **Email** read only, **Phone** optional, **Save Changes**) and **Password** (**Current Password**, **New Password**, **Confirm New Password**, **Update Password**) (`account-settings-client.tsx:201-355`); password rules 8+ chars, upper, lower, number, special (`packages/shared/src/auth/password-policy.ts:53-77`); **Forgot password?** on sign-in (`components/auth/login-form.tsx:119`).
- L24 "**Email** cannot be changed here": field disabled (`account-settings-client.tsx:218-228`).

#### Manifest
No broken selectors (`role=heading[name="Profile"s]`, `role=textbox[name=/Phone/]`; the label includes "(optional)").

---

### resident/announcements/read-announcements
Verdict: steps-wrong
- L22 "Select a title, or **View details**, to read the whole announcement". There is no **View details** control. Each row is a RecordRow whose title is the link (`components/announcements/announcement-list.tsx:98-111`, `RECORD_TITLE_LINK`). Fix: "Select a title to read the whole announcement."
- L22 "Your association pins urgent posts under **Pinned**": true; the group header is **Pinned**, the rest sit under **Recent** (`announcement-list.tsx:186-196`). Rows carry no per-row "Pinned" tag (only the detail page shows "Pinned", `announcement-detail-page.tsx:89-91`). Fix: mention **Recent**.
- L14 "owners, tenants, or, if you hold a board seat, the board": rows show a "Board only" mark (`announcement-list.tsx:107`); consistent.
- Nothing about search (`?q=`) or "Clear search"; optional.

#### Manifest
- an-list: `section:has(> h2:text-is("Pinned"))` BROKEN: the h2 sits inside the SectionHeader div, not directly under the `section` (`section.tsx:38-45`, `announcement-list.tsx:112-118`). Use `section:has(h2:text-is("Pinned"))`. `article >> nth=-1` BROKEN (rows are `li`; no `article`): use `li >> nth=-1` inside the Pinned section.
- an-pin: same section selector; `... >> article span:text-is("Pinned")` BROKEN (no per-row Pinned span). Highlight the **Pinned** SectionHeader (`h2:text-is("Pinned")`) or the first row title link instead.

---

## Summary

| Article | Verdict | Findings | Suspect selectors |
|---|---|---|---|
| manager/maintenance/dispatch-work-order | steps-wrong | 3 | 0 |
| manager/meetings/meeting-notices | ok | 2 (minor) | 3 (fragile) |
| manager/meetings/post-minutes | wording | 2 | 1 broken |
| manager/meetings/schedule-meeting | wording | 2 | 1 (past-dated fill) |
| manager/payments/create-assessment | wording | 2 | 3 broken (as-lines x2, as-form) |
| manager/payments/online-payments | ok | 0 | 0 |
| manager/pm/billing | ok | 0 | 0 |
| manager/pm/bulk-send | ok | 0 | 0 |
| manager/pm/onboard-community | ok | 0 (1 optional) | 0 |
| manager/pm/portfolio-reports | ok | 0 | 0 |
| manager/pm/portfolio | wording | 3 | 0 |
| manager/pm/roles-access | ok | 0 | 0 |
| manager/violations/arc-review | steps-wrong | 4 | 4 broken |
| manager/violations/review-violations | steps-wrong | 7 | 8 broken or invalid (all 5 shots) |
| resident/account/delete-account | ok | 0 | 0 |
| resident/account/export-data | ok | 0 | 0 |
| resident/account/notifications | ok | 0 | 0 |
| resident/account/profile-password | ok | 0 | 0 |
| resident/announcements/read-announcements | steps-wrong | 2 | 4 broken (both shots) |

No article describes a screen that no longer exists (no `screen-gone`). The "Cancelled" spelling does not appear in any of these articles (the only "Cancel" is Stripe's **Cancel subscription** action label).

## Help audit, group E (resident: board, building, documents, emergency, esign, getting-started, maintenance, meetings, payments, violations)

Audited 2026-12-14, read-only, against the worktree source. Paths are relative to `apps/web/src/` unless noted. `S` = `scripts/help-capture/manifests/resident/`.

Capture-harness facts used below (`scripts/help-capture/capture.ts`):
- `page.click/fill/waitForSelector` are NOT strict, so a role selector that matches two elements takes the first. `scrollTo`, `highlight` and `clipTo` use `.first().boundingBox()`.
- Viewport is 1440x900 and no resident manifest sets another. Every resident shot is desktop, but residents are mostly on phones. Phone captures would need a `viewport` on a few shots (flagged where it matters).
- `:text-is()` is case-sensitive. `section:has(> h2:...)` needs the h2 as a DIRECT child. `SectionHeader` (`packages/ui/src/components/shared/section.tsx:22-47`) wraps its `<h2>` in two divs, so that form never matches. `SectionGroup` renders an `<h3>` inside a `div > div`.
- Staleness: 52 of the 61 captured shots in this group are dated 2026-10-01, which is before the page-kit redesign. Only the dashboard, `gs-nav-r`, `gs-search`, `gs-help` and `gs-helppanel` shots are newer (11-02, 11-11, 12-10). Never captured: `doc-cats-apt`, `em-r`, `bal-clear`, `pay-form`. These match `FIRST-RUN.md`.
- No past-dated fills in this group. The fixtures use dates relative to now. One time-sensitive item is under meetings.

---

### resident/board/board-forum
Verdict: ok
- Every label checked: **New Thread** (`components/board/board-forum-panel.tsx:58`), **Title**/**Body** (`forum/create-thread-dialog.tsx:64,69`), **Create Thread** (:84), **Post Reply**, 8000 limit (`forum/forum-thread-detail.tsx:252,270`), **Locked**, own-reply delete (:198).
- The Board tabs are links in `nav[aria-label="Board sections"]` (`components/board/board-chrome.tsx:94-112`). "Open Board, then Forum" is still true. Sidebar **Board** opens Polls (`layout/nav-config.ts:145`).
#### Manifest
- None suspect. `nav[aria-label="Board sections"] + div` is the `data-page-grid` div that follows the tabs slot (`page-layout.tsx:103-110`), so it resolves. `#thread-title` exists.

### resident/board/cast-ballot
Verdict: ok
- All labels match: **View Details** (`board/board-elections-panel.tsx:262`), **Cast your ballot**, **Abstain**, **Review Ballot**, **Cast Ballot**, receipt, secret-ballot line (`board/elections/election-vote-form.tsx:112-222`). The missing Elections tab when attorney review is pending matches `board-chrome.tsx:92` and `board-elections-pending.tsx`.
#### Manifest
- `article[role="button"]` is still how the election card renders (`board-elections-panel.tsx:231`). The fixture titles exist (`scripts/help-capture/fixtures.ts:498-500`).
- Low risk: `role=button[name="View Details"]` is a non-exact substring match, and the card is itself `role=button`. If its content-derived name includes the inner button's text, the click can land on the card and collapse it. It captured on 10-01, so probably fine. Use `"View Details"s` to be safe.

### resident/board/run-election
Verdict: ok
- Verified: **Snapshot Eligibility** on a draft card (`board-elections-panel.tsx:264`), **Admin actions**, **Open Election**/**Close Election**/**Certify Results**/**Cancel Election** with Confirm, a results document ID and a reason up to 500 characters (`board/elections/election-admin-actions.tsx:60-228`), **Proxy delegations** with Approve/Reject/Revoke (`election-proxy-section.tsx:77`).
#### Manifest
- None suspect. `div.rounded-xl:has(> div > h3:text-is("Admin actions"))` matches (`election-admin-actions.tsx:57-60`). The Quorum selector matches (`election-results-section.tsx:48-74`). The draft fixture exists. Same low-risk "View Details" note as cast-ballot.

### resident/board/vote-poll
Verdict: ok
- Verified: Polls is the default Board tab, **Submit Vote** (`board/polls/poll-voting-section.tsx:128`), results shown after voting or at the end (`board-polls-panel.tsx:159-168`), open polls only (`hooks/use-board.ts:168`).
#### Manifest
- None suspect (`article:has(button:has-text("Submit Vote"))` resolves).

---

### resident/building/insurance
Verdict: ok (article); manifest broken
- Verified: sidebar **Insurance** for owners and managers only (`nav-config.ts:277`), **Master Policy**, **Request a Certificate for My Lender** disabled without an agent email (`insurance/insurance-summary-section.tsx:139-169`), dialog fields **Your unit / Lender / title company / Their email / Loan / reference number**, **Send request** (`certificate-request-dialog.tsx:125-167`), **Wind Mitigation**, **Download Report**, **Send to My Insurance Agent**, expiry warning (`wind-mitigation-section.tsx:131-201`).
#### Manifest
- `ins-card`: `#insurance-summary-heading` and `section[aria-labelledby="insurance-summary-heading"]` no longer exist. Grep finds that id nowhere in `src`, and `<SectionHeader title="Master Policy">` (`insurance-summary-section.tsx:211`) has no `id`. The waitFor times out. Fix: wait on `h2:text-is("Master Policy")` and clip to `section:has(h2:text-is("Master Policy"))`.
- `ins-wind`: `#wind-mitigation-heading` and its section selector are the same defect (`wind-mitigation-section.tsx:277`, no id). Fix: use `h2:text-is("Wind Mitigation")`.
- `ins-coi` is fine (dialog name "Request a certificate for my lender" matches `certificate-request-dialog.tsx:91`).

### resident/building/reserve-register
Verdict: ok (article); manifest broken
- Verified: sidebar **Reserves**, **Reserve Register**, "Due this year" / "Past expected life" / "N yrs left", "Expected end of life", cost and reserved figures (`reserves/reserve-transparency-section.tsx:46-128,199`). The not-a-reserve-study callout is still true.
#### Manifest
- `rv-list`: `#reserve-transparency-heading` and `section[aria-labelledby=...]` do not exist. The section is `<Section bare aria-label="Reserve Register">` (:216). Fix: wait on `section[aria-label="Reserve Register"]` and clip to it.

### resident/building/storm-damage
Verdict: ok (article); manifest broken
- Verified: sidebar **Storm Damage**, **Report Damage** at the top right (`storm-damage/storm-damage-section.tsx:158`; the empty state's button is "Report damage" at `storm-damage-empty.tsx:103`), dialog "Report storm damage" with **Location / Type of damage / Severity / When did it happen? (optional) / Description** (`storm-damage-form-dialog.tsx:99-178`), status "Logged" (`storm-damage/types.ts:53`), own reports only (`app/api/v1/storm-damage/route.ts:83-101`).
#### Manifest
- `st-btn`: `clipTo[0]` is `#storm-damage-heading`, which does not exist. It throws "clip target not visible". Fix: `h1:text-is("Storm Damage")` or `[data-page-header]`.
- `st-form` is fine.

---

### resident/documents/find-documents
Verdict: steps-wrong
- Line 20 "The newest documents are at the top." On condo/HOA the list starts with the gap rows ("No file on record") before the documents (`lib/documents/document-state.ts:164`). Suggested: "Records still waiting for a file are listed first, then documents."
- Line 26 "The results list each match's title; find it in the list below to open it." Each result is now a link that opens the document in the preview (`documents/document-search.tsx:30-37,86-96` sets `?doc=`, and `document-library.tsx:386-425` opens it). Suggested: "Select a result to open it."
- Line 26 "Select **Search** at the top of the page, type a word and select **Search** again." Correct (header button toggles to **Hide Search**, `document-library.tsx:454-463`; field placeholder "Search documents"). Add that the panel opens above the list.
- Line 32 "Its preview opens beside the list." Only from 1280px up. Below that the list is hidden and the preview replaces it, with **Back to list** (`document-library.tsx:~737-744` and the `hidden xl:block` class). Phone wording: "The preview opens in place of the list. Select **Back to list** to return." The viewer's own **Close preview** is hidden below `lg` (`document-viewer.tsx:314`).
- Line 38 "Select **Download** above the preview." Correct. `Download` is a button in the inspector (`document-inspector.tsx:165`) and a second link in the viewer header (`document-viewer.tsx:292`). Both are named Download. The figure alt "Download and Version History buttons" is fine.
- Line 50 "the **State** column shows whether each file is **On the public site** or **Owners only**." Wrong. The label is **On owner portal** (`documents/documents-table.tsx:39`). Other states: "Draft · owners can't see it", "Not linked", and gap rows show **Missing**. Suggested: "**On the public site** or **On owner portal**".
- Not described: the **List | Board | Timeline** tabs (`document-library.tsx:~494-510`; Timeline for owners only). Add one line: "Stay on **List**; **Board** and **Timeline** are other views."
- Lines 16-22: category pills are `QuickFilterTabs` (`document-category-filter.tsx:52-60`), "All" plus category names. Correct. They scroll sideways on a phone.
#### Manifest
- `doc-cats-apt` (role `tenant`, community `apartment`) can never run (no apartment resident persona, per `FIRST-RUN.md`). The article's `<Figure shot="doc-cats-apt">` has no image.
- `doc-row` / `doc-dl` / `doc-viewer`: `role=button[name=/^Annual Budget/]` is anchored. The seed title is `<community name> Annual Budget` (`packages/db/src/seed/community/seed.ts:141`), i.e. "Sunset Condos Annual Budget". It captured on 10-01, so verify against the seeded titles. Safer: `/Annual Budget/`.
- `doc-search` click/fill/click order is OK: after opening, the header button is "Hide Search", so exact `"Search"s` hits only the submit button.
- Stale shots: `doc-cats`, `doc-search`, `doc-row`, `doc-dl` and `doc-viewer` were captured 10-01, before the Documents redesign (List/Board/Timeline tabs, record table). Recapture.

---

### resident/emergency/emergency-alerts
Verdict: ok
- Verified: Settings via account menu (`layout/profile-menu.tsx:105-110`), **Text alerts** section (`settings/settings-page.tsx:104-110`, only when `smsAvailable`, matching "If you do not see Text alerts..."), group "Emergency text alerts", **Verify Phone Number**, code, consent checkbox (`settings/sms-consent-form.tsx:100-212`). Emails bypass preferences (`lib/services/emergency-broadcast-service.ts:8-9`).
- Optional addition: owners also have **Emergency Alerts** in the sidebar (`nav-config.ts:310-320`, owner or manager) to read past alerts. The article never says so.
#### Manifest
- `em-r` selectors are right: `h3:text-is("Emergency text alerts")` and `div:has(> div > h3...)` match `SectionGroup`. It is uncaptured because it needs `SMS_DISPATCH_ENABLED` (already known). The image is missing, and the surrounding section is now `<h2>Text alerts</h2>`.

---

### resident/esign/sign-document
Verdict: ok (article); manifest broken
- Verified: dashboard **Documents to Sign** with expiry text and **Sign now** or "Waiting for X to sign first" (`dashboard/dashboard-esign-pending.tsx:50-87`), **Confirm it's you / Email Me a Code / 6-digit code / Continue / Send a New Code** (`esign/sign/code-gate.tsx:133-236`), **Message from** (`signing-notices.tsx:45`), **Type / Draw / Upload**, 3 MB (`signature-capture.tsx:62-64,408`), **Change signature** (`signing-document.tsx:77`), **Finish**, **Decline** / **Decline to sign**, **You signed**, **Download Your Copy**, **This link does not work** (`app/sign/.../page.tsx:644`), **Waiting for another signer** (:784). The apartment dashboard also shows the card (`dashboard/apartment-dashboard.tsx`).
#### Manifest
- `sg-field`, `sg-modal`, `sg-finish`: `waitFor text=Signing as:` never matches. The header reads "Signing as {name} · {email}" with no colon (`esign/sign/signing-header.tsx:28`). Fix: `text=/Signing as/`. Three shots fail.
- `sg-finish`: `clipTo div.sticky.bottom-0`. The bar is a `<footer className="sticky bottom-0 ...">` (`signing-footer.tsx:37`). Fix: `footer.sticky`.
- `sg-card`: `scrollTo` and `clipTo` use `section:has(> h2:text-is("Documents to Sign"))`, and the h2 is not a direct child. Fix: `section[aria-label="Documents to Sign"]` (`dashboard-esign-pending.tsx:52`). The `waitFor h2:text-is(...)` is fine.
- `div.absolute.inset-0 > button` still resolves (`signing-document.tsx:51` holds the field buttons directly). OK.
- Fixture dependency: the owner needs a pending signature from the demo seed. `fixtures.ts` has no e-sign rows, so it relies on `seed-demo.ts` e-sign data. Confirm one is pending for the owner.

---

### resident/getting-started/community-digest
Verdict: ok
- Verified: **Community digest**, **How often you receive it**, Weekly/Monthly/Off, "Saved as soon as you choose" (`settings/snowbird-digest-card.tsx:40-100`). The card sits under **Notifications** on Settings (`settings-page.tsx:91-95`).
- The off-state text is "The community digest isn't turned on yet." (:99). The article says the card "says the board has not turned on the community digest yet". The meaning is right and the wording is loose. Suggested: quote "isn't turned on yet".
#### Manifest
- The `clipTo` regex `/turned on the community digest/` does not match the real off-state text. It only matters if the digest is off. The fixture turns it on. Change to `/How often you receive it|isn't turned on yet/`.
- The combobox name resolves via `Label htmlFor="snowbird-cadence"` (:77,84). OK.

### resident/getting-started/getting-around
Verdict: steps-wrong
- Line 19 "On a phone, the same pages are tabs under the top bar; swipe along them, and **More** at the right holds the rest." Gone. There is no tab row and no More. `layout/app-top-bar.tsx:1-11` says: below 768px the bar is menu button, community name, search icon, bell, profile. The sidebar wrapper is `hidden md:block` (`layout/app-shell.tsx:260`) and the drawer is a Sheet opened by the menu button (`aria-label="Open navigation"`, `app-top-bar.tsx:78-88`). From 768 to 1279px the sidebar is an icon rail, and the menu button also opens the drawer. Replacement for the last sentence of the step: "On a tablet the sidebar shrinks to icons. On a phone it is hidden: select the menu button (three lines) at the left of the top bar to open the full list, then choose a page."
- Line 19 **Report Violation** no longer exists. The sidebar item is **Violations**, under **Management** (`nav-config.ts:225-232`). Reporting is a button on that page. Also worth listing now: **Insurance**, **Reserves**, **Storm Damage**, **Emergency Alerts**, **ARC Requests**, and the group headings **Community** and **Management** (`nav-config.ts:384-398`), which are foldable (`layout/sidebar-list.tsx:160-175`).
- Line 25 "The search bar at the top of every page". On a phone it is an icon with no text (`app-top-bar.tsx:93-104`). Suggested: "The search bar (a magnifier on a phone)". The list matches `lib/search/group-config.ts:22-32` (Documents, Announcements, Meetings, Maintenance, Violations, plus pages).
- Line 31 "Select the **?** button at the top right ... On a phone, use **Help** in the page's header." Correct. The top-bar button is `hidden md:flex` (`app-top-bar.tsx:114`) and the page-header **Help** button always shows (`shared/page-header-help-button.tsx:36-46`). The **?** key is real (`help/help-widget-provider.tsx:97`).
- Line 39 help window: Dialog on desktop, bottom Sheet on phone (`help/help-docs-modal.tsx:362-398`). **Next: <title>** footer (:325-340), search behind a magnifier toggle (:245), "Open full help page" icon (:257), **Browse all help** (`help-docs-modal-search-panel.tsx:289`). Accurate. "Use the search at the top" could say "select the magnifier".
- Line 43 account menu (`profile-menu.tsx`): **Settings**, **Help Center**, **Switch Community** (only with 2 or more communities), **Data Export**, **Log out**. Article omits Switch Community. Data Export is shown to everyone but the page is board and managers only (`app/(authenticated)/settings/export/page.tsx:42-47`). Statement is correct.
#### Manifest
- `gs-nav-r`, `gs-search`, `gs-help`, `gs-helppanel` selectors all resolve (nav "Main navigation" `sidebar-list.tsx:153`; button name "Search documents, residents, meetings"). `Open help` matches both the top-bar button and the page-header "Open help for this page" (substring match), but non-strict `page.click` takes the first (top bar). Works, fragile. Use `"Open help"s`.
- Shots are desktop only. Add a 375px viewport shot for the new drawer, since the article's headline claim is about phones.

### resident/getting-started/join-community
Verdict: ok (article); manifest broken as reported
- Confirmed known defect: `lib/services/community-search-service.ts` filters `eq(communities.isDemo, false)` (~line 58, comment "Never surface demo/seed communities in public discovery"), and `scripts/seed-demo.ts:1689` seeds with `isDemo: true`. `fixtures.ts` never clears the flag. "Sunset Ridge" returns "No communities found" (`join-requests/community-search.tsx` empty state), so `waitFor text=Sunset Ridge Apartments` times out.
- Everything else in the manifest hangs off it: `gs-join-comm`, `gs-join-unit` (clicks the first **Request to join**), `gs-join-submit` (same, then fills the unit). Three of four shots fail. Only `gs-switch` is independent.
- Suggested fix: have `help:capture:fixtures` create a non-demo community (for example an `agent-` style condo called "Sunrise Palms Condominium", `is_demo=false`, local DB only) and search for that. Use a condo or HOA, not the apartment: for an apartment `join-request-form.tsx:105-106` shows a static "Tenant" line instead of the **I am a(n)** Owner/Tenant select that step 3 describes. `gs-join-submit` only fills and highlights (no click), so no real request is sent. Check that the owner persona is not already a member of the fixture community (`lib/join-requests/eligibility.ts`).
- Other selectors are OK: `role=textbox[name="Search for your community"]` (`community-search.tsx:62-64`), `Request to join` (:113), `Unit identifier` (`join-request-form.tsx:86`), **Send request** (:135), `clipTo main`.
#### Article checks
- Line 22 "Let's get you connected" + **Join a community** is on `app/(authenticated)/select-community/page.tsx:113-120`. True. The page is a focus page (`join-community-page.tsx:40`).
- Steps 2-4 and the status words **Waiting for review / Approved / Not approved** (`my-join-requests.tsx:11-13`), 30-day wait (`eligibility.ts:31`) match.
- Not mentioned: the form has a **Back** button, and a green "Request submitted" banner appears afterwards (`join-community-page.tsx:43-50`).
- Line 60 "select the community name at the top of the sidebar". On a phone the sidebar is the drawer, and the name in the top bar is plain text. The switcher button is "Switch community, current: <name>" in the drawer header (`sidebar-tenant-switcher.tsx:95`). Suggested: add "On a phone, open the menu button first." The **Switch Community** menu item appears only for 2 or more communities (`profile-menu.tsx:120`).
- `gs-switch`: `role=button[name="Switch community"]` is a substring of the real name, and `text=All communities overview` exists (`sidebar-tenant-switcher-list.tsx:55`).

### resident/getting-started/your-dashboard
Verdict: steps-wrong
- Line 21 "The first card is a short sentence ... It also names the next meeting and when it is." There is no first card. The sentence is the page header description with a status glyph ("Up to date" / "Needs attention") (`app/(authenticated)/dashboard/page.tsx:303-322`). For a resident it is only "You're all caught up." or "N documents are waiting for your signature." (`lib/dashboard/status-sentence.ts:44-63`). The meeting line is built but never shown to residents (`attention-queue-list` gets `description` only when not a resident, page.tsx:~345). The next meeting appears as "Next: <title>, <date>" under the **Upcoming meetings** figure (page.tsx:~300). Rewrite: "Under the page title a sentence tells you whether you are caught up or have documents to sign. The **Upcoming meetings** figure names the next meeting."
- Lines 33-39 order. Actual order is: header sentence, then the row of counts (`KeyFigureBand`, a `dl`) first, then **Needs attention** (board only) beside **This week**, then **Quick actions**, **Documents to Sign**, **Recent Announcements** (page.tsx:324-376). The article puts "The numbers" after Quick actions and says "Below the schedule is a row of buttons". Quick actions are text links in a section of that name, not buttons. Move the counts section up, or drop the ordering words.
- Line 35 "With a board seat, a **Sign** button with a number also appears when documents are waiting." The link reads "Sign N documents" (`lib/dashboard/quick-actions.ts:33-38`). Board quick actions are Find a document, Report a problem, Sign N documents, Update my contact info. A board seat gets no "Ask for a repair" (:60-66), while the article lists it as a general example. Fine for residents (`:67-72`). Clarify "Ask for a repair (without a board seat)".
- Line 39 **Open violations**: for a resident it goes to the report form (`quick-actions.ts:113`), for a board seat to the violations list. Correct as written.
- Line 61 **Needs attention** with **View** on rows (`attention-queue.ts:146,180`): correct. Rows show a time-left chip or "Overdue / Due this week / Coming up" (`attention-queue-list.tsx:20-22`).
- Line 75 "A short setup checklist may appear at the top ... Select the **X** to dismiss it." It renders at the BOTTOM of the page (page.tsx:381-388), titled "Setup checklist for <community>". Dismiss is an **X** ("Dismiss checklist") plus an "I'll handle this later" link (`onboarding/onboarding-checklist.tsx:159-161,271`). Resident items are "Review your community's latest announcement", "Access a community document", "Update your notification preferences" (`lib/services/onboarding-checklist-service.ts:42-46`). Change "at the top" to "at the bottom".
- Line 71 apartment: the **Maintenance** figure (meta "open requests"), **Recent Announcements**, **Quick actions** with **New Maintenance Request** (`dashboard/apartment-metrics.tsx:34`, `apartment-dashboard.tsx:56-60`). Accurate. The apartment dashboard also shows **Documents to Sign** and nothing for **This week**.
- `StepByStep start={2}` and `start={3}` number steps from a figure with no step 1. Check that this renders sensibly after the rewrite.
#### Manifest
- Selectors resolve: `[data-page-template="canvas"] dl`, `section[aria-label="This week"]`, `section[aria-label="Needs attention"] > div:first-child` and `> ul` (`attention-queue-list.tsx:56-91`, `week-agenda-list.tsx:7`), `section:has(h2:text-is("Documents to Sign"))`, `Recent Announcements`.
- `dash-sign` needs a pending signature for the owner (same dependency as sg-card).
- All five shots were captured 11-02, before the 12-04 page-kit batches. Recapture.

---

### resident/maintenance/maintenance-request
Verdict: ok
- Verified: sidebar **Operations** opens the Requests tab by default, **Submit Request** top right (`operations/operations-hub.tsx:398-402,561`), the panel titled "Submit Request" holds the form with ids `#mr-title`, `#mr-unit-label`, `#mr-description`, `#mr-category`, `#mr-priority`, `#mr-photos`. Labels **Title / Apartment/Unit Number / Description / Category / Priority / Photos (max 5)**, categories, priorities low/normal/high/urgent, submit **Submit Request**, and status **Submitted** (`maintenance/SubmitForm.tsx`, `operations/RequestCreateSheet.tsx:32`, `lib/constants/status.ts:43`).
- Small: the panel's heading is "Submit Maintenance Request" (`SubmitForm.tsx:162`), the article says "A **Submit Request** panel opens". Fine.
#### Manifest
- None suspect. `h1:text-is("Operations")` is painted by `PageHeader` inside a `PageLayout`. `?create=request` opens the sheet (`operations-hub.tsx:260,423`).
- Captured 10-01. Recapture for the new Operations page.

### resident/maintenance/track-request
Verdict: wording (one factual error)
- Line 24 "Requests cannot be reopened or commented on." Half wrong. A resident can open their request from the list and write comments: the panel says "Follow progress and reply to management" (`operations/RequestDetailSheet.tsx:48`) and shows **Add a comment** / **Post comment** (`maintenance/CommentThread.tsx:107-149`). Residents see only non-internal comments (`app/api/v1/maintenance-requests/[id]/route.ts:101-102`). Reopening is indeed not offered. Suggested: "You can't reopen a request, but you can add a comment on it. Select the request in the list to see its status and replies. If the problem comes back after it is closed, submit a new request."
- The status email and notification claim is not verifiable from the UI. Left as is.
- The article has no steps. Add "Open **Operations**; the **Requests** tab lists your requests."
#### Manifest
- `section[role="tabpanel"]` is deliberate (`operations-hub.tsx:588-596`); `role=tablist[name="Operations tabs"]` OK. The fixture request exists.

---

### resident/meetings/meeting-notices
Verdict: ok (article); manifest has one broken shot
- Verified: page title "Meetings & Calendar", **Calendar / Schedule / Minutes** tabs (`meetings/meetings-page-shell.tsx:43-49,227`), **Upcoming / Past** (`meeting-schedule.tsx:317-326`), day panel with **Details** and "N attached documents" (`calendar/day-detail-panel.tsx:41-73`), **Agenda**, **Attached documents**, **Posted** in Minutes (`meeting-minutes-list.tsx:130`).
#### Manifest
- `mt-detail`: `waitFor text=Compliance deadlines` never appears for an owner. That block is rendered only when `canWrite` (`calendar/meeting-detail-modal.tsx:~195-200`). Fix: wait on `text=Attached documents`.
- `mt-detail`: `role=button[name="Board Meeting"s]` is an exact match, but the seeded titles are "Monthly Board Meeting" and "Quarterly Board Meeting" (`fixtures.ts:569,577`; the demo seed names are "<slug> Board Meeting (52-hour notice)"). Nothing matches. Fix: `role=button[name=/Board Meeting/]`.
- `mt-detail` time dependence: the `view=schedule` default range is **Upcoming** (`meeting-schedule.tsx:118`), and the "Monthly Board Meeting" fixture sits on the 15th of the current month at 23:00 UTC (`fixtures.ts:569-572`). Run it after Dec 15 and the meeting is under **Past**, so the button is not listed. Today is Dec 14, so it works for about a day. Click **Past** first, or move the fixture to the 28th.
- `mt-day`, `mt-views`, `mt-past` selectors OK.

---

### resident/payments/balance
Verdict: wording
- Labels are now sentence case: **Due date**, **Late fee**, **Paid on**, **Status**, **Amount**, **Total**, **Action** (`finance/payment-portal.tsx:704-711,784-790`). The article bolds **Due Date** and **Late Fee** (lines 18, 20). Fix the case. **Total**, **Current Balance** (summary card, :394), **Pending / Overdue / Partially paid** (:160-165) and **All caught up!** (:733) match.
- Line 18 "**Charges** are your regular assessments": there is no Charges column or label. Reword as plain prose.
- On a phone (below `md`) the Status, Amount and Late fee columns collapse under the due date (`payment-portal.tsx:704-722,745-750`). Row shows due date, status glyph, "$X + $Y late fee", Total. Say so.
#### Manifest
- `bal-up`: `th:text-is("Late Fee")` is case-sensitive and the header is "Late fee". Also `div.overflow-x-auto:has(th...)` does not exist, since `UpcomingAssessments` returns a bare `<table>` (`payment-portal.tsx:703`). Fix: wait on `th:text-is("Late fee")`, clip `table:has(th:text-is("Late fee"))`.
- `bal-clear`: community `hoa` is Palm Shores (Essentials, no finance), so you get the upgrade wall. Already listed as uncaptured. Needs a persona with a cleared balance on Sunset Condos, or a fixture that pays every charge.

### resident/payments/pay-dues
Verdict: wording
- Verified: **Current Balance / Total Due / Overdue Items** cards (`payment-portal.tsx:424-438`), **Upcoming** and **Payment History** tabs (:449-461), **Unit** picker (:406, 840), **Pay Now**, "Payment processing" (:753-765), "Make Payment" dialog (:532), **Pay $…** (`payment-dialog.tsx:429`), **Download PDF** (:475), the no-payments guidance banner "Online payments aren't available for this community." (:208).
- Line 29 mentions the tab list but not the Payments page's phone layout. Same collapse as above. No change needed.
- The tabs are plain buttons (`aria-current`), not role tabs. Does not affect the article.
#### Manifest
- `pay-now`: `thead:has(th:text-is("Late Fee"))` fails on case. Fix: `"Late fee"`.
- `pay-hist`: `th:text-is("Paid On")` fails ("Paid on"), and `div.overflow-x-auto:has(th...)` does not exist (bare `<table>`, :803-820). Fix: `th:text-is("Paid on")`, clip `table:has(th:text-is("Paid on"))`. `p:text-is("No payment history yet.")` is OK.
- `pay-form`: `div.max-w-lg:has(h2:text-is("Make Payment"))` has no `max-w-lg` class to hit. The dialog classes are `sm:max-w-[25rem]` etc. (`packages/ui/src/components/ui/dialog.tsx:42-57`). Fix: `role=dialog`. Also needs Stripe keys (known).
- `pay-cards`: `div.grid:has(> div > p:text-is("Total Due"))` resolves (`payment-portal.tsx:423-439`).
- `nav:has(button:has-text("Payment History"))` resolves (:448).

---

### resident/violations/arc-request
Verdict: steps-wrong
- Line 22 "**ARC Requests** is not in the sidebar for residents. Select the search bar ... choose **ARC Applications**." Wrong. **ARC Requests** is a sidebar item in **Management** for everyone on condo/HOA, tenants included (`layout/nav-config.ts:331-344`, comment: "Intentionally NO visibility gate"). The page is `ResidentArcRequests` titled "ARC Requests" (`violations/ResidentArcRequests.tsx:197`). Search still finds "ARC Applications" (`lib/constants/feature-registry.ts:386`), so the old route works, but the article's premise is false. Suggested: "Open **ARC Requests** in the sidebar. Select **New request** at the top right. If you have none yet, the page shows **Start a request** instead."
- Line 28 field labels match: **Title**, **Type of project**, **Other**, **What are you planning?**, **Estimated start/completion (optional)**, **Unit** (`ArcSubmissionForm.tsx:149-264`). **Submit request** (:277).
- Line 48 statuses (`arc-status.ts:23-29`) and **Committee notes** (`ResidentArcRequests.tsx:160-168`) match. **Withdraw** opens a native `window.confirm` (:63), which the browser pane auto-cancels. Design-rule debt, not an article error. Note for testers.
- Line 54 not-linked state: "Your account isn't linked to a unit yet" (`ArcNewRequestPage.tsx:47`). Fine.
#### Manifest
- `arc-new`, `arc-send`, `arc-mine`: all selectors resolve (`#arc-title`, `Submit request`, `[data-page-header]`).

### resident/violations/report-violation
Verdict: steps-wrong
- Lines 18-20 "Select **Report Violation** ... in the sidebar under **Management**." The sidebar item is **Violations** (`nav-config.ts:225-232`). Reporting is a button on that page: **Report a violation** (shown only once Mine has content, `violations/violations-page.tsx:107-123`), or **Report a violation** inside the "Nothing here yet" first-run block (`violations-page-mine.tsx:57-58`). The dashboard **Report a problem** quick action and the **Open violations** figure go straight to `/violations/report`. The page itself is titled "Report a violation". Suggested step: "Open **Violations**, then select **Report a violation**. You can also use **Report a problem** on your dashboard."
- Line 38 "Under **Photo Evidence**". The label is "Photos (up to 3)" (`violations/report-violation-page.tsx:291`). Limits (3 photos, 10 MB, JPEG/PNG/WebP/GIF, 4,000 chars) are right.
- Line 42 "**Submit Violation Report**" is now **Submit report** (:350) (**File report** for staff).
- Line 44 "Your report is listed under **Your reports** below the form". Wrong. After submit you go to Violations, **Mine** tab, with the banner "Report #N sent to the board." and the **Your reports** section (:133-137; `violations-page.tsx:125-137`, `violations-page-mine.tsx:78-94`). The form has no list under it. Fix: "You land on **Violations** with a confirmation. Your report is under **Your reports**."
- Line 32 category and severity labels match (`lib/violations/vocabulary.ts:11-47`), **Noise**, **Parking**, **Unauthorized Modification**, **Minor/Moderate/Major**. Severity is a radio group.
- Line 26 "Unit the report is about" and "(your unit)" match (`ViolationUnitPicker.tsx:100`).
- Line 64 daily limit 10 (`app/api/v1/violations/route.ts:~85-86`). OK. Line 70 not-linked state is on both the report page and the Mine tab. OK.
#### Manifest
- `vr-send`: `role=button[name="Submit Violation Report"]` no longer exists, so both the waitFor and the highlight fail. Fix: `"Submit report"`.
- `vr-cat`: `clipTo div:has(> #violation-severity)`. Severity is a `<fieldset>` of radios with no `#violation-severity`. Fix: `fieldset:has(input[name="violation-severity"])`.
- `vr-cat` / `vr-desc`: `#violation-category`, `#violation-description`, `div:has(> #violation-photos)` resolve.
- Captured 10-01, before the redesign. Recapture.

### resident/violations/review-violations
Verdict: wording (article mostly right); manifest broken
- Line 25 "On your **Dashboard**, select the **Open violations** count". It works (board gets `/violations`, `quick-actions.ts:113`), but the direct route is the sidebar **Violations**; a board seat lands on the **Review** tab (`lib/violations/violations-view.ts:23-35`). Add the sidebar path. Mention the **Review | Mine** tabs.
- Line 25 status names: now sentence case, **Hearing scheduled** (`vocabulary.ts:25`). The article bolds **Hearing Scheduled** twice (25, 42). Fix. Filters: status pills (`QuickFilterTabs`), "Filter by severity" select, from/to date inputs (`violations-page-review.tsx:191-250`). OK.
- Line 29 "Select the violation in the list to open it, then **Send Notice**". Correct. A row title is a link to `/violations/[id]` (`violations-page-rows.tsx:61-69`), and actions are header buttons there (`ViolationDetailView.tsx:205-221`). **Send Violation Notice** is the form title (`ViolationStatusTransition.tsx:64`). Next steps, **Hearing Date**, **Hearing Location**, **Fining committee**, resolution notes, dismissal reason, 14-day warning: all match.
- A manager has a **New violation** header button the article does not need.
#### Manifest (every shot is wrong)
- `vi-inbox`: waits on `button[aria-label^="Violation #"]` and clips `div:has(> div > button[aria-label^="Violation #"])`. Rows are no longer buttons with that label (`record-row.tsx` has no aria-label; the title is a `<Link>`). Highlight `select:has(option[value="hearing_scheduled"])`: status is now a `QuickFilterTabs` pill row, not a select. Fix: wait on `a[href^="/violations/"]`; clip the section toolbar; highlight the `Hearing scheduled` pill or `select[aria-label="Filter by severity"]`.
- `vi-notice`: clicks `button[aria-label*="— Noise"]` (gone) and clips `div:has(> button[...][aria-expanded="true"])`. Nothing expands inline anymore. Redo it as: click the first row link, then `waitFor role=button[name="Send Notice"]`, clip `[data-page-header]` and the Description section.
- `FIRST-RUN.md` "Selectors to confirm" lists `button[aria-label*="— Noise"]`. It can now be dropped.

### resident/violations/violation-notice
Verdict: steps-wrong
- Line 16 "listed under **On your unit** on the **Report Violation** page". That list is on **Violations** (the **Mine** tab; a resident without a board seat sees no tab strip, just the list) under **On your unit**, with **Your reports** below (`violations-page-mine.tsx:68-94`). Fix: "on the **Violations** page, under **On your unit**".
- Line 20 statuses: **Hearing scheduled** (sentence case).
- Detail page claim (status, description, timeline with notice and hearing date) is right: **Description**, **Timeline** with "Notice sent", "Hearing" (`ViolationDetailView.tsx:281-327`). A resident has no actions and no panel.
- Line 50 "There is no reply or dispute button on the violation": true.
#### Manifest
- `vn-notice`: route `/violations/report` is the form now, not the list. The list is `/violations?tab=mine`. Section title is **Your reports** (lowercase r), but the selector uses `h2:text-is("Your Reports")` (`violations-page-mine.tsx:81`). Also needs a violation on the owner's own unit (the "On your unit" list), because a neighbour's report is a non-link. Fix: route `/violations?communityId={cid}&tab=mine`, wait for `a[href^="/violations/"]`.
- `section:has(> h2:text-is("Description"))` / `("Timeline")`: h2 is not a direct child (`SectionHeader`). Fix: `section:has(h2:text-is("Description"))`. The plain `waitFor h2:text-is("Timeline")` is fine.

---

### Summary

| Article | Verdict | # findings | # suspect selectors |
|---|---|---|---|
| resident/board/board-forum | ok | 0 | 0 |
| resident/board/cast-ballot | ok | 0 | 1 (low risk) |
| resident/board/run-election | ok | 0 | 1 (low risk, same note) |
| resident/board/vote-poll | ok | 0 | 0 |
| resident/building/insurance | ok (manifest broken) | 0 | 2 |
| resident/building/reserve-register | ok (manifest broken) | 0 | 1 |
| resident/building/storm-damage | ok (manifest broken) | 0 | 1 |
| resident/documents/find-documents | steps-wrong | 6 | 3 (+1 never runnable, +1 verify) |
| resident/emergency/emergency-alerts | ok | 0 | 0 (shot never captured, needs SMS on) |
| resident/esign/sign-document | ok (manifest broken) | 0 | 4 shots (3 selector faults) |
| resident/getting-started/community-digest | ok | 1 (wording) | 1 |
| resident/getting-started/getting-around | steps-wrong | 5 | 1 (fragile) |
| resident/getting-started/join-community | ok (manifest broken) | 2 (phone wording) | 3 shots (search returns nothing) |
| resident/getting-started/your-dashboard | steps-wrong | 5 | 0 (shots stale) |
| resident/maintenance/maintenance-request | ok | 0 | 0 |
| resident/maintenance/track-request | wording (factual error: residents can comment) | 2 | 0 |
| resident/meetings/meeting-notices | ok (one shot broken) | 0 | 3 |
| resident/payments/balance | wording | 3 | 3 (+1 known) |
| resident/payments/pay-dues | wording | 0 | 4 |
| resident/violations/arc-request | steps-wrong | 1 | 0 |
| resident/violations/report-violation | steps-wrong | 4 | 2 |
| resident/violations/review-violations | wording | 3 | 4 (every shot) |
| resident/violations/violation-notice | steps-wrong | 2 | 3 |

Highest priority: arc-request (false "not in the sidebar"), getting-around (phone tabs and More), report-violation / violation-notice (old sidebar name, button, list location), your-dashboard (sentence and order), track-request (residents can comment), find-documents (State label and search result behavior).
Manifests to fix before any recapture: join-community (non-demo fixture), review-violations (all), esign (4 shots), insurance/reserve/storm (`#...-heading` ids), payments (`Late fee` / `Paid on` case plus missing `overflow-x-auto` and `max-w-lg`), meetings `mt-detail`.

## Appendix: the 210 shots that captured, reviewed by eye (2026-12-14)

Four reviewers looked at every image the run wrote, at 1x, against its step. 170 good, 40 not: 23 poor crops, 9 stale step text, 5 wrong target or wrong state, 3 empty or loading. "Clip" below means the crop.

### Help screenshot review, part aa (53 shots)

| shot | verdict | what the image shows | what the step says / fix |
|---|---|---|---|
| account/delete-account/del-zone | good | Delete account card with outlined, badged "Delete My Account" | Step: find Delete account |
| account/delete-account/del-confirm | good | Delete Your Account dialog, DELETE typed, "Confirm Deletion" outlined | Step: type DELETE, Confirm Deletion (password step not shown, fine) |
| account/notifications/ntf-prefs | good | Notifications section, heading outlined | Step: open Settings > Notifications |
| account/notifications/ntf-freq | good | Email frequency select outlined | Step: choose email frequency |
| account/notifications/ntf-save | good | Save Preferences outlined (top bar strip visible above, minor) | Step: Save Preferences; "Preferences saved." not shown |
| account/notifications/ntf-center | poor-crop | Notifications page, "You're all caught up" empty state, bottom ~half blank | Figure: type filters and Mark all read are visible; crop to the filter/toolbar band, ideally with a notification row |
| account/profile-password/acc-profile | good | Profile card, Full Name outlined, email and phone visible | Step: edit name or phone |
| account/profile-password/acc-save | good | Profile card, Save Changes outlined | Step: Save Changes |
| account/profile-password/acc-pw | poor-crop | Password heading and Current Password only; "New Password" label sliced at bottom | Figure: current and new password fields; widen clip to Update Password button so new/confirm fields show |
| announcements/post-announcement/an-new | good | Announcements header, New announcement outlined | Step: New announcement |
| announcements/post-announcement/an-compose | good | Title outlined with text, Message editor | Step: Title and Message |
| announcements/post-announcement/an-aud | good | Audience dropdown open with four options, select outlined | Step: choose audience |
| announcements/post-announcement/an-pinbox | poor-crop | Tiny strip: "Pin announcement" heading and checkbox, description cut off, "Stop showing on" not shown | Step: Pin checkbox and Stop showing on; enlarge clip to include the end-date field |
| announcements/post-announcement/an-publish | good | Publish announcement button outlined, wide whitespace strip | Step: Publish announcement (minor: very wide, short crop) |
| apartment/packages/pk-log | poor-crop | Packages header with "Log a package" outlined, left edge cuts "ackages", "g pickup" | Step says "Log Package" button; real label is "Log a package". Re-crop from page left so title is whole; update text label |
| apartment/packages/pk-form | good | Log Package dialog, Unit outlined | Step: unit, recipient, carrier |
| apartment/packages/pk-pending | stale-text | Table with row and "Mark Picked Up" outlined; tabs read All / Awaiting pickup / Picked up | Step says select **Pending**; no Pending tab exists, it is "Awaiting pickup" (status "Received"). Fix the text |
| apartment/packages/pk-pickup | good | Mark as Picked Up dialog, Picked Up By outlined | Step: Picked Up By, Confirm Pickup |
| apartment/visitors/vs-reg | good | Visitors header, Register Visitor outlined, filters | Step: Register Visitor |
| apartment/visitors/vs-list | good | Visitor row with Check In outlined | Step: Check In |
| apartment/visitors/vs-deny | good | Denied list tab content with Add to Denied List outlined, empty table | Figure alt mentions the tab; tab itself not visible (minor). Empty state is legitimate |
| board/board-forum/fr-list | good | Board tabs (Forum selected) and one thread row | Figure: forum list; no pinned thread visible though alt says "pinned thread" (minor alt mismatch) |
| board/board-forum/fr-new | good | New thread dialog, Title outlined | Step: Title and Body |
| board/create-poll/pc-btn | good | Community Board header, Create Poll outlined | Step: Create Poll |
| board/create-poll/pc-form | good | Create poll dialog with title, options, Add Option outlined | Step: Title, Description, Add Option |
| board/create-poll/pc-type | good | Poll type select outlined, End date visible, dialog cut at both ends | Step: poll type and end date (minor: Create Poll button half cut) |
| board/run-election/el-actions | good | Admin actions card, Open Election outlined | Step: Open Election |
| board/run-election/el-results | wrong-target | Results bars and Quorum card, no outline/badge, dark page background strip at bottom; no Certify Results button | Step 5 says select Certify Results (manifest highlights it); button not in crop. Include Admin actions card with Certify Results outlined, trim dark strip |
| building/reserve-register/rv-add | poor-crop | Add reserve asset dialog, long disclaimer fills top, Year installed outlined, cut off at Notes | Step: enter facts then select Add Asset; Add Asset button not visible. Highlight Component name or Add Asset, crop to include the button |
| compliance/compliance-dashboard/cp-kpis | good | Readiness 86%, Posting windows, Overdue, Needs board action | Figure matches |
| compliance/compliance-dashboard/cp-chips | good | Filter chips, Action needed outlined | Step: Action needed chip |
| compliance/compliance-dashboard/cp-row | good | Current Insurance Policies row outlined, Action needed, Upload document | Step: find the row |
| compliance/compliance-dashboard/cp-done | good | Affidavits row with SATISFIED outlined | Step: row changes to Satisfied |
| compliance/fix-compliance-gaps/gap-over | empty-or-loading | Queue filtered Overdue: "Showing 0 of 21", "No records match these filters" | Figure should show overdue rows; seed an overdue record or capture a populated filter |
| compliance/sirs/sirs-rows | poor-crop | Only the SIRS row visible (outlined) | Step names both Structural / Milestone Inspection Reports and SIRS rows; milestone row missing from crop |
| documents/find-documents/doc-cats | good | Category chips, Governing Documents outlined | Step: pick a category |
| documents/find-documents/doc-search | good | Search box with "bud" outlined, results | Step: Search |
| documents/find-documents/doc-row | good | Annual Budget title outlined in row | Step: open a document |
| documents/find-documents/doc-dl | good | Download outlined among action buttons | Step: Download |
| documents/find-documents/doc-viewer | stale-text | Preview header with Version History, expand and Close preview; blank preview area; no Download | Alt says "Download and Version History buttons"; Download not in crop. Include Download or fix alt/crop |
| documents/find-documents/doc-cats-apt | good | Apartment category chips | Figure matches |
| documents/organize-library/org-unlinked | empty-or-loading | Unlinked tab outlined but table is all skeleton rows, "0 statutory records", "No categories configured yet" | Figure: Documents filtered to Unlinked; page still loading/empty; wait for load and seed unlinked file |
| documents/upload-document/up-btn | good | Documents header, Upload Document outlined | Step: Upload Document |
| emergency/emergency-broadcast/em-btn | good | Command palette "emergency", Send Emergency Broadcast outlined | Step matches |
| emergency/emergency-broadcast/em-tpl | good | Choose a Template grid, Hurricane Preparation outlined | Step: pick a template |
| emergency/emergency-broadcast/em-rec | good | Select Recipients, Audience outlined, Email channel | Step: audience, channels, Next: Confirm |
| emergency/emergency-broadcast/em-confirm | good | Confirm & Send, Send Emergency Alert outlined | Step matches |
| emergency/emergency-broadcast/em-stats | good | Total/Sent/Delivered/Failed counts | Figure matches |
| esign/esign-template/tpl-btn | good | E-Sign header, New Template outlined, Templates tab | Step: New Template |
| esign/send-for-signature/snd-btn | good | E-Sign header, Send Document outlined | Step: Send Document |
| esign/send-for-signature/snd-track | good | Details (Emailed code Off) and Signers with Pending status | Figure: request with signers and status; Waiting on not visible (minor) |
| getting-started/community-digest/dig-board | good | Community digest card, "Send the digest to owners" switch on, outlined | Step matches (description line slightly cut) |
| getting-started/getting-around/gs-nav-m | stale-text | Full sidebar crop, cut off after E-Sign | Step lists Admin: Compliance, Directory, Contracts, E-Sign, Violations, Audit Trail; image shows Violations under Management and Audit Trail is cropped out. Fix text grouping and extend crop |

#### Non-good shots
- account/notifications/ntf-center: poor-crop (half blank empty state)
- account/profile-password/acc-pw: poor-crop (new/confirm fields cut)
- announcements/post-announcement/an-pinbox: poor-crop (tiny strip, Stop showing on missing)
- apartment/packages/pk-log: poor-crop (left edge clipped) plus label "Log a package" vs text "Log Package"
- apartment/packages/pk-pending: stale-text ("Pending" vs "Awaiting pickup" tab)
- board/run-election/el-results: wrong-target (no Certify Results shown or outlined; dark strip)
- building/reserve-register/rv-add: poor-crop (Add Asset button not shown)
- compliance/fix-compliance-gaps/gap-over: empty-or-loading (Overdue filter returns nothing)
- compliance/sirs/sirs-rows: poor-crop (only one of two named rows)
- documents/find-documents/doc-viewer: stale-text (no Download in crop, blank preview)
- documents/organize-library/org-unlinked: empty-or-loading (skeleton table)
- getting-started/getting-around/gs-nav-m: stale-text (Violations under Management; Audit Trail cropped)

#### Counts
good 41, poor-crop 6, stale-text 3, empty-or-loading 2, wrong-target 1 (total 53... recounted below)

### Help screenshot review: part-ab (53 shots)

Counts: good 45, wrong-target 3, stale-text 2, poor-crop 3, empty-or-loading 0.

| shot | verdict | image shows | step says / fix |
|---|---|---|---|
| getting-started/getting-around/gs-search | good | search bar outlined, badge 2 | search bar at top |
| getting-started/getting-around/gs-help | good | "?" button outlined, badge 3 (tight crop, bell/avatar beside) | select the ? button |
| getting-started/getting-around/gs-helppanel | good | help dialog on "Get around PropertyPro", "Next: Your dashboard" footer | Next button / search / new-tab icon all visible |
| getting-started/manage-faqs/faq-link | good | "Manage your community's FAQs" link outlined | matches |
| getting-started/manage-faqs/faq-list | good | Manage FAQs list, Edit/Delete rows, Add FAQ outlined | matches |
| getting-started/manage-faqs/faq-edit | good | Edit FAQ form, Question field outlined | matches |
| getting-started/manage-faqs/faq-save | good | Edit FAQ form, Save changes outlined | matches |
| getting-started/your-dashboard/dash-m | wrong-target | KPI band (Open violations, Open maintenance requests, Upcoming meetings, next meeting) | Figure alt/text is the status card with the one-sentence "Up to date / Needs attention" line and "6 of 9 checklist documents are posted". clipTo `[data-page-template="canvas"] dl` picks the figures band, not the status card. Fix: clip to the status card/sentence plus next meeting. |
| getting-started/your-dashboard/dash-attn | good | Needs attention heading outlined, first row with Post notice | matches |
| getting-started/your-dashboard/dash-week | good | This week card, 7 days | matches |
| getting-started/your-dashboard/dash-ann | good | Recent Announcements outlined, New announcement button | matches |
| getting-started/your-dashboard/dash-apt | good | apartment dashboard: occupancy, lease expirations, revenue, maintenance cards | matches |
| leases/deposit-notice/step-1 | good | Unit 103 panel, Deposit (§83.49) with Written notice "Not sent" (a "deposit recorded" toast overlaps the header corner) | matches |
| leases/deposit-notice/step-2 | good | Deposit dialog, deposit entry with Notice due by | matches |
| leases/deposit-notice/step-3 | good | Deposit dialog, "Notice or how it is held" chosen, Notice sent on date filled | matches |
| leases/deposit-notice/step-4 | good | panel after save: toast "Deposit details updated", Written notice "Sent Sep 15, 2026" | matches |
| leases/editing-a-lease/step-2 | good | Unit 104 panel with Edit lease button (no outline; none set) | matches (dialog not shown, text only says it opens) |
| leases/editing-a-lease/step-4 | good | Edit lease dialog, rent 1395, Save changes visible | shows state before save; the confirmation is not shown, fine |
| leases/ending-a-lease-early/step-1 | good | Unit 201 panel, End early visible | matches |
| leases/ending-a-lease-early/step-2 | good | "Why is the lease ending?" radios | matches |
| leases/ending-a-lease-early/step-3 | good | End lease early dialog, Last day with past-date hint and deposit note | matches |
| leases/ending-a-lease-early/step-4 | good | dialog scrolled to End lease early button | matches |
| leases/expiry-alert-windows/step-2 | good | menu: 30/60/90, 30/60, 60/90/120, 30, 90 with current marked | matches |
| leases/expiry-alert-windows/step-3 | stale-text | filter tiles: "Renewals due within 120 days 9", Vacant and moving out | step says the tile changes to "Ending within" the new window; app label is "Renewals due within N days" (LeaseRosterPage.tsx:207). Fix the words. Also the confirmation/Undo is not in the crop. |
| leases/managing-leases/step-1 | good | four filter tiles (All units, Renewals due within 120 days, Vacant and moving out, Month-to-month) | minor: tile labels are longer than the step's "Renewals due" / "Vacant" |
| leases/managing-leases/step-3 | good | Unit 101 panel | matches |
| leases/move-in-out/mio-list | good | All/Move In/Move Out tabs and a checklist card | matches |
| leases/move-in-out/mio-card | good | Move-in checklist page, first step "Lease signed" outlined, Notes links | matches |
| leases/move-out-and-holdovers/step-2 | good | Unit 102 panel, Resident gave notice | matches |
| leases/move-out-and-holdovers/step-3 | good | Record notice to vacate dialog, Notice received on / Move-out date | matches |
| leases/move-out-and-holdovers/step-4 | poor-crop | dimmed strip of row 102 still "Expiring" behind the overlay, a sliver of the panel | step says Record move-out then the row shows Moving out / Pre-lease and a confirmation with Undo. Crop shows neither (pre-change, dimmed). Fix: capture after the action (row and toast) or crop the dialog with Record move-out. |
| leases/move-out-and-holdovers/step-6 | good | Unit 106 holdover panel, Convert to month-to-month and Record move-out | matches |
| leases/move-out-and-holdovers/step-7 | poor-crop | dimmed row "106 Vacant 2 months" with a blank white panel edge | step says Record move-out in the dialog; no dialog or button shown, mostly dark overlay. Fix: crop the dialog or the resulting row without the overlay. |
| leases/recording-a-renewal/step-1 | wrong-target | row 101 "Expiring", "No offer yet / Send offer" | step expects row "Accepted · not signed" with Record renewal. Capture lacks the accepted-offer setup; the control named is not visible. |
| leases/renewing-a-lease/step-10 | good | Unit 105 month-to-month panel, Offer a fixed term | matches |
| leases/renewing-a-lease/step-11 | good | Offer a fixed term dialog: start, Term, Offered rent, Security deposit, Residents | Offer expires on / Send offer cut at bottom; acceptable |
| leases/renewing-a-lease/step-12 | poor-crop | dimmed row 105 with panel fragment "Sent Dec 14 / Expires / Starts" | step says Send offer; row shows "Offer sent today" and Record response. Row text is cut off by the panel and dimmed. Fix: crop the row without overlay or the panel Renewal section whole. |
| leases/transferring-units/step-1 | good | Unit 202 panel | matches |
| leases/transferring-units/step-2 | good | Transfer to another unit dialog naming Dana Occupant | matches |
| leases/transferring-units/step-3 | good | New unit select outlined with vacant/move-out hint | matches |
| leases/transferring-units/step-5 | good | Term radios, Monthly rent, Notice to leave | note: Monthly rent is empty although the step-3 text says it fills in |
| leases/transferring-units/step-6 | stale-text | Carry the deposit toggle OFF with "There is no open deposit on this lease to carry over." | step describes the toggle on with the deposit moving and New deposit amount. Seed has no deposit. Fix: seed a deposit on this lease, or reword. |
| leases/transferring-units/step-7 | good | dialog bottom: Reason filled, summary, Record transfer button | matches |
| leases/unit-offline/step-1 | good | Unit 304 vacant panel with New lease and Take offline (rest of the panel is blank) | matches |
| leases/unit-offline/step-2 | good | Take unit offline dialog | matches |
| leases/unit-offline/step-3 | good | dialog with reason, dates, note filled | note: Expected back 11/30/2026 is before Offline since 12/14/2026, odd example |
| leases/unit-offline/step-5 | wrong-target | Unit 304 panel still Vacant with New lease and Take offline | step expects an offline unit whose only button is Bring back online. Capture is of the pre-offline state. Fix: capture after taking it offline. |
| leases/upcoming-lease/step-1 | good | row 305 Pre-leased, "Moves in Jan 1, 2027" | matches |
| leases/upcoming-lease/step-2 | good | Edit upcoming lease dialog | matches |
| leases/upcoming-lease/step-3 | good | dialog edited to 6 months, Save changes | matches |
| leases/upcoming-lease/step-4 | good | Unit 305 panel, Upcoming lease section with Edit and Cancel before move-in | matches |
| leases/upcoming-lease/step-5 | good | Cancel upcoming lease dialog with reasons | matches |
| leases/upcoming-lease/step-6 | good | toast "Upcoming lease for Unit 305 canceled. It is kept in Lease history." | step text says Unit 101; trivial |

#### Non-good
- getting-started/your-dashboard/dash-m: wrong-target (figures band instead of the status card)
- leases/expiry-alert-windows/step-3: stale-text (tile now reads "Renewals due within N days", not "Ending within")
- leases/move-out-and-holdovers/step-4: poor-crop (dimmed pre-change row, no result)
- leases/move-out-and-holdovers/step-7: poor-crop (dimmed row, no dialog)
- leases/recording-a-renewal/step-1: wrong-target (wrong state, offer not accepted, no Record renewal)
- leases/renewing-a-lease/step-12: poor-crop (dimmed row cut by panel)
- leases/transferring-units/step-6: stale-text (no deposit, toggle off)
- leases/unit-offline/step-5: wrong-target (wrong state, unit not offline)

### Review part-ac (53 shots)

| shot | verdict | image shows | step says / fix |
|---|---|---|---|
| manager/maintenance/dispatch-work-order/wo-inbox | good | Operations tab row, Requests outlined, one request listed | Step names 4 tabs; UI also has Amenities (minor) |
| manager/maintenance/dispatch-work-order/wo-btn | good | Operations header, Dispatch Work Order outlined | matches |
| manager/maintenance/dispatch-work-order/wo-form | stale-text | Title and Description filled and outlined, Priority/Vendor below | Text says "enter its Unit ID"; form has an optional Unit dropdown ("No unit"). Reword to "choose the Unit" |
| manager/maintenance/dispatch-work-order/wo-vendor | good | Vendor select outlined, Unit, SLA Response/Completion, Notes | matches |
| manager/maintenance/dispatch-work-order/wo-send | good | Notes box and Dispatch Work Order button outlined | matches |
| manager/meetings/meeting-notices/mt-views | good | Calendar / Schedule / Minutes tablist outlined | matches (tab badge counts not shown, not needed) |
| manager/meetings/meeting-notices/mt-day | poor-crop | Only a week row of calendar cells, day 15 outlined with 2 meetings | Step is about the list below the calendar (type, time, place, docs, Details); that list and Details button are not in the crop. Extend clip down to the Details row |
| manager/meetings/meeting-notices/mt-detail | good | Meeting dialog: agenda, Compliance deadlines, Attached documents (empty, outlined), Delete/Author Minutes/Edit | matches; outline sits on an empty "No documents attached yet" box |
| manager/meetings/meeting-notices/mt-past | good | Schedule card with Past selected, one past meeting "Minutes posted" | matches |
| manager/meetings/post-minutes/min-author | good | Dialog footer, Author Minutes outlined | matches; crop tight but readable |
| manager/meetings/post-minutes/min-list | good | Minutes card, "All posted", one posted meeting | Caption says which meetings still need minutes; image shows all posted (minor) |
| manager/meetings/schedule-meeting/mt-create | good | Meetings & Calendar header, Create Meeting outlined | matches |
| manager/meetings/schedule-meeting/mt-type | good | Meeting Type select (Board) outlined | matches; very tight crop, no dialog context |
| manager/meetings/schedule-meeting/mt-form | good | Title outlined, Start/End, Location, Agenda | matches; shows an amber "inside 48-hour notice window" warning because default start is today (distracting) |
| manager/meetings/schedule-meeting/mt-deadlines | good | Compliance deadlines: Notice post by, Vote docs by, Target post by | matches |
| manager/meetings/schedule-meeting/mt-warn | good | Start/End fields and amber notice-window warning | matches; warning says "passed 75 days ago" (odd but valid) |
| manager/payments/create-assessment/as-tabs | good | Payments tabs, Assessments outlined | matches |
| manager/payments/create-assessment/as-late | good | Due Day / Late Fee / Grace Days, Late Fee outlined | matches |
| manager/payments/create-assessment/as-save | good | Cancel and Create Assessment (outlined) | matches |
| manager/payments/create-assessment/as-delinq | good | Delinquency table with units, overdue, Waive Late Fees | matches |
| manager/payments/online-payments/op-connect | good | Stripe connection card "Not connected", Connect with Stripe outlined | matches |
| manager/payments/online-payments/op-fee | good | Fee policy, "Association absorbs fees" outlined (3% card, 0.8% ACH) | matches (text says "bank", UI says ACH) |
| manager/pm/billing/bl-page | good | Current plan card: Professional $349/mo, Active | matches |
| manager/pm/billing/bl-plans | good | Change plan page, Monthly/Annual, plan cards, Review change outlined (disabled look) | Step title says "Select Change plan" but image is the resulting page; fine |
| manager/pm/bulk-send/bk-select | good | Community list with one checked, bar "1 selected / Send announcement / Upload documents" outlined | matches |
| manager/pm/bulk-send/bk-dialog | good | Bulk Announcement dialog: Title outlined, Body, Audience, Pin checkbox | matches |
| manager/pm/portfolio-reports/rp-tabs | good | Five report tabs outlined, community and date filters, Apply | matches |
| manager/pm/portfolio-reports/rp-export | poor-crop | 200x24 px sliver: only the top edge of a coral outline and badge "2" | Export CSV button not visible. Clip lands above the button (scroll/clip bug); recapture with the button in view |
| manager/pm/portfolio/pm-table | good | List view grouped by status (Needs attention / On track / Not tracked) | matches; Search/filters not in crop |
| manager/pm/portfolio/pm-row | good | Sunset Condos row, name link outlined | matches |
| manager/pm/portfolio/pm-back | good | Breadcrumb, Communities link outlined | matches |
| manager/pm/roles-access/ra-board | good | Board section, President button outlined | matches |
| manager/pm/roles-access/ra-pm | good | Members section, Promote to property manager outlined | matches |
| manager/residents/invite-residents/rs-import | good | Import Residents page, Download CSV template outlined | matches |
| manager/residents/join-requests/jr-queue | good | Join request card, "On your roster" line outlined | matches |
| manager/residents/join-requests/jr-deny | poor-crop | Request card with Deny/Approve, deny reason textarea outlined but cut off at the bottom | Confirm deny button (named in step) not visible; extend crop downward |
| manager/website/audit-trail/au-filters | good | Search box outlined, filter tabs, date range | matches |
| manager/website/audit-trail/au-meta | poor-crop | Tall narrow side panel: one event, "See everything ... did", Record #13; outline only a thin left edge | Step describes exact time, old to new values, why it matters; event shown has no change values and the outline is mostly cut. Pick an event with changes and clip the whole panel |
| manager/website/contracts/ct-alerts | stale-text | Expiration Alerts card, one item "Expires in 45 days" | Text says lists contracts ending within 90, 60 and 30 days; UI says "within 90 days, and ones that have expired". Reword |
| manager/website/contracts/ct-add | poor-crop | Only the Add contract button on blank background | Too tight to orient; include page header/title |
| manager/website/contracts/ct-form | good | New Contract form, Title outlined, Vendor, Description, value, Status, dates, Bidding closes at | matches; Conflict of interest fields below the crop |
| manager/website/contracts/ct-bids | good | Bids card with two bids and Add bid | matches |
| manager/website/export-data/exp-page | good | Account menu, Data Export outlined | matches |
| manager/website/export-data/exp-auth | good | "Confirm your identity" dialog, Password outlined, Confirm | matches |
| manager/website/transparency-page/tp-settings | poor-crop | Switch outlined, but left edge cuts the label ("ransparency page", "our public URL") | Label "Enable public transparency page" is cut; widen crop. Also shows a localhost:3101 URL |
| manager/website/transparency-page/tp-ack | poor-crop | Tiny crop: Save Settings outlined, checkbox with label cut ("es not") | Step names the acknowledgment checkbox text; not readable. Widen crop |
| manager/website/website-branding/wb-colors | wrong-target | Your own colours section, outline on the heading; switches and Save colours not outlined | Step is about the switches and Save colours; outline the switches/Save colours instead (mild) |
| manager/website/website-branding/wb-domain | good | Use your own domain, Your domain input outlined, Connect | matches |
| manager/website/website-editor-overview/ov-editor | good | Editor top bar, Add a part, Announcements selected, settings panel | matches alt |
| manager/website/website-pages/pg-panel | good | Pages tab, one page (Home) outlined with arrows and settings icon | matches; only one page so ordering can't be illustrated |
| resident/account/delete-account/del-zone | good | Delete account card, Delete My Account outlined | matches |
| resident/account/delete-account/del-confirm | good | Delete Your Account dialog, DELETE typed, Confirm Deletion outlined | matches (password step not shown) |
| resident/account/export-data/exp-page | good | Account menu as Board Member, Data Export outlined | matches |

#### Counts
good 43, wrong-target 1, stale-text 2, empty-or-loading 0, poor-crop 7

#### Non-good
- wo-form: stale-text (Unit ID vs Unit dropdown)
- ct-alerts: stale-text (90/60/30 vs "90 days")
- wb-colors: wrong-target (heading outlined)
- mt-day: poor-crop (day list/Details not in crop)
- rp-export: poor-crop (24px sliver, button missing)
- jr-deny: poor-crop (Confirm deny cut)
- au-meta: poor-crop (outline cut, no change values)
- ct-add: poor-crop (button only)
- tp-settings: poor-crop (label cut)
- tp-ack: poor-crop (checkbox text cut)

### Help screenshot review, part ad (51 shots)

| shot | verdict | image shows | step says / fix |
|---|---|---|---|
| resident/account/export-data/exp-auth | good | "Confirm your identity" dialog, password field outlined (2) | Enter password then Confirm; fine (Download CSV button not visible, but dialog is the result of that click) |
| resident/account/notifications/ntf-prefs | good | Notifications section top, heading outlined (1) | Open Settings, select Notifications; fine |
| resident/account/notifications/ntf-freq | good | Email frequency select outlined (2) | Choose email frequency; matches |
| resident/account/notifications/ntf-save | good | Save Preferences button outlined (4) | Select Save Preferences; matches |
| resident/account/notifications/ntf-center | good | Notifications page, filter tabs and Mark all read, empty "You're all caught up" | Figure alt matches; empty list is acceptable but a populated list would be nicer |
| resident/account/profile-password/acc-profile | good | Profile card, Full Name outlined (2), Email greyed, Phone | Matches |
| resident/account/profile-password/acc-save | good | Save Changes outlined (3) | Matches |
| resident/account/profile-password/acc-pw | poor-crop | Password card cut off after Current Password field; "New Password" label sliced | Alt says current and new password fields; widen crop to include New/Confirm and Update Password |
| resident/apartment/packages-visitors/pk-mine | good | My packages with one UPS package "Ready to collect" | Matches; ~60% of image is blank whitespace (minor) |
| resident/apartment/packages-visitors/vs-pass | good | Register Visitor dialog, One-Time outlined (1) | Matches (choose a guest type) |
| resident/board/board-forum/fr-list | good | Polls/Forum/Elections tabs, Forum selected, one thread | Alt says "pinned thread"; no pin visible (minor stale alt) |
| resident/board/board-forum/fr-new | good | New thread dialog, Title outlined (1) | Matches |
| resident/board/cast-ballot/bal-open | good | Elections tab outlined (1), three elections with status | Matches |
| resident/board/cast-ballot/bal-cast | poor-crop | Election dialog top: details, candidates, "Cast your ballot" heading; only first checkbox visible, no Review Ballot | Step is choose candidates then Review/Cast; scroll/clip so ballot options and Review Ballot show; no highlight |
| resident/board/run-election/el-actions | good | Admin actions card, Open Election outlined (4) | Matches (Close/Cancel not shown) |
| resident/board/run-election/el-results | poor-crop | Results bars and Quorum card, then dark backdrop and stray receipt code at bottom | Step is check quorum and select Certify Results; Certify button not visible; crop includes dialog edge/backdrop. Re-clip to include Certify |
| resident/board/vote-poll/poll-list | good | Polls tab outlined (1), open poll with options | Matches |
| resident/board/vote-poll/poll-vote | good | Submit Vote outlined (2), disabled (no option picked) | Matches; option unselected so button looks disabled (minor) |
| resident/building/insurance/ins-coi | good | "Request a certificate for my lender" form outlined (2) | Matches |
| resident/building/storm-damage/st-form | good | Report storm damage dialog, Location outlined (2) | Matches; long disclaimer eats the crop, Description below fold |
| resident/documents/find-documents/doc-cats | good | Category pills, Governing Documents outlined (1) | Matches |
| resident/documents/find-documents/doc-search | good | Search box with "bud", results listed, outlined (2) | Matches |
| resident/documents/find-documents/doc-row | good | Annual Budget row, title outlined (3) | Matches |
| resident/documents/find-documents/doc-dl | poor-crop | Only a Download button outlined (4), ~465x70px, no context | Step says Download above the preview; include preview header (see doc-viewer) |
| resident/documents/find-documents/doc-viewer | good | Preview panel with Version History, Download, Close preview | Matches alt |
| resident/getting-started/community-digest/dig-card | good | Community digest card, frequency select outlined (2) | Matches |
| resident/getting-started/getting-around/gs-nav-r | good | Full sidebar outlined (1) | Sidebar item reads "Violations", step mentions "Report Violation" (minor wording) |
| resident/getting-started/getting-around/gs-search | good | Search bar outlined (2) | Matches |
| resident/getting-started/getting-around/gs-help | good | ? button outlined (3) beside bell and initials | Matches; very small crop but oriented by neighbors |
| resident/getting-started/getting-around/gs-helppanel | stale-text | Help window open on "Get around PropertyPro" guide | Alt says "guide for the dashboard"; fix alt to "Get around PropertyPro" (or capture on dashboard) |
| resident/getting-started/your-dashboard/dash-r | stale-text | Open violations / Upcoming meetings figures and This week list | Alt mentions a status sentence; none visible. Fix alt or widen clip upward |
| resident/getting-started/your-dashboard/dash-board | good | Needs attention heading outlined (1), item with View button | Matches |
| resident/getting-started/your-dashboard/dash-week | good | This week outlined (2), seven days | Matches |
| resident/getting-started/your-dashboard/dash-sign | good | Documents to Sign outlined (3), item with Sign now | Matches |
| resident/getting-started/your-dashboard/dash-ann | good | Recent Announcements outlined (4), pinned post | Matches |
| resident/maintenance/maintenance-request/mr-submit | good | Operations header, Submit Request outlined (1) | Matches |
| resident/maintenance/maintenance-request/mr-cat | good | Title filled, Apartment/Unit Number outlined (2) | Matches |
| resident/maintenance/maintenance-request/mr-desc | good | Description filled, outlined (3) | Matches |
| resident/maintenance/maintenance-request/mr-prio | good | Category and Priority selects outlined (4) | Matches |
| resident/maintenance/maintenance-request/mr-photos | good | Photos (max 5) file input outlined (5) | Matches |
| resident/maintenance/maintenance-request/mr-send | good | Submit Request button outlined (6) | Matches |
| resident/maintenance/track-request/mr-list | good | Requests tab with one Submitted request | Matches |
| resident/meetings/meeting-notices/mt-views | good | Calendar/Schedule/Minutes tabs outlined (1) | Matches |
| resident/meetings/meeting-notices/mt-day | poor-crop | Calendar day 15 outlined (2) with truncated event names, neighbors 16-19 | Step says the day's meetings are listed below the calendar (type, time, Details); that list is not in the crop. Clip should include the list |
| resident/meetings/meeting-notices/mt-past | good | Schedule with Past pill selected, one past meeting | Matches |
| resident/payments/pay-dues/pay-cards | good | Current Balance, Total Due, Overdue Items cards | Matches |
| resident/payments/pay-dues/pay-hist | empty-or-loading | Tab bar with "Upcoming 3" underlined dark, "Payment History" grey, body "No payment history yet." | Ambiguous selected tab and empty state; capture after selecting Payment History with a seeded payment |
| resident/violations/arc-request/arc-new | good | ARC form, Title outlined (2) | Matches |
| resident/violations/arc-request/arc-send | poor-crop | ~200x40px sliver of the top of a coral button with badge 3; label unreadable | Step says Submit request; re-clip with padding so the label shows |
| resident/violations/arc-request/arc-mine | good | ARC Requests list, one Submitted request, New request button | Matches |
| resident/violations/report-violation/vr-desc | poor-crop | Description textarea outlined (3), 0/4000 | Step also covers Photo Evidence (up to 3 photos); not in crop. Include the photos field |

#### Non-good shots

- resident/account/profile-password/acc-pw — poor-crop (New Password cut off)
- resident/board/cast-ballot/bal-cast — poor-crop (Review Ballot not visible)
- resident/board/run-election/el-results — poor-crop (Certify Results not visible; backdrop and stray text)
- resident/documents/find-documents/doc-dl — poor-crop (button only, no context)
- resident/getting-started/getting-around/gs-helppanel — stale-text (alt says dashboard guide; shows Get around PropertyPro)
- resident/getting-started/your-dashboard/dash-r — stale-text (alt mentions status sentence, not visible)
- resident/meetings/meeting-notices/mt-day — poor-crop (day list/Details not shown)
- resident/payments/pay-dues/pay-hist — empty-or-loading (empty history, ambiguous tab)
- resident/violations/arc-request/arc-send — poor-crop (button sliver)
- resident/violations/report-violation/vr-desc — poor-crop (Photo Evidence missing)
