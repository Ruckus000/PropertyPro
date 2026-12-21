# Page kit batch 11: frames outside the shell

**Owner decisions (2026-12-10):**
- **Login (spec decision 12):** the photo panel is replaced by a quiet text margin.
- **Signup:** uses the shared step strip in the auth column. The community-card preview and its motion are dropped.

Calls marked "(my call)" are mine.

**Binding sources:**
- `docs/superpowers/specs/2026-11-21-page-anatomy-design.md` §10 (frames outside the shell) and §11 (visual language).
- The direction rules in `.claude/rules/design.md`.

## Intent

The pages people see before they sign in, while they sign, while they edit their website, on the public transparency page and on paper should share the app's type, rules, colour meaning and glyphs. Only the frame differs.

When the batch is done, `scripts/page-template-baseline.json` is empty. Each page carries `// page-template:exempt — <frame> frame (page-anatomy spec §10)`, as the help center did in batch 10.

## Anti-goals

- **No change to behaviour on these pages.** This covers:
  - auth and redirects, including `returnTo`;
  - tenant branding (`resolveAuthPageBranding`: cssVars, logo, community name);
  - Stripe flows (embedded checkout mounting, provisioning polling and auto-login, demo upgrade and converted);
  - the signing page's legal semantics (consent text and `ESIGN_CONSENT_VERSION`, Finish and Decline, the code gate, the paper alternative);
  - public access to the transparency page, including host routing and the indexing flag;
  - the audit print page's cross-site guard and the audit entry it writes.
- **No broken assertion strings.** Do not break the strings and ids that tests and the production smoke depend on:
  - **activation-smoke:** the `/login` → `/auth/login?returnTo=` redirect, and the "restart checkout" heading with the "back to sign up" link on `/signup/checkout` and `/signup/checkout/return`.
  - **pdfjs-runtime:** `/auth/login` loads.
  - **marketing-smoke:** reserved paths fall to a 404.
  - **e2e ids:** `finish-signing`, `consent-checkbox`, the heading focus on the signing page, and the invite form's ids.
- **No colour without meaning.**
  - Coral is for the primary action and links only.
  - No card inside a card.
  - Status is shown as a glyph with its word.
  - The display face appears only on titles and headline figures.

## 1. Auth frame (PR 1, PR 2, PR 3)

**The shared `AuthFrame`** (new, in `components/auth/`) is one narrow centred column (`max-w-sm`) on the page background. In order:
1. The wordmark, which is the community's logo and name when tenant branding is present.
2. A display-face `<h1>`.
3. One sentence.
4. The page's content.
5. A legal line: "Terms · Privacy", as text links.

The column has one full-width primary button. Errors show an icon, the word "Error" (or the specific failure word) and the server's wording, through `failureMessage` where a request failed.

From `lg` there is a text margin beside the column (decision 12). It holds one short paragraph on what PropertyPro is for this community, from today's panel copy, as plain text, with no photo, no gradient and no bullets in boxes. The margin is used on the login page only (my call). The other auth pages stay one column.

**PR 1: simple auth pages.** These move onto `AuthFrame`:
- `auth/forgot-password`
- `auth/reset-password`, with every form state (expired, error and done) using icon + word.
- `auth/verify-email`: no card. "Refresh this page" becomes a "Check again" button that re-runs the check (my call: the same reload behaviour, but now as a button).
- `auth/accept-invite`: gets a `<main>`. The invalid-link branch gets a real `<h1>` and an outcome glyph.
- `(public)/signup/checkout` and `/return`'s `CheckoutMissingSession`. It keeps the heading text, which must still match /restart checkout/i, and the link "Back to sign up".

**PR 2: login.** `auth/login` moves onto `AuthFrame`, with the margin from `lg`. Removed:
- the photo panel;
- the "Welcome back" eyebrow;
- the wordmark that hid at 900px.

The form, its error box (icon + word + server wording) and the reset-success notice keep their behaviour and ids.

**PR 3: checkout return.** `ProvisioningProgress` moves into `AuthFrame`'s column, with a step list of glyph + word for each provisioning stage. It replaces the tinted boxes and the rounded badge. Buttons drop `shadow-e1` and use the shared `Button`. Polling, auto-login and redirects are unchanged.

## 2. Signup (PR 4, owner decision)

`(auth)/signup` uses `AuthFrame`'s column with the shared `StepStrip` (`packages/ui/src/components/shared/step-strip.tsx`: done, current and upcoming, numbered) in place of the custom bars. Back and Next sit in the footer.

**Removed:**
- the community-card aside;
- the coral avatar and chip;
- the tinted notice boxes inside the card;
- the `fp-enter` motion. `prefers-reduced-motion` no longer matters because nothing moves.

**Kept:** the steps, the drafts (`draft-storage`), validation, the Stripe embedded step and every field id. Signup's notices become `AlertBanner`s (danger, warning or info) with icon + word, outside any card.

## 3. Signing page (PR 5 then PR 6)

**PR 5 is an extraction with no change in behaviour.** It splits the 1072-line `sign/[submissionExternalId]/[slug]/page.tsx` into components (header, document, footer, consent, notices and state), so that PR 6 is a layout change. Every test must stay green without edits beyond imports.

**PR 6 is the document and its margin (§10).**
- **From `lg`:** the document is a white page with its fields marked, beside a margin. The margin holds, in order:
  1. who asked (sender name and community, and the request message);
  2. progress ("N of M required fields done");
  3. the field list, one row per field, with a `StatusGlyph` (`not-started` or `done`) and its word plus the field's label. Selecting a row moves to that field.
  4. the consent text in full, with its checkbox;
  5. Finish (the primary) and Decline (outline, destructive in its confirm dialog).
- **Below `lg`:** one column. The margin's sections stack above the document, apart from Finish and Decline, which keep today's sticky footer, including its `short:` behaviour.
- **Cards:** the PDF loses its card (a hairline frame only). The consent and disclosure blocks are sections with rules, not cards, and the card-in-card message block goes.
- **Kept:** every id, string and focus target that tests and e2e assert on.

## 4. Website editor (PR 7)

`EditorTopBar` already has back, Simple/Advanced, Preview and Publish.

- **Title:** the site, meaning the community name, becomes the display-face title. "Edit website" becomes the small line above it (my call: the spec names the site).
- **Saved stamp:** "Draft saved · <time>" moves into the top bar beside Preview. Saving and error states keep their words and roles.
- **Selection colours:** selection states in inspector forms (LookChooser, preset cards, PhotoPicker, StockPhotoPicker) use the ink selected look (`bg-surface-muted` plus a `border-content` ring) instead of coral.
- The page carries the exempt marker.

## 5. Bare frame (PR 8)

**The shared `BareFrame`** (new) is a brand bar with the community's name (display face) and logo when branding exists, then ordinary sections in a centred column.

- **`public-transparency`:**
  - The brand bar replaces the eyebrow, which used link colour on a non-link.
  - The sections become `Section`s with rules, not `Card`s.
  - The print-only card-in-card goes.
  - Status cells show a glyph + word where they show state.
  - "Community not found." gets the frame.
  - Public access and the indexing flag are unchanged.
- **`demo/[slug]`, `/upgrade` and `/converted`:** the bar shows the demo community's name (my call: the demo is a preview of that community). The rounded cards become sections.
  - On the upgrade form, plan tiles are a choice row with the ink selected look (not coral); its card-in-card goes, and errors use icon + word.
  - On the converted page, the steps show a glyph + word, and `text-white` becomes `text-content-inverse`.
  - Hard-coded radii become tokens. Legacy `var(--…)` names are checked to resolve and replaced by semantic classes.
- **Not-found pages:**
  - Root `app/not-found.tsx` and `(public)/[subdomain]/not-found.tsx` get `BareFrame` with the PropertyPro name. The eyebrow in link colour goes. They keep the 404 status and the `<main>`.
  - `public-site/not-found.tsx` is already branded, so only its title typography is checked.

## 6. Print (PR 9)

**A global `@media print` stylesheet** in `apps/web/src/app/globals.css`:
- It hides the sidebar, the top bar, the drawer, the panel, toasts and the help button. Mark the shell's chrome with a data attribute or class and hide it by that.
- It removes the page gutter's max-width.
- Status chips and glyphs print as their words.
- Links print in ink.
- Every table gets an ink rule under its header (`thead { display: table-header-group }` so headers repeat).
- A running head prints the page title, the community and the printed-at stamp over an ink rule, on every page (a print-only element rendered by the shell).

**`(print)/audit-trail/print`:**
- The rule under the table header becomes an ink rule.
- Its head repeats on each printed page.
- Its stamp follows the same style.
- The cross-site guard and the audit entry are unchanged.

**Proof:** Playwright `page.pdf()` or `emulateMedia({ media: 'print' })` screenshots of the audit print page and one shell page, in the PR.

## Delivery

| PR | Branch | Scope |
|---|---|---|
| 1 | `page-kit/b11-1-auth-frame` | `AuthFrame`; forgot, reset, verify-email, accept-invite and checkout-missing pages |
| 2 | `page-kit/b11-2-login` | Login on the frame, with the text margin |
| 3 | `page-kit/b11-3-checkout-return` | ProvisioningProgress |
| 4 | `page-kit/b11-4-signup` | Signup on the step strip |
| 5 | `page-kit/b11-5-sign-extract` | Signing page split, no behaviour change |
| 6 | `page-kit/b11-6-sign-margin` | Signing page document and margin |
| 7 | `page-kit/b11-7-editor` | Editor top bar |
| 8 | `page-kit/b11-8-bare` | `BareFrame`: transparency, demo ×3, not-found |
| 9 | `page-kit/b11-9-print` | Print stylesheet and audit print |

- **Baseline:** each PR drops its pages' baseline lines and adds their exempt markers together. A marked page still in the baseline is stale and fails the guard.
- **Order:** the PRs touch mostly disjoint files, so they are stacked or merged in order to keep the baseline lines clean.
- **Screenshots:** every PR is photographed at 1440, 1280, 768 and 375 on the local sandbox. Print is photographed in print emulation.
- **Production smoke:** a PR that touches a page in the production smoke runs `pnpm --filter @propertypro/web test:e2e:prod` locally against a production build before it is shown.

## Left to the builder

- File names.
- Exact margin copy for login, taken from today's panel text.
- The decomposition of the signing page in PR 5.
- How the shell marks its chrome for print.
