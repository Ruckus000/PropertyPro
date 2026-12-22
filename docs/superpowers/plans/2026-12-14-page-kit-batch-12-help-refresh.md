# Page kit batch 12: help content refresh — plan

Spec: `docs/superpowers/specs/2026-12-14-page-kit-batch-12-help-refresh-design.md`
(the decision ledger there is normative). Audit:
`docs/superpowers/reports/2026-12-14-help-content-audit.md`.

Status: awaiting owner approval. No article, manifest or image is edited or committed
before that.

## 1. How every PR is built

1. **Builder** (subagent, `model: "sonnet"`, its own worktree off `main`, branch
   `page-kit/b12-<area>`; checks `git branch --show-current` before committing):
   - edits the area's articles from the audit report's findings, confirming each
     against the code before changing a word;
   - fixes the area's manifests (role and label selectors, D5);
   - reports the diff and the list of shots it expects to change.
2. **Capture** (me, in my sandbox; builders cannot see the browser): merge the
   builder branch into my capture worktree, `pnpm help:capture <section>/<category>`
   for each category in the area, then look at every image it wrote, at 1x, and
   check it shows the control its step names (not a skeleton, an empty state, the
   marketing page or the wrong row). A wrong image goes back to the builder with the
   reason. Images and `media-index.json` are committed on the builder's branch.
3. **Read-through** (me): open each changed article in the help dialog and the
   help center in the sandbox at 1440 and 375, beside the screen it describes, and
   follow its steps.
4. **Review gate** (independent subagent, fresh context, given the diff and the
   images, not my conclusions): wording against the screens and the rules in
   `.claude/rules/design.md` (UX writing, "Canceled", status words), manifest
   selector quality, and image correctness. Findings go back to the same builder;
   one fix wave per PR.
5. **Checks before push** (outputs read, not just exit codes):
   - `pnpm guard:help-content`
   - `pnpm test apps/web/__tests__/help` (includes `corpus-render` and
     `website-editor-articles`), and `pnpm test apps/web/__tests__/accessibility/canceled-spelling.test.ts`
   - `pnpm lint` and `pnpm typecheck` when a PR touches `scripts/` or a component
   - `pnpm test scripts/__tests__/<file>` for any capture-tooling test
6. **Push and PR only on the owner's go-ahead for that PR.** Merge only on the
   owner's go-ahead, with every check on the exact head commit green (e2e and
   integration-tests included). PRs merge one at a time; the next one merges `main`
   in first (`media-index.json` is shared).

## 2. The PRs

Order: PR 1 first (the others use its tooling and fixture); PRs 2–6 in any order
after it, one at a time.

### PR 1 — capture tooling, example data, getting started (`page-kit/b12-foundation`)

- `capture.ts`: `{date:+N}` / `{datetime:+N@HH:MM}` in fill values (D3); optional
  per-shot `viewport` (for O3 phone shots); unit test for the date resolver.
- `manifest-schema.ts`: the shot `viewport` field.
- `fixtures.ts`: the non-demo join-community condo (D4), and the example rows the
  image review found missing (D14): an overdue compliance record, an open deposit on a
  unit that can transfer, a paid assessment for the owner's payment history, a few
  notifications, an audit event with old and new values.
- `scripts/fixtures/demo-data.json`: deleted or regenerated (O2).
- `FIRST-RUN.md`: rewritten for this run (prerequisites, what stays uncaptured and why,
  the fixture list).
- Articles: `manager/getting-started/*` (4) and `resident/getting-started/*` (4):
  the navigation rewrite, both dashboards, join a community, community digest,
  Manage FAQs.
- Manifests and images for those 8 articles, phone shots of the drawer (O3).
- If O1 is option 1: one clip (`your-dashboard`, manager) to measure size and look,
  before the other 16 are made in their area PRs.

Done when: `pnpm help:capture manager/getting-started` and `resident/getting-started`
report 0 failures; the date resolver test is revert-checked (delete the offset
addition, the test goes red); a fresh sandbox's join search finds the fixture.

### PR 2 — leases, apartment, residents (`page-kit/b12-leases`)

20 articles: `manager/leases/*` (14), `manager/apartment/*` (2),
`resident/apartment/*` (1), `manager/residents/*` (3). The leases page lost its tiles
and `#roster-title`, and visitors' **Revoke** moved into a row menu. Past-dated fills
move to `{date:+N}`.

### PR 3 — compliance and website (`page-kit/b12-compliance-website`)

20 articles: `manager/compliance/*` (5), `manager/website/*` (15). The late-posted
wording (owner decision 2026-12-08), **Doesn't apply to us**, `cp-upload`'s dialog,
the editor's icon-only top-bar buttons below 1536px, and new manifests for the five
website-editor articles with steps (D11).

### PR 4 — documents, e-sign, announcements, emergency, building, board, account (`page-kit/b12-records`)

17 manager articles: `account` (3), `announcements` (1), `board` (3), `building` (3),
`documents` (4), `emergency` (1), `esign` (2). The building heading ids, e-sign
**Clone**/**Archive** in the More menu, Emergency Alerts' sidebar item and Send later,
announcement actions on the record page.

### PR 5 — violations, ARC, meetings, maintenance, payments, portfolio (`page-kit/b12-operations`)

14 manager articles: `violations` (2), `meetings` (3), `maintenance` (1), `payments`
(2), `pm` (6). Violations and ARC rows open the record (all of their shots break
today), hearing date-and-time, the meeting-notice warning date, the Status form in
Operations, the portfolio wording.

### PR 6 — resident articles (`page-kit/b12-resident`)

24 articles: `resident/{account (4), announcements (1), board (4), building (3),
documents (1), emergency (1), esign (1), maintenance (2), meetings (1), payments (2),
violations (4)}`. Resident shots log in as `owner`, `tenant` or `board_member` per
`AUTHORING.md`.

## 3. After the last merge

- One full `pnpm help:capture --all` on `main` in a fresh sandbox: 0 failures beyond
  D12, and no image differs from the committed one in anything but the capture date.
- Close-out note in the shared notes folder: what merged, rulings, follow-ups.
- Stop the sandbox.

## 4. Risks

- **Docker memory.** Five other stacks share the 7.7 GiB VM; this sandbox runs trimmed
  (5 containers: no studio, realtime, edge runtime, SMTP). Realtime off means the bell
  never shows a live update; no shot depends on it.
- **Seed drift between PRs.** Shots for later PRs are captured after earlier PRs
  merge, so a fixture change in PR 1 reaches them. Re-run
  `help:capture:fixtures` after merging `main` into a builder branch.
- **Stateful flows.** Lease (and a few other) shots change rows as they run. Capture
  them after `pnpm agent:env:reset` + `help:capture:fixtures`, one category at a time,
  and re-run the whole category if any shot is retaken (D15).
- **Selector churn.** A future page change breaks shots again. D5 (role and label
  selectors) limits it; the full run in section 3 is the check.
