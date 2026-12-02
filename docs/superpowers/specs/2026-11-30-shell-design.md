# Shell: sidebar and top bar (page-kit batch 6)

Status: approved by the owner 2026-12-01. Section 12 items 1 and 2 are built.
Parent design: `2026-11-21-page-anatomy-design.md` sections 6, 11, 12, 13, 20.
Where this document and that one differ, this one wins (section 14 lists the
differences). Mockup: `2026-11-30-shell-mockup.html` in this folder.

**(owner)** marks what the owner decided. Everything else is our call, open to
correction.

## 1. Intent

The signed-in app has one calm frame that is the same everywhere: you can see
where you are, reach every part of the app, and, if statutory deadlines are
your job, see the next one without looking for it. Users are volunteer board
members and property managers on laptops, and residents mostly on phones.

Today a manager's 21 sidebar items need 1,272px and a 1280x720 laptop gives
them 539px, so the page you are on can be scrolled out of sight. Phones use a
different navigation (a tab row), portfolio pages have none, and a second
desktop navigation sits behind a build flag.

## 2. Goals, non-goals, anti-goals

**Goals**
- One navigation model: a full sidebar, an icon rail when narrower, a drawer on
  phones. Same items and same rules in all three.
- The selected item is always visible after a load or a navigation.
- On row-list and detail pages (the kit's 960px `cq-lg` threshold) the side panel
  fits beside the content at 1280 with labels showing. Table pages such as
  Packages keep their own 1280px threshold (`cq-xl`), so their panel stays above
  the table until the content is that wide. This batch does not change either.
- "Next deadline" is true, or it says nothing.

**Non-goals**
- Moving pages onto the kit, the dashboard redesign, the help panel's
  retirement, help articles and their screenshots (owner: after the last
  merge), the phone app at `/mobile/`, and any admin console change.
- Other users of day counts beyond the ones section 9.4 names.

**Anti-goals**
- A "Nothing due this week" that is wrong: shown while loading, after an error,
  or while a required record is missing and owed now.
- Any change to what a person is allowed to open. Navigation is display only.
- Anything in the admin console changing appearance.
- A heavier page. See section 11.

## 3. Constraints

- Root font size is fluid: 16px to 1024 wide, 17.2px at 1280, 18px at 1440, 20px
  from 1856. Sizes below are rem. Breakpoints are viewport px: `md` 768,
  `lg` 1024, `xl` 1280.
- `/communities/[id]/compliance` is 1155.6 KiB against a hard 1160 KiB. The web
  aggregate is 1396.7 of 1435 KiB (CI, `97ffd38d7`).
- The shell is live for everyone when it merges. There is no preview gate, so
  screenshots come before each merge approval.
- `apps/admin` renders `NavRail` from `packages/ui` and must not change.
- `(site-editor)` has no app shell. `EditorFrame` mounts `AppSidebar` itself,
  collapsed, lazily, with a 72px placeholder, under its own `SidebarProvider`.
- The app does not theme for dark mode.

## 4. Approaches

**List length (owner: full list, tighter).** The alternative was a short list
plus "More": it fits without scrolling but puts Compliance or Contracts a click
further away. The full list keeps the approved groups and still scrolls on a
small laptop.

**Where the code lives (owner: the web app's own sidebar).** The alternative
was restyling the shared `NavRail`: one component, but every change reaches the
admin console. Cost accepted: two sidebars to maintain. `NavRail` stays for
admin, unchanged, and web stops importing it.

**Delivery.** One large pull request was rejected: too big to review, and it
goes live at once. Section 12 has the order.

## 5. Widths

| Viewport | Navigation | Who decides |
|---|---|---|
| 1280 and up (`xl`) | Full sidebar, 14.25rem, or the rail | The user's saved choice |
| 768 to 1279 | Rail, 3.5rem, plus a menu button that opens the drawer | CSS only |
| below 768 | Menu button and drawer | CSS only |

- 14.25rem: at 1280 (root 17.23px) it leaves 1280 - 245.5 - 51.7 = about 982px
  for the `cq` box, and about 967px with a 15px classic scrollbar, so the 960px
  threshold holds on Windows too. Measured in a browser before merge (section 13).
- **Why a menu button at rail widths:** a tablet has no hover, so a tooltip
  cannot be the only way to learn an icon's name. The mockup as first approved
  did not have it.
- Touch heights follow `md`, as in `design.md`: 44px below 768, 32px above.
- The rail, the drawer and the full sidebar are one component with one item
  list. The desktop instance renders once and changes form by CSS class, so
  there is no duplicate landmark. The drawer is a second instance that exists
  only while open.

**No flicker.** The saved choice moves from `localStorage` to a cookie so the
server renders the right form. Cookie `pp_nav`, value a small JSON object
`{ expanded: boolean, closed: string[] }` (`closed` is the folded group labels),
`Path=/`, `SameSite=Lax`, `Max-Age` one year, `Secure` in production, no
`Domain` (per host, as `localStorage` is today), written by the client. The
authenticated layout reads it and passes it to `SidebarProvider` as initial
state. It is rewritten on every hard load, because Safari expires a
script-written cookie after 7 days; that is the same lifetime `localStorage` has
there today. An unreadable value means expanded and nothing folded. On first load
without the cookie, the old `propertypro.nav-expanded` and
`propertypro.nav-sections` keys are read once, written to the cookie and
removed. That one load may flicker.

The width does not animate.

## 6. Sidebar

**Header, 3.75rem, aligned with the top bar's rule.** A 2rem outlined tile with
the community's first letter, then the community name in the display face,
semibold, 1.0625rem, up to two lines, then ellipsis with the full name in
`title`. With two or more communities the whole header is the switcher button
with an up-down icon and opens today's popover (the current one shows a check
and the word "Current"). With one community it is plain
text. Which of the two is known only after `useUserCommunities` answers, as
today, so both forms have the same box with the icon's space reserved: the icon
appears, nothing moves. In the rail only
the tile shows, and it is still the switcher, named "Switch community, current:
<name>".

**List.** Groups and order come from `NAV_SECTIONS`, with one move:
Move In/Out goes from Admin to Management, after Leases. Group headings
are `text-xs`, secondary colour, sentence case, and still fold; the fold
chevron appears on hover, on focus and while folded. A folded group still shows
the selected item. Rows are 2rem (2.75rem in the drawer) with no gap, `text-sm`,
a 1.125rem icon in a 1.625rem box. Plain row: secondary text. Hover: the
`surface-hover` fill. Selected: the icon box becomes the ink place mark with an
inverse icon and the label is ink and semibold; no fill, no coral bar, and
`aria-current="page"`.

**Counts** sit at the right in tabular figures, secondary colour, no pill. The
two counts are today's (`useNavBadges`: pending join requests on Directory,
missing records on Website); no new count is added.

**Plan-locked items** keep today's behaviour: a button that opens the upgrade
dialog, with the "Pro" pill at the right. In the rail the icon is muted and the
name reads "<label>, included in a higher plan". Tenants still never see them.

**Lapsed** communities: a manager still sees only Dashboard; residents are
unchanged. **Essentials root managers** keep today's slim list with "More".
The owner's "full list" decision was about managers with the full set.
**No community in scope** (`/select-community`): items are buttons that open
the community picker, as today, and the header reads "PropertyPro" with no
switcher.

**Nested items.** Move In/Out, nested under Leases today, becomes an ordinary
row directly after Leases, in both the normal and the Essentials list. It costs one row for apartments and removes the only
disclosure inside the list.

**Bottom.** Nothing. The user card, plan badge and Collapse row go. Name, role
and plan move to the profile menu's head; collapse moves to the top bar. Help
and Settings, drawn at the bottom of the older mockup, stay in the top bar and
the profile menu.

**Rail.** Group headings become hairlines. Counts become a dot; the accessible
name still carries the count ("Directory, 1 pending join request"). Each icon
has a tooltip with its name on hover and on keyboard focus, dismissable with
Escape and hoverable (WCAG 1.4.13). Today's open-on-hover overlay is removed.

**Selected item in view.** On mount, on navigation, on folding and on resize,
if the selected row is outside the list's visible area, scroll the list (never
the page) so it is inside with a row of margin. No smooth scrolling. On the
first load this happens on hydration, so a page whose item is below the fold
shows one jump of the list. Scroll position is otherwise kept between pages.
Pages with no item (Settings, Help, Notifications, Welcome) select nothing and
scroll nothing. `/communities/[id]/finance` selects nothing today because
`getActiveItemId` returns ids that no longer exist; it now returns `payments`.

**Icons.** In the rail an icon is the only thing you see, and today Documents,
Leases and Contracts share one, as do Visitors and Directory, and ARC Requests
and Move In/Out. Changes, as in the approved mockup: Leases `KeyRound`,
Visitors `UserCheck`, Contracts `Briefcase`, Operations `Wrench`, ARC Requests
`Paintbrush`, Website `Globe`, Compliance `ShieldCheck`. The place mark beside
a page title must match its navigation item, so the page headers for Leases,
Visitors, Contracts and Operations change with it, and any other header,
palette entry or dashboard shortcut showing one of the seven. A unit test fails
if two items in one role's list share an icon. The local `Icon` wrapper and
registry of the parent design (11.6) are not part of this batch.

**Keyboard.** A real `<nav aria-label="Main navigation">` with a `<ul>` per
group. Every row is a tab stop. Today's arrow-key movement is kept (Up and Down
move focus between rows). The skip link to `#main-content` is kept or added.

**Below 768 and at rail widths: the drawer.** The shared `Sheet` from the left,
18rem, with the header (switcher and a Close button), "Next deadline" below 768
only (wider screens have it in the top bar), then the list, with 2.75rem rows at
every width because a tablet is touch. It closes on navigation, Escape and
the scrim, and returns focus to the menu button. The upgrade dialog and
community picker opened from it must still not be unmounted with it.

## 7. Who sees what

Unchanged except one addition. **(owner, 2026-11-21)** "Next deadline" is for
managers and the board. Board members who are unit owners can already open
Compliance (RBAC `owner` has `compliance: read`) but have no link to it, so
**Compliance appears in the navigation for managers and for unit owners who
hold a board designation.** New `RoleVisibility` value `'admin_or_board'`:
true for an admin role, or for `isUnitOwner && hasBoardDesignation(designation)`.
`matchesRoleVisibility` takes `designation`, fails closed without it, and every
caller that can show Compliance passes it, so the sidebar and search cannot
disagree: `itemVisibleForRole`, `getVisibleItems` and
`getVisibleItemsWithPlanGate` in `nav-config.ts`; `portalHref` in
`lib/help/center.ts`; and `useFilteredRegistry` in `feature-registry.ts` with its
callers (`CommandPalette`, `MobileSearchContent`, the shell's lazy palette
props). The registry's own `page-compliance` entry changes to match. The mobile
home and profile pages pass the literal `'owner_or_admin'` and do not change. A tenant with a designation
does not see it, because RBAC refuses them. This is a change from the comment
in `nav-config.ts` that `designation` is never consulted; the comment is
rewritten to say which one item reads it and why. Page and API gates do not
change.

## 8. Top bar

3.75rem, `surface-card`, `border-strong` rule. Left to right:

| Width | Contents |
|---|---|
| 1280 and up | Collapse button, search field with ⌘K, "Next deadline", Help, notifications, profile |
| 768 to 1279 | Menu button, search field, "Next deadline", Help, notifications, profile |
| below 768 | Menu button, community name in the display face, search icon, notifications, profile |

- Collapse button: `PanelLeft` icon, `aria-expanded`, name "Collapse sidebar"
  or "Expand sidebar".
- The search field shrinks first (24rem down to 12rem) so the deadline's item
  name shows in full at 1280. Its placeholder truncates; ⌘K never does. Below that the item name truncates with the full
  text in its accessible name; the words "Next deadline" drop out below 1024.
- Help is in the profile menu on phones. It stays the same control it is today;
  retiring the help panel is batch 7.
- Profile menu: a head with the person's name, their role in words, and for
  managers the plan name or "No plan". Existing entries stay.
- The banners under the bar (billing, free access, demo trial) are unchanged.

**Portfolio pages** (`isPmPortfolioPath`) get the same sidebar with their own
items: Communities, Reports, Templates (Templates only when the user's plan has portfolio templates; see "As built"). The header reads "All communities" with
a building icon in the tile (the count in the mockup has no server source), and
is the switcher. They have no rail or drawer at all today, so this is new work. "Website" is in
`PM_NAV_ITEMS` and was drawn in the mockup, but with no community in scope it
only bounces to the picker, so it is left out. Reports and Templates also stay
in the Communities toolbar until that page moves.

## 9. "Next deadline"

### 9.1 Who and where

Shown when all are true: a community is in scope and the page is not a
portfolio page; the viewer is a manager or a board-designated unit owner; the
community is a condo or HOA; the website rule's size threshold is met
(`postingClockApplies`); and it is not a lapsed community seen by a manager.
Otherwise nothing is rendered. The client knows all of these but the size threshold, so
a community below it costs one request per load: the endpoint answers
`applies: false` and the bar shows nothing.

In the top bar from 768 up; at the top of the drawer below 768. It is a link:
to Compliance for a record, to the meeting for a notice.

### 9.2 What counts

Statutory deadlines only (**owner**): checklist clocks and meeting notices with
basis `statute`. HOA checklist rows whose basis is `product_default` never
count, and hearing notices (governing documents) never count.

`clockBasisFor` makes every condo row statutory, and on an HOA only meeting
notices. So an HOA's bar can name a meeting notice and nothing else, and must
not say "Nothing due" while its other records are missing. Rule 4 covers that.

One pure function, `findNextStatutoryDeadline({ checklist, meetings, now })` in
`apps/web/src/lib/compliance/next-deadline.ts`. **Every candidate must have basis
`statute`.** The `*_meeting_notices` checklist rows are never candidates: they
stay overdue for 12 months after one missed notice, which nobody can fix now, and
upcoming notices come from the meetings themselves. It returns the first level
that has anything:

1. **Overdue**, oldest first: a row whose `clock.state` is `overdue`, or a
   meeting that has not started, has no posted notice, and whose post-by time
   has passed. Use `clock.state`, never `status`: a row posted late keeps status
   `overdue` for 12 months and has nothing left to do.
2. **Owed now**: `clock.state` is `out_of_window`: a yearly record over a year
   old, or a rolling-window record older than its window. Neither has a date.
3. **Due**, soonest first: an open clock or an unposted notice of a meeting that
   has not started, due within 7 days of `now`.
4. **Nothing due**, only if the checklist has rows, no row satisfies
   `needsAttention`, and no upcoming meeting is past its post-by time.
   Otherwise the answer is **quiet**: the bar shows nothing. This covers an HOA
   with missing records, a board action with no date, a missed past notice, and
   a community whose checklist has not been generated.

Ties break as `sortByPriority` does: title, then id. The result carries how many
others are at the same level, because a new community's rows all fall due at one
instant; the bar shows "+19" after the item from 1280 up and says "and 19 more"
in the accessible name.

Meetings come from the dashboard's 30-day window: the same
`listCommunityCalendarMeetings` call with the same bounds from
`dateOnlyRangeToUtcBounds` in the community's time zone, and the same
`buildMeetingDeadlines`. The dashboard's queue and the Compliance page keep their
own lists (they also show board actions, product-default dates and things up to
30 days out). Agreement is enforced by test over one fixture set: whatever this
function returns is in the dashboard queue for a manager and for a board owner,
and a record is also in the Compliance page's "Action needed" list; "overdue"
here is never shown there as still open. "Owed now" may appear there as overdue
(rolling-window rows) or unsatisfied (yearly rows).

### 9.3 Words

| State | Reads |
|---|---|
| Overdue | four filled pips, "3 days overdue", item |
| Owed now | four filled pips, "Owed now", item |
| Due in under 48 hours | three pips, "36 hours left", item |
| Due in 2 to 7 days | three pips, "5 days left", item |
| Nothing due | "Nothing due this week" |
| Quiet | nothing at all |
| Loading | reserved empty space, no words |
| Could not load | "Deadlines unavailable", linking to Compliance |

The level comes from this function, not from the chip. Red is used only for
overdue and owed now, amber for due, always with the words. Pips are hidden
from assistive tech. The link's accessible name is the whole sentence, "Next
deadline: Insurance certificate, 3 days overdue". Nothing is announced live:
this is standing information, not an alert.

### 9.4 Counting

One formatter, `formatTimeLeft(deadlineIso, now)` in `packages/shared`: exact
elapsed time, never rounded up; hours under 48 hours ("36 hours left", "1 hour
left", "less than 1 hour left", the same for overdue); whole days otherwise.
Durations take the caller's overdue or not from the state, so nothing can be
both "overdue" and "due today". The Compliance page's two `daysUntil` counters (`compliance-checklist-item.tsx`
and `lib/compliance/first-run.ts`) round up today, so a record the bar calls "4
days left" would read "5d remaining" there. The first also says "Due today" for up to a day after
a deadline has passed, and the second can never show overdue. Both move to the
formatter, branches included, in the same pull request. The other day counts in the app move when their pages do.

### 9.5 Data

`GET /api/v1/compliance/next-deadline?communityId=`, contracted with
`tenantScope: { in: 'query' }`. Response:
`{ applies: boolean, state: 'item' | 'nothing_due' | 'quiet', more: number, item: { kind: 'record' | 'meeting_notice', id, title, state: 'overdue' | 'owed_now' | 'due', dueAt: string | null, href } | null }`.

It is its own route because `GET /api/v1/compliance` completes the board's
`check_compliance` onboarding step as a side effect, and a request made on every
page must not tick a person's setup list. Gates, in order: authenticated,
effective community, membership, `hasCompliance`, `requirePermission(compliance,
read)`, then 403 unless admin or (`isUnitOwner` and board-designated), then
`requireEntitledForAdminRead`. It returns the title and date of one item and
nothing else. No audit entry (a read).

The hook uses key `['compliance-checklist', communityId, 'next-deadline']` so
the Compliance mutations' existing prefix invalidation refreshes it. Because
those mutations also write to the list by exact key, nothing else is disturbed.
The meeting mutations
that create, change, post a notice for or delete a meeting invalidate only the
meeting keys today (`use-meetings.ts`); they gain the compliance key, which also
fixes the Compliance page's stale notice row. `staleTime` five minutes, no
refetch on focus, no polling, one request per community however many pages are
opened. Words are recomputed from `dueAt` at render.

## 10. Running head

The breadcrumb strip keeps its trail and gains an "As of" stamp at the right:
"As of Nov 30, 9:41 AM", `text-xs`, tabular figures, community time zone, with
the zone abbreviation when the viewer's differs. On phones the date drops when
it is today. The strip appears if it has a trail or a stamp.

A page supplies it with `<PageAsOf at={date} />`, a client component that
writes to a shell context and clears on unmount. The value is when the page's
data was read: React Query's `dataUpdatedAt`, or the server's read time passed
as a prop. While refetching it keeps the old time. With no value, or after a
failed load with nothing on screen, there is no stamp. The shell needs the
community's time zone, which `getPageShellContext` does not provide today.

Adopters in this batch: the moved list pages whose main list is one query. The
rest adopt as they are touched.

## 11. Page weight

Budgets are the limit, and the aim is no increase on `/communities/[id]/compliance`:
the second shell, the tab row, the brand slot and web's use of `NavRail` all
go, which should pay for what arrives. The profile menu, switcher popover,
upgrade dialog and community picker stay as they are loaded today. The tooltip
must not pull a new library into the shell chunk. "Next deadline" may load with
`next/dynamic` into its reserved space; that needs no further approval. If a pull request cannot stay
inside the hard budget, stop and bring it to the owner rather than raising it.

## 12. Order

Three pull requests for the shell, then one that only adds stamps. Each is
complete by itself, and each waits for the owner's approval with screenshots.

1. **Delete the second shell.** `top-nav-flag.ts`, the `NEXT_PUBLIC_TOP_NAV_ENABLED`
   define, `.env.example` line, `DesktopNavSlot`, the `topNav` and `atDesktop`
   props, the Directory's flag branches and the flag's tests. `top-nav-slots.tsx`
   is edited, not deleted (`ShellBrandSlot` is still the phone's and the
   portfolio's way home), and `brandAtDesktop` keeps its `portfolioPage` half.
   Before starting, confirm production renders the rail at 1440: if the variable
   is on there, stop and ask. Keep the flag-off cases of its tests. Phones keep their
   tab row until 2. No visible change.
2. **Sidebar, rail, drawer, portfolio rail**, the top bar's collapse and menu
   buttons and phone layout, the profile menu's head, the cookie, icons, the
   board's Compliance link, the editor's rail. Deletes the tab row
   (`top-nav*.tsx`, `tabsInScope`).
3. **"Next deadline" and the running head** with the reference pages' stamps
   (Packages, Visitors, Emergency Alerts).
4. **Stamps on the other moved list pages.** Additive.

In the editor (2), `AppSidebar` gets an explicit rail form at every width, the
placeholder's width matches it, and the fixed 16px root there makes it 56px
rather than 72px, so the editor's canvas gains 16px. It stays hidden below 1024
as today. `PM` pages and the editor are checked at 1024 and 1440.

## 13. Checks

- Unit: the item list per role, plan, lapse and community type matches what
  `AppSidebar` builds today (snapshot taken before the change), except the two
  changes in sections 6 and 7; cookie parsing and migration; icon uniqueness;
  visibility with and without a designation; every row of 9.2 and 9.3 including
  posted late, HOA product-default, an ungenerated checklist, a missed past
  notice, a meeting already started, twenty ties, under the size threshold, and
  error; the
  agreement test of 9.2; the formatter at each boundary; 401, 403 and 404 for
  the route, and that it does not complete `check_compliance`.
- Accessibility: axe over the full sidebar, rail, drawer, top bar and profile
  menu, each proven to have rendered; keyboard-only drawer open, move, close
  and focus return; 44px targets below 768.
- Browser: no horizontal overflow from 320 to 1920; the panel beside the list
  at 1280 with and without a 15px scrollbar; the saved choice does not change
  width after first paint, expanded and collapsed, at 1280 and 1440; the
  selected item is visible on every navigation item at 1280x720. Update
  `responsive-overflow`, `design-direction-pilot` and any spec that uses the
  tab row or "More".
- Screenshots, default large text, before each approval: 1280x720, 1440x900,
  1920x1080, 1024 and 375 as a root manager with real rows, a board member who
  owns a unit, a unit owner, a tenant, an Essentials root manager, a lapsed
  manager, an apartment manager, a portfolio page, a 40-character community
  name, and the website editor.
- Revert-check for each behaviour, and the security and code review gate, per
  pull request.

## 14. Differences from the parent design and the mockup

- "Next deadline" follows the owner's words (managers and board), not "anyone
  who can open Compliance", which would include every unit owner.
- It shows only overdue, owed now and the next 7 days, so that "Nothing due
  this week" is literal. The mockup's "9 days left" example becomes 5.
- The mockup first drew the side panel beside the Packages table at 1280. The
  kit keeps it above a table until the content is 1280px wide, so the saved
  mockup draws that.
- "Nothing due this week" is withheld when anything else needs attention, and an
  item shows "+N" when others share its level. Neither was drawn.
- Help and Settings are not in the sidebar. Website is not in the portfolio
  list. Menu button at 768 to 1279. Collapse is in the top bar.
- **Fixed coral needs no work.** The semantic tokens resolve at `:root`, where
  `--theme-primary` is unset, so signed-in buttons are already coral in
  communities with a custom colour (seen in all three seeded communities). The
  token definition is left alone here.
- `design.md` and `DESIGN.md` gain the new navigation and lose the tab row; the
  parent design's section 6 gets a pointer here.

**As built.**

- The Emergency alert detail is a table page, so its side panel stays above the content at 1280; the 960px threshold applies to row-list pages such as the Emergency list.
- The Directory split pane heights were measured (31.25rem and 20.4rem) and its 28rem floor is kept.
- The rail shows every row even when its group is folded.
- The portfolio sidebar shows Templates only when GET /api/v1/pm/portfolio/templates succeeds (it 403s without the plan); loading and errors show no row, and it is last so a late row moves nothing.
- The shared Button shim was pointed at its own file to keep page weight inside the budget.

## 15. Known and left

- About 32 help articles describe the old sidebar, tab row or "More". They stay
  wrong from the merge of pull request 2 until the owner's help refresh.
- A first load whose selected item is below the fold moves the list once.
- The sidebar's saved choice is per host, so it is not shared between a
  community's own subdomain and `pm.`.
- The old environment variable can be removed from Vercel by the owner at any
  time after 1; it does nothing.

## 16. Left to the builder

Component and file names; how the tooltip is made; CSS structure; whether the
top bar's chip and the future in-page time-left chip share a component now;
test layout. Not left: the gates, 9.2's order, 9.5's separate route, and the
budgets.
