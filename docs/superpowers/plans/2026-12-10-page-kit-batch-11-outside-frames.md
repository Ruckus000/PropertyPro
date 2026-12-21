# Page kit batch 11 (frames outside the shell) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The 13 pages outside the signed-in shell share the app's type, rules, colour meaning and glyphs in their own frames, and `scripts/page-template-baseline.json` ends empty.

**Architecture:** There are two shared frames: `AuthFrame` for auth and signup, and `BareFrame` for public and not-found pages. The signing page gets a margin layout. The editor gets a top-bar touch-up. A global print stylesheet covers printing. One task per PR (Tasks 1–9 map to PRs 1–9), except that PR 6 depends on PR 5's extraction.

**Tech Stack:** Next.js 15, React 19, Tailwind, vitest + Testing Library, Playwright (CI e2e, plus the production smoke in `playwright.prod.config.ts`).

**Spec:** `docs/superpowers/specs/2026-12-10-page-kit-batch-11-outside-frames-design.md`. Read your section; its words are the copy to use.

## Global Constraints

- **Unchanged behaviour:**
  - auth, redirects and `returnTo`;
  - tenant branding through `resolveAuthPageBranding` (cssVars, logo, name);
  - Stripe flows: embedded checkout mounting, provisioning polling and auto-login, demo upgrade and converted;
  - the signing page's legal semantics: consent text and version, Finish and Decline, the code gate, the paper alternative;
  - public access to the transparency page, with host routing and the indexing flag;
  - the audit print page's cross-site guard and its audit entry.
- **Strings and ids to keep:**
  - **activation-smoke:**
    - `/login` → `/auth/login?returnTo=`;
    - on `/signup/checkout` and `/signup/checkout/return`, a heading matching /restart checkout/i and a link matching /back to sign up/i.
  - **pdfjs-runtime:** `/auth/login` loads.
  - **marketing-smoke:** reserved paths give a 404 with a `<main>`.
  - **CI e2e:**
    - signing: `finish-signing`, `consent-checkbox` and the heading focus;
    - accept-invite: its form ids and labels;
    - the signup steps' labels and buttons;
    - demo-flows.
  - Grep `apps/web/e2e` for each page's route and strings before changing text.
- **Kit and styling:**
  - Kit imports are by file path: `@propertypro/ui/components/shared/{section,step-strip,status-glyph,record-row}`.
  - `AlertBanner` comes from `@/components/shared/alert-banner`; Button, Input, Label, Dialog and AlertDialog from `@/components/ui/*`.
  - Coral is for the primary action and links only.
  - Status is a `StatusGlyph` with its word.
  - The display face appears only on titles and headline figures.
  - No card inside a card. No raw palette classes, arbitrary px, new `dark:` classes, or slash-opacity on semantic tokens.
  - Errors carry an icon, a word and the server's wording, via `failureMessage(error, fallback)` where a request failed.
- **Page-template guard:** each page carries the first line `// page-template:exempt — <frame> frame (page-anatomy spec §10)`, where `<frame>` is one of auth, signing, editor, bare or print. The page's line leaves `scripts/page-template-baseline.json` in the same commit.
- **Process:**
  - `pnpm test <path>`, never `--`.
  - Never stage `docs/superpowers/` or `.superpowers/`. No bare `git stash`. No attribution lines.
  - Check `git branch --show-current`.
  - Never read `.env*`.

## Review Focus

1. **Tenant-branded sign-in:** a sign-in on a community subdomain still shows that community's logo, name and colours.
2. **Signing on a phone at 375 and at 200% zoom:** Finish stays reachable (sticky footer and `short:`). The field list and the consent text don't push Finish off-screen, and the consent text is shown in full.
3. **Interrupted checkout:** a person returns to checkout with no session, or a mid-provisioning failure, and sees a heading, the reason and a way back. Never a blank.
4. **Transparency page signed out:** it renders on the community's host with the brand bar, and a lapsed subscription still 404s.
5. **Print:** a signed-in page printed from the browser shows no sidebar, top bar or panel; chips print as words; table headers repeat on each page.

---

### Task 1: AuthFrame and the simple auth pages (PR 1)

**Files:**
- Create: `apps/web/src/components/auth/auth-frame.tsx`
- Modify:
  - `app/auth/forgot-password/page.tsx` and `components/auth/forgot-password-form.tsx`
  - `app/auth/reset-password/page.tsx` and `reset-password-form.tsx`
  - `app/auth/verify-email/page.tsx`
  - `app/auth/accept-invite/page.tsx` and `components/auth/set-password-form.tsx`
  - `components/signup/checkout-missing-session.tsx`
- Modify: their tests; `scripts/page-template-baseline.json` (remove the forgot, reset, verify-email and accept-invite lines).

**Interfaces:**
- Produces: `AuthFrame({ branding?, title, description, children, aside?: ReactNode, legal?: boolean })`. `branding` takes the shape `resolveAuthPageBranding` returns (read it). `aside` is the `lg` text margin that Task 2 uses.

- [ ] **Step 1: Write the failing tests.**
  - Each page renders a display-face `<h1>`, one description, one full-width primary and the legal links.
  - Every error state shows an icon and a word (reset-password's expired, error and done; forgot-password's failure).
  - verify-email has no card, and its "Check again" button re-runs the check.
  - accept-invite has a `<main>` and an `<h1>` in its invalid branch.
  - `CheckoutMissingSession`'s heading still matches /restart checkout/i and its link /back to sign up/i.
- [ ] **Step 2:** Run the tests; they should fail.
- [ ] **Step 3: Implement** spec §1, AuthFrame plus PR 1. Add the exempt markers and drop the baseline lines.
- [ ] **Step 4: Run the checks.**
  - The focused tests, `pnpm typecheck`, `pnpm lint`.
  - The full `pnpm test`.
  - Add `responsive-overflow` blocks for forgot-password and reset-password, signed out. Follow existing signed-out blocks if any; if the spec's helpers need a login, say so. Bump `expectedTestCount`.
  - Commit: "Auth frame: forgot, reset, verify email, invite and checkout-missing on one column".

### Task 2: Login on AuthFrame (PR 2)

**Files:** `app/auth/login/page.tsx`, `components/auth/login-form.tsx` (layout only), their tests, the baseline.

- [ ] **Step 1: Write the failing tests.**
  - No photo panel: there is no `/site-looks/` image, no gradient and no "Welcome back" eyebrow.
  - The wordmark is visible at every width.
  - `AuthFrame`'s `aside` renders the margin text.
  - Tenant branding (logo and name) still shows.
  - The error box keeps role=alert, an icon and the server's words; the reset-success notice keeps its icon and words.
- [ ] **Step 2:** Run the tests; they should fail.
- [ ] **Step 3: Implement** spec §1, PR 2.
- [ ] **Step 4: Run the checks.**
  - The focused tests and `pnpm test apps/web/__tests__/auth`.
  - Confirm `e2e/pdfjs-runtime.spec.ts` and `activation-smoke.spec.ts` still match. The controller runs `test:e2e:prod`.
  - Commit: "Login: one column with a text margin; the photo panel is gone".

### Task 3: Checkout return (PR 3)

**Files:** `components/signup/provisioning-progress.tsx`, `app/(public)/signup/checkout/return/page.tsx`, the tests (`provisioning-progress.test.tsx`).

- [ ] **Step 1: Write the failing tests.**
  - The stages render as rows with a `StatusGlyph` and a word each.
  - There are no tinted boxes or badge, and buttons are the shared `Button`.
  - A failure shows an icon, a word and the server's wording, with a way back.
  - Polling and redirect behaviour is unchanged: keep the existing tests green.
- [ ] **Step 2:** Run the tests; they should fail.
- [ ] **Step 3: Implement** spec §1, PR 3.
- [ ] **Step 4: Run the checks.** Focused tests and the full suite. Commit: "Checkout return: provisioning as a step list in the auth column".

### Task 4: Signup on the step strip (PR 4)

**Files:**
- `app/(auth)/signup/page.tsx`
- `components/signup/front-porch/signup-flow.tsx`, `front-porch-shell.tsx`, `trial-step.tsx`, `front-porch.css` and `motion.ts` (delete what becomes unused)
- The tests (`front-porch-flow.test.tsx` and its siblings)
- The baseline

- [ ] **Step 1: Write the failing tests.**
  - The flow renders `StepStrip` with the right current step.
  - There is no community card aside and no `fp-enter` class.
  - Notices are `AlertBanner`s.
  - Every existing field id, label and button name survives. Grep `e2e/signup-*.spec.ts` and `onboarding-first-run.spec.ts`.
- [ ] **Step 2:** Run the tests; they should fail.
- [ ] **Step 3: Implement** spec §2. Drafts, validation and the Stripe step must not change.
- [ ] **Step 4: Run the checks.** Focused tests and the full suite. Commit: "Signup: the auth column with the step strip; the community card is gone".

### Task 5: Signing page extraction (PR 5, no behaviour change)

**Files:** `app/sign/[submissionExternalId]/[slug]/page.tsx` → new components under `components/esign/sign/`.

- [ ] **Step 1: Run** `apps/web/__tests__/esign` and record the result as the baseline.
- [ ] **Step 2: Extract** the header, document, notices, consent, footer and state into components. Move only; change no markup, ids or text.
- [ ] **Step 3: Run the checks.**
  - The same tests must pass, with edits to imports only.
  - `pnpm typecheck` and `pnpm lint`.
  - Commit: "Signing page: split into components, no change in behaviour".

### Task 6: Signing page document and margin (PR 6)

**Files:** the components from Task 5, a new `signing-field-list.tsx`, the tests, the baseline.

- [ ] **Step 1: Write the failing tests.**
  - From `lg`, a margin holds, in order: who asked, progress, the field list, the consent, then Finish and Decline.
  - Each field row has a `StatusGlyph` (not-started or done) with its word and label. Selecting a row focuses that field.
  - Below `lg`, Finish and Decline are in the sticky footer.
  - The PDF has no card, and there is no card-in-card.
  - `finish-signing`, `consent-checkbox`, the heading focus and the notice strings are unchanged.
- [ ] **Step 2:** Run the tests; they should fail.
- [ ] **Step 3: Implement** spec §3 (PR 6), then add the exempt marker and drop the baseline line.
- [ ] **Step 4: Run the checks.** Focused tests and the full suite. The controller runs the CI e2e `esign-and-documents-flow` and `pdfjs-runtime` on the sandbox. Commit: "Signing page: the document beside a margin of progress, fields and consent".

### Task 7: Website editor top bar (PR 7)

**Files:** `components/pm/site-editor-v3/EditorTopBar.tsx`, `StatusLine.tsx` / `EditorRoot.tsx` (stamp placement), LookChooser, preset-cards, PhotoPicker and StockPhotoPicker (selection colour), `app/(site-editor)/pm/website-editor/page.tsx` (marker), the tests, the baseline.

- [ ] **Step 1: Write the failing tests.**
  - The top bar's `<h1>` is the community name in the display face, with "Edit website" as the line above it.
  - The saved stamp sits in the top bar.
  - The selection states use the ink look; no `text-interactive` or coral border remains on a selected tile.
- [ ] **Step 2:** Run the tests; they should fail.
- [ ] **Step 3:** Implement spec §4.
- [ ] **Step 4: Run the checks.** Focused tests and the full suite. Commit: "Website editor: the site is the title; saved stamp in the top bar; ink selection".

### Task 8: BareFrame — transparency, demo, not-found (PR 8)

**Files:**
- Create: `components/shared/bare-frame.tsx`
- Modify:
  - `app/public-transparency/page.tsx` and `components/transparency/*`
  - `app/demo/[slug]/{page,upgrade/page,converted/page}.tsx` and `components/demo/*` (the upgrade form and polling client)
  - `app/not-found.tsx` and `app/(public)/[subdomain]/not-found.tsx`; check `app/public-site/not-found.tsx`
- Modify: the tests; the baseline (transparency and the 3 demo lines).

- [ ] **Step 1: Write the failing tests.**
  - The brand bar shows the community name (or PropertyPro on the root not-found).
  - Transparency sections are `Section`s, not `Card`s; there is no eyebrow in link colour and no print card-in-card; status cells show a glyph and a word.
  - The demo upgrade tiles use the ink selected look; errors show an icon and a word.
  - Converted steps show glyphs and words.
  - Not-found keeps the 404 and `<main>`.
  - Signed-out access to transparency is unchanged, and the lapsed gate still 404s.
- [ ] **Step 2:** Run the tests; they should fail.
- [ ] **Step 3:** Implement spec §5.
- [ ] **Step 4: Run the checks.** Focused tests and the full suite. Commit: "Bare frame: transparency, demo and not-found under a brand bar".

### Task 9: Print (PR 9)

**Files:** `apps/web/src/app/globals.css` (`@media print`), the shell chrome (mark it for print, and add a print-only running head), `app/(print)/audit-trail/print/page.tsx`, the tests (a CSS test that reads `globals.css` for the print rules, and the audit print tests), the baseline.

- [ ] **Step 1: Write the failing tests.**
  - `globals.css` has a `@media print` block that hides `[data-print-hide]` (or the chosen marker), shows `[data-print-only]`, and repeats `thead`.
  - The shell marks the sidebar, top bar, drawer, panel and help button.
  - The running head renders the page title, community and printed-at stamp.
  - The audit print table header has an ink rule.
- [ ] **Step 2:** Run the tests; they should fail.
- [ ] **Step 3:** Implement spec §6. Add the exempt marker on the audit print page; the baseline should now be `[]`.
- [ ] **Step 4: Run the checks.** Focused tests and the full suite. The controller takes print-emulation screenshots. Commit: "Print: one stylesheet for every page; the audit record prints with a running head".
