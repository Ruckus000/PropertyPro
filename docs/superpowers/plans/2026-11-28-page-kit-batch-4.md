# Page kit batch 4: Documents and E-Sign (build plan)

Written 2026-11-28. Order and batches: `docs/superpowers/plans/2026-11-24-page-kit-rollout-order.md`.
Spec: `docs/superpowers/specs/2026-11-21-page-anatomy-design.md` (§5 page anatomy, §5.5 records, §5.6 templates, §5.7 states, §5.8 residents).

Eleven pages under `apps/web/src/app/(authenticated)/`, all listed in `scripts/page-template-baseline.json`.

## Rules for every page (carried from batches 1–3; the owner decided these)

- `page.tsx` keeps auth, permission, plan and feature gates exactly as today (including `FeatureGate`), then renders ONE component that owns `<PageLayout>`. First line: `// page-template: delegated to <path>`. Keep any existing `// breadcrumbs:exempt — …` marker in the same leading comment. Remove the page's line from `scripts/page-template-baseline.json`.
- Every early-return state a `page.tsx` renders today (e.g. "Invalid community ID", "Add a valid communityId query parameter…") must also sit inside a `PageLayout` (same `PageHeader` in the header slot, the message in a `Section`), or the guard still fails the page.
- Header: `PageHeader` in the `header` slot with `title`, `icon` (a ready lucide element), `description` (one sentence; the owner approves wording from screenshots), `actions`. **At most one filled primary**; every other action is `outline`/`ghost`. A form's header has **Cancel only**; submit sits in the footer.
- View switchers (List/Board/Timeline; Requests/Waiting on/Templates) move into `PageLayout`'s `tabs` slot as underline tabs, styled like the Community Board tabs from batch 3 (`apps/web/src/components/board/board-chrome.tsx`, `BoardTabs`). Keep their roles and accessible names (`role="tab"` + `aria-selected` where tests assert it today).
- List rows carry no Edit/Delete; those live on the record's page or panel.
- Every page handles loading (skeletons with the real header, `role="status"` or `aria-busy`), error (`SectionError` with Try again, or the existing `AlertBanner` danger where tests assert its text), empty/first run (`SectionFirstRun` or the existing setup screens), and no results when filtered.
- **No `about` sentence** unless `describeAccess` is exactly true for that page. Batch 3 found it overclaims when the API allows less than the RBAC matrix's write. E-Sign is admin-only on pages 6–8 but member-open on 9–11 (do not "unify" that); Documents writes depend on `documents:write`. When in doubt, pass none and say so.
- Form fields: primitives (`Input`, `Textarea`, `SelectTrigger`) already carry `border-edge-control`. Hand-built `<input>/<select>/<textarea>` on these pages switch to `border-edge-control` now (not checkboxes/radios/hidden file inputs).
- Semantic tokens only. `guard:design-tokens` and `guard:class-resolution` must stay clean. No slash-opacity on semantic tokens. Raw `[var(--…)]` classes in a file you touch: replace with the semantic class where one exists. 44px touch targets below `md` (`min-h-11 md:min-h-0` on raw buttons/links).
- Dates through `@/lib/utils/format-date` (`formatShortDate`, `formatInCommunityTimezone`), never `toLocaleString` with seconds. Row titles are `text-content` (not coral link colour) with `hover:underline`.
- **No behaviour change.** Every action stays, with the same gates. Moving a dialog to its own route is NOT part of this batch.
- Keep every user-visible string, accessible name, placeholder and role that unit tests AND e2e specs assert on (`apps/web/e2e/esign-and-documents-flow.spec.ts`, `demo-flows.spec.ts`, `responsive-overflow.spec.ts`). Headings `^Documents$` and `^E-Sign$` must still be findable as headings in `#main-content`.
- Keep `next/dynamic` where it is today and do not add static imports of heavy modules (pdfjs `PdfViewer`, TipTap `Editor`). Conditional heavy UI loads with `next/dynamic`.
- `document-library.tsx` and `esign-page-shell.tsx` are listed in `scripts/verify-page-header-usage.ts` `PAGE_SHELL_COMPONENTS`: rewrite them **in place**, never rename or move them (the guard exits 2 on a missing file).
- Do NOT edit `PageHeader`, `FeatureGate`, anything in `packages/ui`, hooks under `apps/web/src/hooks/`, API routes, `lib/esign/*`, or `scripts/verify-*.ts`. If you think one needs to change, stop and report.

Reference pages: `apps/web/src/components/contracts/contracts-list-page.tsx`, `contract-form-page.tsx`, `contract-detail-page.tsx`; `components/packages/packages-staff-page.tsx`; `components/emergency/emergency-{list,detail,new}-page.tsx`; batch 3's `components/board/board-chrome.tsx` (tabs slot) and `components/violations/ArcNewRequestPage.tsx` (form). Imports page with `StepStrip`: see where `StepStrip` (`packages/ui/src/components/shared/step-strip.tsx`) is used in `apps/web/src`.

`PageLayout` templates: `focus` is a `max-w-2xl` centred column; `list`/`detail`/`form`/`settings`/`canvas` are full width with an optional side panel.

## Group A — Documents library (branch `page-kit/b4-documents`)

Pages: `documents/page.tsx`, `documents/[id]/page.tsx`, `communities/[id]/documents/page.tsx`.
Files: those three, everything in `apps/web/src/components/documents/` EXCEPT `author/`, plus `redaction-attestation-field.tsx` (A owns it; B only uses it). Tests: `apps/web/__tests__/documents/*` except `author-editor-publish.test.tsx` and `drafts-*.test.ts`; ONLY the `DocumentsTable` entry of `apps/web/__tests__/shared/data-table-consumers.test.tsx`.

1. `documents/page.tsx` redirects; its no-community hint goes into a `PageLayout` (focus) with the same header and text. `documents/[id]/page.tsx` only redirects via `redirectIntoCommunity` (not a literal `redirect(`), so the guard does not see it as redirect-only: give it `// page-template:exempt — redirect-only via redirectIntoCommunity` (check the guard's exempt syntax in `scripts/verify-page-template.ts`) unless it can be made to pass honestly.
2. `/communities/[id]/documents`: `template="list" records="table"`. Header: title "Documents", the single filled primary is the upload toggle ("Upload Document"; keep its `aria-label` "Open upload panel"/close variant exactly); Author Document, E-Sign, Setup guide and the search toggle become outline/ghost. View tabs List / Board / Timeline go to the `tabs` slot. The statutory facts line, the record filter (All records / Unlinked / Drafts), category filter and search go into a `Section` with a `SectionToolbar` above the table. The inline inspector (split pane at xl, "Back to list" below) stays as it is: it is a master-detail, not the side panel. Keep the `?doc=` deep-link effect, `viewerRef`, the always-mounted inspector, `PublishDocumentDialog` and `DocumentViewerModal`, and the conditional upload queue. Setup guide, `ContinueSetupBar`, `ResidentDocumentsWaiting` keep their headings and copy.
3. Redaction text in `lib/documents/redaction-attestation-text.ts` and the headings "Confirm redaction before uploading"/"…publishing" stay byte-identical, with the checkbox gating.

## Group B — Authoring editor (branch `page-kit/b4-author`)

Pages: `communities/[id]/documents/author/new/page.tsx`, `communities/[id]/documents/author/[draftId]/page.tsx`.
Files: those two, `apps/web/src/components/documents/author/*`, `apps/web/__tests__/documents/author-editor-publish.test.tsx`. Read-only: `redaction-attestation-field.tsx`.

1. `author/new`: `template="focus"`, header "Author document", body = today's "Creating a new draft…" / error alert. The single mount-time POST with the `startedRef` guard must stay exactly once: do not introduce anything that remounts `CreateAndRedirect` or adds a second effect.
2. `author/[draftId]`: `template="canvas"`. Header title = draft title ("Untitled"), the autosave status beside it, actions Discard (outline, keeps `window.confirm`) and Publish (the one primary; keeps `disabled` until redaction attested and "Generating PDF…" while pending; Publish still flushes autosave first). Body: lock warning, `RedactionAttestationField`, the PDF notice, title field, "Document options", the editor. Loading/error states on the kit with the real header. Title input and link-picker search switch to `border-edge-control`.

## Group C1 — E-Sign home and request page (branch `page-kit/b4-esign-requests`)

Pages: `esign/page.tsx`, `esign/submissions/[id]/page.tsx`.
Files: those two; `components/esign/esign-page-shell.tsx`, `requests-view.tsx`, `request-row.tsx`, `signer-row.tsx`, `awaiting-you-panel.tsx`, `urgent-request-strip.tsx`, `waiting-view.tsx`, `templates-view.tsx`, `submission-detail.tsx` (and any other component only these use; check with grep before touching). Tests: `__tests__/esign/esign-page-shell.test.tsx`, `esign-request-row.test.tsx`, plus any new test.

1. `/esign`: `template="list" records="table"`. Header title "E-Sign", the primary follows the view as today ("Send Document" / "New Template", `Button asChild` links). Requests / Waiting on (owed count + sr-only " outstanding") / Templates to the `tabs` slot. Requests view: `AwaitingYouPanel` and `UrgentRequestStrip` keep their region names; the status pills and the search input go into a `SectionToolbar` on the table's `Section`; the requests table (4 columns) and templates table (5) stay tables inside a `Section`, keeping the `role="region"` names "Signature requests" / "E-sign templates" and the signer disclosures. Search input to `border-edge-control`.
2. `/esign/submissions/[id]`: `template="detail"`. Header title = subject or "Submission #id", the status word beside it, actions: Download Signed Document and Cancel Request (outline/destructive-outline, at most one primary). Body keeps the PDF left / status, signers and timeline right at `xl` (keep the documented xl breakpoint). Keep `findBlockingPriorSigner` wiring, the `AlertDialog` copy, copy link / open / remind buttons. **`PdfViewer` is imported statically here today: switch it to `next/dynamic` with `ssr:false` and a skeleton** (it is the only pdfjs import in the batch on an initial bundle); keep "PDF preview unavailable" as the no-PDF state.

## Group C2 — E-Sign builder and templates (branch `page-kit/b4-esign-builder`)

Pages: `esign/submissions/new/page.tsx`, `esign/templates/[id]/page.tsx`, `esign/templates/[id]/edit/page.tsx`, `esign/templates/new/page.tsx`.
Files: those four; `components/esign/builder/*` (esign-builder, builder-stepper, step-document, step-recipients, step-review, template-field-editor, field-palette, field-overlay), `app/(authenticated)/esign/templates/[id]/template-detail-client.tsx`. Tests: `__tests__/esign/esign-builder.test.tsx`, `template-detail-client.test.tsx`.

1. Builder (send / new template / edit template): `template="canvas"` (step 3 needs the width). Header title as today ("Send for signature" / "New template" / "Edit template"), actions Cancel only (back to `/esign?communityId=…`, or the template page when editing). The stepper stays (keep the step buttons' accessible names 'Document', 'Recipients', 'Place fields', 'Review'; use `StepStrip` only if it keeps them as buttons with those exact names, otherwise keep `BuilderStepper`). Back / Next / the commit button ("Send for signing" / "Save template" / "Save changes" / "Working…") sit in a footer bar under the step body. "Send for signing" stays behind the Review step. Steps 1, 2 and 4 keep a readable form width inside the canvas (e.g. `max-w-2xl`). `step-recipients.tsx`'s `inputClass` → `border-edge-control` (ten controls). Keep placeholders 'Alice Alvarez' / 'alice@example.com' and the `/^Role/` label.
2. Template detail: `template="detail"`. Header title = template name, status word beside it, actions: "Send for Signing" (primary, gated by `canSend`), "Edit Fields" (outline, gated), Clone and Archive (outline; Archive keeps `window.confirm`). Metadata as a `dl` section, then the PDF preview with the field overlay. The hand-built Clone overlay may stay (focus/Escape behaviour unchanged) but its input → `border-edge-control` and its `[var(--…)]` classes → semantic classes. Keep 'Loading PDF preview' status, Retry, and the no-PDF text.
3. `templates/new` no-community hint and `templates/[id]` invalid-id state on the kit.

## What to verify before handing back (each builder)

- First: `git fetch origin && git checkout -b <your branch> origin/main`. Then `git branch --show-current` before every commit.
- `pnpm install --frozen-lockfile` once, then build the packages the app imports (`pnpm build --filter=@propertypro/web^...`).
- `pnpm typecheck`, full `pnpm lint` (all guards, incl. `guard:page-template`, `guard:page-header`, `guard:breadcrumbs`, `guard:design-tokens`, `guard:class-resolution`, `guard:responsive-geometry`), and `pnpm test <each touched or listed test path>` (no `--`). Report the exact commands and pass/fail counts.
- Revert-check any new test (delete the one production line, see it go red for the claimed reason, restore).
- No new test files that write inside the repo tree at runtime.

## After the builders (parent session)

1. Independent review of each diff (diff saved to a file).
2. Screenshots with real rows: sandbox + `pnpm seed:demo` (documents and categories on all three communities; e-sign: 2 templates each, 1 pending submission on Sunset Condos). Add more submission states (signed, cancelled, expired) and an authored draft in the sandbox before shooting. Manager (`root_sunset`), owner, tenant; apartment (`root_sunsetridge`); Palm Shores' e-sign plan gate; 1440 / 1280 / 768 / 375.
3. Full `pnpm test` on each branch, then PRs one at a time, merging `origin/main` in between for the baseline file.

## Open questions for the owner (shown with the screenshots)

- Documents header has five actions today; this batch keeps all five with one primary. Whether Author Document and E-Sign stay in the header is the owner's call.
- The inline inspector vs a page per document (as Contracts got) would be a separate request.
