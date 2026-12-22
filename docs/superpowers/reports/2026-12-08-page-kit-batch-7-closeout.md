# Page kit batch 7: decisions made without you, and what is left

Batch 7 shipped as six PRs: the condo dashboard (PR 1); the apartment dashboard and portfolio overview (#1613); Compliance (#1614); Meetings (#1617); portfolio Communities and Templates (#1622); and portfolio Reports and Website (#1623). All six are merged.

While building, I settled questions that the spec and the plan left open, and I recorded each one in the batch notes. This file lists every one of those decisions, with what it costs if it turns out to be wrong. The source is `.superpowers/sdd/2026-12-02-page-kit-batch-7/progress.md`, which is git-ignored and will be deleted once you have read this. Line numbers (L) point into that file.

The words "the rule" mean the design rule "a failed load is never drawn as a zero, an empty list or all clear".

## Decisions you may want to reverse

These change what people see or what gets counted.

| # | Page | Decision | Cost if wrong |
|---|---|---|---|
| 1 | Dashboard, Compliance | A notice that was posted late no longer counts toward "N items need attention" or the headline sentence. The Overdue figure still counts it, so that the figure matches what the Overdue filter shows (L54, L118). | You may want late-posted items to keep counting. The headline changes for a community whose only late items were posted late. |
| 2 | Compliance | Queue rows are still sorted by stored status, so a notice that was posted late sorts as critical while its chip reads "Posted late" (L21). | An odd row until the late-posted follow-up is done (follow-up 2 below). |
| 3 | Meetings | A meeting that has already been held, with no notice on record, reads "No notice on record" in neutral grey, not red (L156). | A statutory notice that was missed on a held meeting is less loud here. The Compliance page still records it. |
| 4 | Meetings | The minutes deadline chip is marked as PropertyPro's own reminder, not as a statute. The code calls that deadline "a conservative internal reminder … Confirm with counsel" (L151). | Condo minutes show no statute marker. |
| 5 | Portfolio overview | Meeting dates are shown in the viewer's time zone, not the community's. The fix belongs in a file that was frozen for this batch, so the shortcut carries a `ponytail` marker (L79). | A Central-time community's meeting shows an hour off to someone viewing from Eastern time. |
| 6 | Portfolio Communities | The dense table keeps five columns: Community, Status, Compliance, Past deadline and Overdue dues. Occupancy and open requests moved to a line under the community name, and lost their column sort (L204). The totals row no longer shows portfolio occupancy or total open requests (an owner question in #1622). | You cannot sort by occupancy or open requests, and the totals row has less in it. |
| 7 | Portfolio Templates | On a plan without templates, the page says "Portfolio templates come with Operations Plus" and gives an Upgrade now link to billing (L207). | A property manager who is not the root manager follows the link and lands on billing's "only the root manager can do this" message. |
| 8 | Portfolio Templates | Deleting a template now asks for confirmation in a dialog. Before, it had no confirmation at all (L206). | One extra click. |
| 9 | Portfolio Templates | Each template's status word is "Logo included" or "No logo", and its detail line is "Created <date>" (L238). | You may prefer other words. |
| 10 | Portfolio Reports | Compliance status words are Compliant, At risk (score below 80) and Needs attention (L311). | The figure band elsewhere says "At Risk" (follow-up 1). |
| 11 | Portfolio Reports | A value-at-the-end label appears on the two charts over time. The three charts that compare communities get no extra labels (L293). | You may want labels on the bars. |
| 12 | Portfolio Reports | The expiring-leases column left the table because the server never sends it. The CSV keeps the column, but its cells are empty (L312). | An empty column in the CSV. |
| 13 | Portfolio Reports | The occupancy chart has no data, because the server sends none yet. It says "Occupancy over time isn't recorded yet. The figures above are as of today." (L313). | The wording must change when the server starts sending data. |
| 14 | Portfolio Reports | On phones, the middle columns of each table are hidden and their values move under the community name. The column that answers the table's question stays (L344). | Fewer columns on phones. |
| 15 | Website | The tabs moved into the page's tab row, in the same look as Meetings and Reports. The site status banner now shows on every tab (L295, L329). | The "Email owners" offer in that banner also shows on the Settings and Versions tabs. |
| 16 | Website | The preview and the status list stay side by side, laid out by the width of the page rather than the window. The preview did not become a full-width section, because at 1440 it would be about 1300px tall (L296). | You may prefer the preview full width. |
| 17 | Compliance | The status filters and the selected row are ink, not coral. That follows the global rule, though the spec did not list this page (L120). | A visual change beyond what the spec listed. |
| 18 | Compliance | To keep the page under its size budget, the upload and link forms load only when first opened, and nothing shows while they load (L116, L127). | A short pause on the first click over a slow connection. |
| 19 | Meetings | Upcoming meetings show the time-left chip in the Status column at every width, so each row has one sign of urgency (L157, L163). | On upcoming rows, the Status column holds a time chip rather than a status word. |

## Decisions with no visible cost, recorded for completeness

- **Where things sit on the page:**
  - Tabs go in the page's tab row on Meetings, Reports and Website (L140, L289).
  - Reports puts its filters in one row that wraps on narrow screens (L290).
  - Add Community is the page's primary button, in the header (L202).
  - Portfolio Communities puts the saved-view tabs in their own row, and search with the selects in another (L216, at the cost of one extra toolbar row).
  - The figure bands show a label and a value, with no trend line (L291).
- **Failed loads:**
  - A failed load shows "couldn't load" with a Try again button, and the page header stays. This holds on Communities (L205), Reports (L292) and the Minutes card (PR 4 final review).
  - While loading, and after a failure, the header leaves out the community count rather than saying "0 communities" (L201).
  - If a refresh fails, the Communities error shows beside the last good list (L239).
  - The apartment dashboard keeps its own "signatures unavailable" row (L72), so there is one duplicate error row to fold in later.
- **Time and dates:**
  - A deadline that falls exactly on the current instant counts as overdue (L13). The difference is one millisecond.
  - A deadline stamp is never cut off. The chip wraps to two lines instead (L48), so it may take two lines on a phone.
  - Meeting checks print the weekday and the time (L126), which makes the line longer.
  - The notice chip is marked as a statute deadline (L152).
  - A template's created date uses the viewer's time zone (L208).
- **Code and data structure:**
  - A deadline with no clock keeps its old words (L9, L20, L89).
  - The client's data types now match what the server actually sends, which fixed a "$NaN" (L302). This made the diff larger.
  - Chart labels: the end of each occupancy line carries a label in that line's own colour (L303).
  - Shared dashboard parts were reworked in place rather than wrapped (L32, L38).
  - The native selects stay native, to protect the page-size budget (L203).
  - The double rule under the figure band is drawn with standard classes (L15), so its weight differs slightly.
- **Process:**
  - Builders stage exact file paths only (L17).
  - Small fixes were folded into one round each time (L96, L121, L145, L158, L173, L176, L217, L251).
  - The page-size budget is never raised to make a check pass (L116).
  - I took the screenshots myself (L16, L215), and ran the page-size check myself (L90).
  - I reused an existing test database stack rather than starting a sixth (L298).
  - These notes were kept until the end of the batch (L249, L351).
  - The design docs were updated so they no longer list the new shell as "not built yet" (L299).
- **Already resolved later:**
  - Mixed heading sizes on the apartment dashboard: fixed by #1613.
  - The red "Failed" text beside an amber marker: fixed in #1622.
  - The broken legend on the delinquency chart: fixed in #1623 (L347).

## Accepted small flaws, still on main

- A selected Compliance queue row looks the same as a row under the mouse (L125).
- The Compliance loading skeleton is the old one, so the frame jumps on first visit (L97).
- On Meetings, the tabs point screen readers at panels that do not exist, and an invalid meeting link renders outside the page frame. Both predate this batch (L147).
- On Meetings, screen readers hear the post-by date twice on wide screens (L166). On wide screens, an on-time row also shows the posted date twice (L184).
- On Meetings, the past late-notice chip is hidden below 1024px wide (L168).
- On the Meetings calendar, three coral buttons show at once (L183), and the strip says "The 48 hours window" (L182). Both predate this batch.
- After you delete a template, keyboard focus lands on an unnamed container (L258). The rename box ignores Enter and Escape (L248).
- On phones, the Compliance queue table scrolls sideways (L133). Compliance dialogs drop focus when they close (L128). A rolling-window row that has aged out still reads "Rolling 12 mo" beside Overdue (L109).
- The HOA dashboard lists the same notice deadline twice (L62).
- The schedule-meeting help screenshot will crop differently the next time it is captured (L148).

## Follow-ups worth doing (checked against main on 2026-12-08)

1. **Portfolio Reports: draw "not applicable" as not applicable, and use one spelling for "At risk".**
   - When a property manager has no apartments, `packages/db/src/queries/pm-portfolio.ts:1257` returns 0 for occupancy, so the page shows "Occupancy 0%". The same happens at `:1022` when there are no condos or HOAs, and the page shows a compliance score of 0. Both break the rule.
   - `apps/web/src/hooks/use-pm-reports.ts:186` says "At Risk", while `ComplianceReport.tsx:34` says "At risk".
   - While in that area: the template hooks throw a plain `Error`, so a network failure shows "Failed to fetch". The Communities status uses a dot and a word rather than the `StatusGlyph` the other moved pages use.
2. **Late-posted notices: your decision first.** Should a notice posted late keep counting as "needs attention" (decision 1), and for how long? Should it keep sorting as critical (decision 2)? The plan's last step named this as your call.
3. **Small Meetings and Documents cleanup.** Meetings, Reports and Website already share their tab styles through `components/shared/page-tabs.ts`. Only Documents keeps its own copy (`document-library.tsx:139-142`, L340), so it can drift. The same pass can fix the Meetings tabs that point screen readers at missing panels (L147) and the past late-notice chip that is hidden on phones (L168).
