# Page kit batch 10 (Help) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One help dialog replaces the side panel. The help center, and the help pages that move into it, follow the anatomy spec's §9. Manage FAQs moves onto `PageLayout`.

**Architecture:** Three PRs: PR 1 is Tasks 1–2, PR 2 is Tasks 3–5, PR 3 is Tasks 6–7. The help center keeps its own frame (`HelpCenterShell`), and its pages are page-template-exempt with a reason. Manage FAQs uses the app's `PageLayout`.

**Tech Stack:** Next.js 15 App Router, React 19, TanStack Query, Tailwind container queries, vitest + Testing Library, Playwright, the `scripts/help-capture` tooling.

**Spec:** `docs/superpowers/specs/2026-12-10-page-kit-batch-10-help-design.md`. Read the section for your task; its words are the copy to use.

## Global Constraints

- **Imports:** kit parts by file path (`@propertypro/ui/components/shared/...`). `PageHeader` from `@/components/shared/page-header`; `AlertBanner` from `@/components/shared/alert-banner`; Dialog, Sheet, AlertDialog, Button, Input and Textarea from `@/components/ui/*`.
- **Colour and status:**
  - Coral only on the one filled primary in a region, and on links.
  - Status is a `StatusGlyph` with its word.
  - No raw palette classes, no arbitrary px values, no new `dark:` classes, and no slash-opacity on semantic tokens.
- **Data states:**
  - Read `isError` before drawing an empty state.
  - Get failure words from `failureMessage(error, fallback)`.
  - Never use `window.confirm`.
- **Unchanged:** no URL changes; access checks and redirects stay as they are; the reader-based article visibility (`resolveHelpReader`) stays as it is.
- **Writing:** sentence case for titles, labels and buttons.
- **Help-center frame:** each page carries the leading comment `// page-template:exempt — help center reading frame (page-anatomy spec §9)` and leaves `scripts/page-template-baseline.json`.
- **Baselines:** design-token baseline entries may only shrink.
- **Process:**
  - `pnpm test <path>`, never `--`. Never stage `docs/superpowers/` or `.superpowers/`.
  - No bare `git stash`. No attribution lines.
  - Check `git branch --show-current` before committing.
  - Never read `.env*`.

## Review Focus

1. **No community:** a person with no community (picker, Welcome-less states, portfolio pages) presses the top-bar Help button or `?`. Nothing opens empty: the button is hidden and `?` is a no-op there.
2. **Deep links:** a `?help=<cat>/<slug>` link still opens the dialog on that article, and closing it still strips the param.
3. **Article visibility:** a resident reading `/help/statutes` sees only statutes cited by articles they may read. A statute with no such article is a 404 for them, as today.
4. **The dialog after the shared change:** the article body is shared by the dialog and the article page. Any change to callouts or statute chips must still render correctly in the dialog, which is narrow and has no margin column.
5. **Manage FAQs failures:** a failed save or delete keeps the typed text and shows the server's words. A delete is confirmed in an `AlertDialog`.

---

### Task 1: The help dialog is the only help surface

**Files:**
- Delete:
  - `apps/web/src/components/help/help-widget.tsx`
  - Its tests: `apps/web/__tests__/help/help-widget-sizing.test.tsx`, `help-widget-contextual-gate.test.tsx`, `help-widget-keyboard.test.tsx`, `widget-resilience.test.tsx`. Read each first: carry any assertion that still applies to the dialog over to its tests.
- Modify:
  - `apps/web/src/components/layout/app-shell.tsx`
  - `app-top-bar.tsx`
  - `apps/web/src/components/shared/page-header-help-button.tsx`
  - `apps/web/src/components/help/help-docs-modal.tsx` (drop `flagEnabled`; receive the no-match signal)
  - `help-widget-provider.tsx` (`?` respects "no community")
  - `apps/web/next.config.ts` (drop the flag mapping)
  - `apps/web/src/components/leases/roster/LeaseRosterPage.tsx` (comment)
- Tests:
  - Update the modal, search-panel, deep-link, provider, shell, top-bar, axe and page-header tests that pass `flagEnabled` or mock `help-widget`.
  - Update `apps/web/__tests__/integration/help-docs-modal.integration.test.tsx`, keeping its file name (`vitest.shared.ts` names it).

**Interfaces:**
- `HelpDocsModal({ communityId })`: no `flagEnabled`.
- `useHelpButtonAvailable()` is true when a provider exists and there is a community.

- [ ] **Step 1: Write the failing tests.**
  - The shell renders `HelpDocsModal` and `HelpDeepLinkHandler` when role and community are set, with no env var.
  - The shell renders neither, and hides the top-bar Help button, when there is no community. `?` does not open.
  - `PageHeaderHelpButton` renders with a provider and a community.
  - The dialog sends `help_contextual_no_match` to Sentry after 3 consecutive no-match paths, using the same event name and the same lazy import as the panel had.
  - A grep test (or an existing guard) asserts that no source file reads `NEXT_PUBLIC_HELP_DOCS_MODAL_ENABLED`.
- [ ] **Step 2:** Run them. They should fail.
- [ ] **Step 3: Implement per spec §1.** Keep the dialog on `next/dynamic`.
- [ ] **Step 4: Verify.**
  - Run the focused tests, `pnpm typecheck`, `pnpm guard:page-header`, `pnpm guard:design-tokens` and `pnpm guard:class-resolution`.
  - Run `grep -rn "HELP_DOCS_MODAL_ENABLED\|help-widget'" apps/web/src apps/web/__tests__ apps/web/next.config.ts`. It should be empty apart from the provider's own file names (`help-widget-provider`).
- [ ] **Step 5:** Run the full `pnpm test`, then commit "Help: the dialog is the only help surface; the side panel and its flag are gone".

### Task 2: Help content and tooling follow the dialog

**Files:**
- `apps/web/src/content/help/manager/getting-started/getting-around.mdx` and `resident/getting-started/getting-around.mdx`
- `scripts/help-capture/manifests/manager/getting-started/getting-around.json` and the resident one (the `gs-helppanel` shot targets `role=dialog`, waits for the dialog's first article heading, and clips to the dialog)
- `apps/web/src/content/help/media-index.json` (keep the entries consistent; do not invent image files)
- `scripts/help-capture/FIRST-RUN.md`
- `.design-sync/entry/index.ts`, `.design-sync/previews/PageHeaderHelpButton.tsx`, `.design-sync/NOTES.md`, `.design-sync/config.json`

- [ ] **Step 1: Rewrite the getting-around paragraphs.** Describe the Help button in the top bar and on each page, the `?` key, that the dialog opens on a guide for the page you are on, search, and "Open full help page".
- [ ] **Step 2: Update the manifests and FIRST-RUN.** Run `pnpm exec tsx scripts/verify-help-content.ts`; it should pass.
- [ ] **Step 3:** Update the `.design-sync` references so nothing describes the flag.
- [ ] **Step 4:** Commit "Help: getting-around guides and capture shots describe the dialog".

### Task 3: Help center home, topic and search

**Files:** `apps/web/src/app/(help)/help/page.tsx`, `[category]/page.tsx`, `search/page.tsx`, `components/help/center/help-center-shell.tsx` (only if needed), their tests, `scripts/page-template-baseline.json`

- [ ] **Step 1: Write the failing tests.**
  - **Home:** the `<h1>` is `copy.heroTitle`. There is no element with the classes `rounded-md border` around topics or guides. Topics render as groups, each with a heading link, its guide count and article links. "Most-used guides" renders as rows.
  - **Topic:** rows with title, description and read time.
  - **Search:** results as rows. "Answers from your community" appears when there are FAQs. No results gives one line with a topics link. If `searchArticles` can throw, a failure gives a sentence, not "no results".
- [ ] **Step 2:** Run them. They should fail.
- [ ] **Step 3:** Implement per spec §2 (Home, Topic, Search). Add the exempt comment to each page and drop their baseline lines.
- [ ] **Step 4: Verify.** Run the focused tests, `pnpm guard:page-template`, `pnpm guard:design-tokens` and `pnpm guard:class-resolution`. Then commit "Help center: home, topic and search as rows and rules".

### Task 4: Help article page

**Files:** `apps/web/src/app/(help)/help/[category]/[slug]/page.tsx`, `components/help/help-article-body.tsx` and `mdx-components.tsx` (callouts and the statute chip only), `media-frame.tsx` if needed, their tests, the baseline

- [ ] **Step 1: Write the failing tests.**
  - The callout renders an icon, a leading word and a left rule, with no tinted background class.
  - The statute chip is neutral (no `status-brand` class) and still links to `/help/statutes/<encoded ref>`.
  - The margin holds "On this page" and "Related".
  - Feedback comes before the disclaimer.
  - The dialog's article body test still passes.
- [ ] **Step 2:** Run them. They should fail.
- [ ] **Step 3:** Implement per spec §2 (Article). Add the exempt comment and drop the baseline line.
- [ ] **Step 4: Verify.** Run the focused tests, the help dialog tests and the guards. Then commit "Help center: article reading column, callouts and statute chips".

### Task 5: Contact and statutes move into the help center

**Files:**
- Move `apps/web/src/app/(authenticated)/help/contact/page.tsx`, `statutes/page.tsx` and `statutes/[ref]/page.tsx` to `apps/web/src/app/(help)/help/...`.
- Update their tests (grep `__tests__` for these routes) and the baseline.

- [ ] **Step 1: Write the failing tests.**
  - Each page renders inside `HelpCenterShell`: the "Back to PropertyPro" link is present.
  - **Contact:** three label-and-value rows. Email is a `mailto:` link and phone a `tel:` link. An admin with no contact set sees "Update contact info".
  - **Statutes:** rows with mono ref and "N guides".
  - **Statute detail:** the description "N guides cite it." and article rows. `notFound()` when there are none.
- [ ] **Step 2:** Run them. They should fail.
- [ ] **Step 3: Implement per spec §2 (Moved pages).**
  - Remove the old files. A route must not exist in both groups, or Next fails the build.
  - Check `guard:breadcrumbs` and `guard:page-header`, which root at `(authenticated)`.
  - Add the exempt comment and drop the three baseline lines.
- [ ] **Step 4: Verify.**
  - Run the focused tests, `pnpm typecheck`, and `pnpm guard:page-template`, `guard:breadcrumbs`, `guard:page-header` and `guard:design-tokens`.
  - Run `pnpm --filter @propertypro/web build`, or at least `next build`'s route check, to prove there is no duplicate-route error. The controller runs the full build if you cannot.
  - Commit "Help center: contact and statutes move into the reading frame".

### Task 6: Manage FAQs on PageLayout

**Files:** `apps/web/src/app/(authenticated)/help/manage/page.tsx`, `apps/web/src/components/help/help-faq-manage-client.tsx`, their tests, the baseline

- [ ] **Step 1: Write the failing tests.**
  - The page has a `PageLayout` (delegated comment if a client file owns it), the header "Manage FAQs", and one filled primary per region.
  - Delete asks in an `AlertDialog`.
  - A failed save shows the `failureMessage` words and keeps the text.
- [ ] **Step 2:** Run them. They should fail.
- [ ] **Step 3:** Implement per spec §3. The hooks or fetches it uses must throw `ApiRequestError`; change them only if they do not.
- [ ] **Step 4: Verify.** Run the focused tests and the guards. Then commit "Manage FAQs: on the page layout".

### Task 7: Docs

**Files:** `DESIGN.md`, `.claude/rules/design.md`

- [ ] **Step 1: Say what is now true.**
  - The help dialog is the only in-app help.
  - The help center pages use their own reading frame and are page-template-exempt for that reason.
  - Contact and statutes live there.
  - Manage FAQs is on `PageLayout`.
  - Keep the two files agreeing. Commit "Docs: help is one dialog and one reading frame".
