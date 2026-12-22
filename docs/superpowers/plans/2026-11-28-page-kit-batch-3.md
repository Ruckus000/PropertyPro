# Page kit batch 3: ARC requests, Elections, Polls, Forum (build plan)

Written 2026-11-28. Order and batches: `docs/superpowers/plans/2026-11-24-page-kit-rollout-order.md`.
Spec: `docs/superpowers/specs/2026-11-21-page-anatomy-design.md` (§5 page anatomy, §5.5 records, §5.6 templates, §5.7 states, §5.8 residents).

Six pages, all under `apps/web/src/app/(authenticated)/`, all listed in `scripts/page-template-baseline.json`.

## Rules for every page (carried from batches 1 and 2; the owner decided these)

- `page.tsx` keeps auth, permission, plan and feature gates exactly as today, then renders ONE component that owns `<PageLayout>`. First line: `// page-template: delegated to <path>`. Keep any existing `// breadcrumbs:exempt — …` marker in the same leading comment. Remove the page's line from `scripts/page-template-baseline.json`.
- Header: `PageHeader` in the `header` slot with `title`, `icon` (a ready lucide element), `description` (one sentence; the owner approves wording from screenshots), `actions`. At most one filled primary. A form's header has **Cancel only**; submit sits in the footer.
- List rows carry no Edit/Delete; those live on the record's page or panel.
- Records (§5.5): narrative records (ARC requests, forum threads) are `RecordRow`s in a `RecordList`; polls and elections are **cards** in a section with no border of its own.
- Every page handles loading (skeletons with the real header, `role="status"` or `aria-busy`), error (`SectionError` with Try again), empty/first run (`SectionFirstRun`), no results when filtered.
- `about={describeAccess(communityType, resource, scope)}` from `@/lib/access/describe-access` where the resource fits. Pick `residentScope` honestly ('own' for ARC: residents see only their units' requests).
- Form fields: primitives (`Input`, `Textarea`, `SelectTrigger`) already carry `border-edge-control`; hand-built `<input>/<select>/<textarea>` on these pages switch to `border-edge-control` now.
- Semantic tokens only; `guard:design-tokens` and `guard:class-resolution` must stay clean. No slash-opacity on semantic tokens. 44px touch targets below `md` (`min-h-11 md:min-h-0` on raw buttons/links).
- **No behaviour change.** Every action a page has today stays, with the same gates. Moving a dialog to its own route is NOT part of this batch.
- Keep every user-visible string the tests below assert on, unless the test is updated in the same commit for a reason stated in the commit message.
- Conditional heavy UI (first-run hero, dialogs only some roles open) loads with `next/dynamic` so `perf-check` budgets hold.

Reference pages to copy the structure from: `apps/web/src/components/contracts/contracts-list-page.tsx` (+ its `app/(authenticated)/contracts/page.tsx`), `contract-form-page.tsx`, `contract-detail-page.tsx`; `components/packages/packages-staff-page.tsx`, `packages-resident-page.tsx`; `components/emergency/emergency-{list,detail,new}-page.tsx`.

## Group A — ARC requests (branch `page-kit/b3-arc`)

Files: `arc-requests/page.tsx`, `arc-requests/new/page.tsx`; `components/violations/ArcSubmissionsTab.tsx`, `ResidentArcRequests.tsx`, `ArcSubmissionForm.tsx`, `ArcDecisionForm.tsx` (only if needed), `arc-status.ts`; tests `__tests__/violations/arc-submissions-tab.test.tsx`, `resident-arc-requests.test.tsx`, `arc-requests-page-access.test.tsx`, `arc-decision-form.test.tsx`, and ONLY lines ~148/217-219 of `__tests__/shared/data-table-consumers.test.tsx` (shared file).

1. **`/arc-requests` (list).** Two audiences (§5.8), one page each, both `template="list"`:
   - Reviewer (manager): title "ARC Requests" (or the current title), no primary. Toolbar filters = today's All / Submitted / Under Review / Approved / Denied with counts (counts are already computed). Records become `RecordRow`s: lead `StatusGlyph`, title = request title (a button that opens today's Review slide-over), preview = first line of the description, meta = project type · unit · submitted date, status word from `arc-status.ts`. The Review slide-over and `ArcDecisionForm` stay as they are. If the row move takes `ArcSubmissionsTab` off `DataTable`, update `data-table-consumers.test.tsx`'s ARC entry (remove it, or keep a DataTable render it still makes) and say so in the commit.
   - Resident: primary "New request" in the header (hidden in first run, where the first-run action owns it). Their requests as rows or as today's cards, whichever keeps the rule-reference block, "Committee notes" and Withdraw readable; the rule block stays ABOVE the notes and keeps the labels "Rule or covenant relied on" (denial) / "Rule reference". Withdraw keeps `window.confirm` and the one-button-per-own-request rule. First run keeps "No architectural requests yet" and "Start a request" with its href.
2. **`/arc-requests/new` (form).** `template="form"`, header Cancel only (back to `/arc-requests?communityId=…`), "Submit request" in a footer action bar. Fields and validation unchanged. The zero-unit card ("Your account isn't linked to a unit yet" + the paragraph + "Back to ARC requests") becomes the page's state on the kit (a `Section` with that copy), still under the same header.
3. HB 1203 text in `ArcDecisionForm` (lines ~80, 86-87, 139-141) must survive byte-identical, with its `aria-describedby`.

## Group B — Community Board: Polls, Forum, Forum thread, Elections (branch `page-kit/b3-board`)

Files: `communities/[id]/board/layout.tsx`, `board-chrome.tsx` (+ `__tests__/board/board-chrome.test.ts`), the four `page.tsx`, `components/board/board-polls-panel.tsx`, `board-forum-panel.tsx`, `board-elections-panel.tsx`, `components/board/polls/*`, `components/board/forum/*`, `components/board/elections/*` (only as needed), `__tests__/app/board/elections-page.test.ts`, `__tests__/board/forum-thread-detail.test.tsx`. `hooks/use-board.ts` only if unavoidable. One PR: the four pages share one header and cannot move apart.

1. **Board header → tabs.** Today `BoardChrome` (rendered by the layout) paints the community-name eyebrow, `PageHeader title="Community Board"`, an elections-pending sentence and the Polls/Forum/Elections pill nav, so each page has no header of its own, and the thread page already paints a second `<h1>`. Change: the layout keeps every gate and stops painting; it provides `{ communityId, electionsEnabled }` through a small client context (or props), and a `BoardTabs` component renders the same three links (elections hidden when `!electionsEnabled`, `aria-current="page"`, `isBoardTabActive` kept and still exported/tested) into `PageLayout`'s `tabs` slot. Use the tab styling the kit already uses elsewhere (see how `QuickFilterTabs`/`TabsTrigger` look, owner: solid black pills are "too heavy").
2. **Polls / Forum / Elections (tabbed list pages).** Each renders `PageLayout template="list" records="cards"` (forum: `records="rows"`) with `PageHeader title="Community Board"`, one description sentence, and its own primary: Polls "Create poll" (managers only, as today), Forum "New thread" (every member, as today), Elections none. The elections-pending sentence becomes part of the description while elections are gated. Drop the community-name eyebrow (the shell shows the community).
   - Polls: cards keep voting, "Your vote is recorded.", "This poll has ended.", results rule. Empty → `SectionFirstRun` with the `no_board_polls` copy.
   - Forum: threads become `RecordRow`s: title link to the thread, preview = first line of the body, meta = Pinned / Locked words (and author/date only if the list API already returns them; do not add an API field). Empty → `no_board_threads` copy.
   - Elections: cards keep the receipt summary, "View Details" (the dialog stays a dialog), "Snapshot Eligibility" for draft + `canAdminister`. Empty → `no_board_elections` copy. **The attorney-review state is the only thing production shows on this page today** (every prod community has `electionsAttorneyReviewed = false`): render it on the kit (same header, tabs, a `Section` with "Attorney review required before elections", "Elections will appear after attorney review is complete. Polls and forum discussions are available now." and the "Go to polls" link). `elections-page.test.ts` asserts on the returned element; keep its assertions meaningful (textContent, the link href, panel props incl. a board-seat resident getting `isAdmin=false`, `canAdminister=true`), updating how they reach the element if the page now returns a wrapper.
   - Statutory copy in `election-vote-form.tsx` ("This election uses a secret ballot.", "Your secret ballot receipt is ready.", the non-secret variants), the quorum tooltip and "These actions are re-authorized on the server before they are applied." stay byte-identical. Do not touch the elections service or migration `0062`.
3. **Forum thread (`[threadId]`).** `template="detail"`, no board tabs. `PageHeader` title = thread title, status (Pinned/Locked) beside it, actions = Pin/Unpin and Lock/Unlock for managers (outline, at most one primary). Body, then a "Replies" `Section`, then the reply form. Locked banner, delete-reply AlertDialog, tombstones, and every accessible name `forum-thread-detail.test.tsx` asserts stay. Loading/error/not-found on the kit (not found: same header frame, "Thread not found").

## What to verify before handing back (each builder)

- `git branch --show-current` is your named branch before every commit.
- `pnpm install --frozen-lockfile` once in the fresh worktree, then build workspace packages the app imports (`pnpm --filter "./packages/**" build` or `pnpm build --filter=@propertypro/web^...`).
- `pnpm typecheck`, full `pnpm lint` (all guards, incl. `guard:page-template`, `guard:page-header`, `guard:breadcrumbs`, `guard:design-tokens`, `guard:class-resolution`, `guard:responsive-geometry`), and `pnpm test <each touched or listed test path>` (no `--`). Report the exact commands and pass/fail counts.
- No new test files that write inside the repo tree at runtime.

## After the builders (parent session)

1. Independent review of each diff (diff saved to a file; reviewers have no shell).
2. Screenshots with real rows: sandbox + `pnpm help:capture:fixtures` (seeds an ARC request, a poll, a forum thread and three elections on Sunset Condos, attorney-reviewed locally), as a manager (`root_sunset`), an owner and a tenant, at 1440 / 1280 / 768 / 375; plus the elections attorney-review state and Palm Shores' plan-locked state.
3. Full `pnpm test` on each branch, then PRs one at a time (A then B, merging `origin/main` in between for the baseline file).

## Open questions for the owner (shown with the screenshots, not decided in code)

- Elections detail and the ARC review are still a dialog / slide-over. A page per election or per request (as Contracts got in #1559) would be a separate request.
- Board tabs: whether "Community Board" stays the page title on all three tabs.
