# Page kit batch 9 (focus pages) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put the community picker, Join a community, Welcome and Claim root manager onto `PageLayout template="focus"`.

**Architecture:** Each route's `page.tsx` keeps its gates and reads. It renders one component that owns the `PageLayout`, with `PageHeader` in the header slot and kit `Section` parts in the centred column. There are two PRs: PR 1 is Tasks 1–2 and PR 2 is Tasks 3–5.

**Tech Stack:** Next.js 15 App Router, React 19, TanStack Query, Tailwind, vitest + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-10-page-kit-batch-9-focus-design.md` (read the section for your page; its words are the copy to use).

## Global Constraints

- Kit imports go by file path:
  - `@propertypro/ui/components/shared/page-layout`
  - `.../section`
  - `.../status-glyph`
  - `.../record-row`
- `PageHeader` comes from `@/components/shared/page-header`, and `AlertBanner` from `@/components/shared/alert-banner`.
- Coral is only for the one filled primary in a region, and for links. Every other button is `outline`, apart from the destructive dispute button.
- Status is shown as a `StatusGlyph` with its word. No colour-only chips. No raw palette classes and no new `dark:` classes.
- Never draw a failed read as empty or as good news. Check `isError` before drawing an empty state.
- A failed mutation shows an `AlertBanner` danger whose words come from `failureMessage(error, fallback)` (`@/lib/api/failure-message`). Hooks throw `ApiRequestError` for this.
- Sentence case for every title, label and button.
- Form fields use the `Input` / `Select` primitives, or `border-edge-control`.
- Touch targets: a raw `<button>` or link carries `min-h-11 md:min-h-0`.
- Behaviour that must not change:
  - redirects and `returnTo`
  - tenant-host absolute hrefs
  - support scope
  - who can open each page
  - Welcome's bootstrap-then-navigate
  - the exact label "Go to your dashboard"
- Each task drops its page's line from `scripts/page-template-baseline.json`. A `scripts/design-token-baseline.json` entry may only shrink (`pnpm exec tsx scripts/verify-design-tokens.ts --write-baseline` once violations go).
- Run one test file with `pnpm test <path>`, never with `--`. Never stage anything under `docs/superpowers/` or `.superpowers/`. Never use a bare `git stash`. Check `git branch --show-current` before committing. No attribution lines in commits.

## Review Focus

1. **Picker on a community subdomain.** The row href must still be the picked community's absolute subdomain URL, and `returnTo` must still be forwarded. Test both through the new rows.
2. **Welcome for a member who cannot read compliance** (a tenant, or any apartment member). No compliance row at all, not "Not set up yet".
3. **Join: a failed send keeps what was typed and shows the server's friendly words.** For example, the conflict "You already have a pending request" must not become the generic fallback.
4. **Claim root: a failed claim.** Today it is an unhandled rejection with no message. It must show a danger banner and leave the row's Claim button usable.
5. **Picker with no communities.** It must render the first-run section with "Join a community", and its href must stay `/account/join-community`.

---

### Task 1: Community picker on the focus template

**Files:**
- Modify: `apps/web/src/app/(authenticated)/select-community/page.tsx`
- Modify (or replace with a rows component): `apps/web/src/components/community-picker/community-picker-grid.tsx`
- Modify: `apps/web/__tests__/app/select-community/page.test.tsx`
- Modify: `scripts/page-template-baseline.json`, `scripts/design-token-baseline.json` (shrink only)
- Modify: `apps/web/e2e/responsive-overflow.spec.ts`, `apps/web/e2e/ci-safe-specs.json`

**Interfaces:**
- Produces: a list component taking the same props as `CommunityPickerGrid` (`communities`, `returnTo`, `onTenantHost`), with an unchanged `buildHref`.

- [ ] **Step 1: Write the failing tests**
  - The heading "Choose a community" is in the page.
  - The unknown-subdomain banner sits above the header.
  - Each community is a link whose accessible name includes its name.
  - Each row's description contains the type word, the city and the role. For example: "Condo Association · Miami, FL · Board President".
  - With `onTenantHost`, the href is `buildCommunityUrl(slug, path)`.
  - With `returnTo`, the `communityId` is injected.
  - With zero communities, "Let's get you connected" shows, and the "Join a community" link points to `/account/join-community`.
- [ ] **Step 2:** Run `pnpm test apps/web/__tests__/app/select-community/page.test.tsx`. It should FAIL on the heading.
- [ ] **Step 3: Implement**
  - `PageLayout template="focus"`.
  - `header={<PageHeader title="Choose a community" description="Pick the community you want to open." />}`.
  - The banner goes in the `banner` slot.
  - The list is a `Section` of `SectionLinkRow`s. The description is built from `COMMUNITY_TYPE_DISPLAY_NAMES`, the location and the existing `getRoleLabel`.
  - The empty state is a `Section` with `SectionFirstRun` (`headingLevel={2}`) and `<Button asChild><Link href="/account/join-community">Join a community</Link></Button>`.
  - Delete the `page-header:exempt` line, the literal `<h1>`, the dashed box and its `dark:` classes, and `COMMUNITY_TYPE_COLORS`.
  - Delete the `ROLE_LABELS` legacy keys only if `guard:legacy-roles` stays at or below its ceiling; otherwise leave them.
- [ ] **Step 4:** Run the test file again. It should PASS. Then run:
  - `pnpm guard:page-header`
  - `pnpm guard:page-template`
  - `pnpm guard:design-tokens`
  - `pnpm guard:legacy-roles`
- [ ] **Step 5: e2e.**
  - Add a `responsive-overflow` block for `/select-community` signed in `as=owner`. That persona has 2 communities, so the picker renders. Assert the heading and that there is no horizontal overflow, the same way the Settings blocks do.
  - Bump `expectedTestCount` by the number of new tests that `--list` shows.
- [ ] **Step 6:** Commit: "Community picker: one row per community on the focus template".

### Task 2: Join a community on the focus template

**Files:**
- Modify: `apps/web/src/app/(authenticated)/account/join-community/page.tsx`. It becomes a server page with the comment `// page-template: delegated to apps/web/src/components/join-requests/join-community-page.tsx`.
- Create: `apps/web/src/components/join-requests/join-community-page.tsx`
- Modify:
  - `community-search.tsx`
  - `join-request-form.tsx`
  - `my-join-requests.tsx`
  - `apps/web/src/hooks/use-join-requests.ts`
- Modify tests:
  - `apps/web/__tests__/join-requests/join-request-form.test.tsx`
  - `my-join-requests.test.tsx`
  - Add `join-community-page.test.tsx`
- Modify: `scripts/help-capture/manifests/resident/getting-started/join-community.json`, `apps/web/src/content/help/resident/getting-started/join-community.mdx`
- Modify: `scripts/page-template-baseline.json`, `apps/web/e2e/responsive-overflow.spec.ts`, `ci-safe-specs.json`

**Interfaces:**
- Consumes: `failureMessage`, and `ApiRequestError` from `@/lib/api/request-json`. Its constructor signature is in that file; read it.

- [ ] **Step 1: Write the failing tests**
  - Heading "Join a community".
  - Section "Find your community" with a textbox named "Search for your community".
  - A result row shows "Condo Association", never `condo_718`, and has an outline button "Request to join".
  - Choosing a result shows "Your details for <name>" with a "Send request" button and a "Back" button.
  - A rejected send shows the hook's friendly words. When the mutation rejects with an `ApiRequestError("You already have a pending request for this community", …)`, the banner shows that text, and the unit field keeps its value.
  - Success shows "Request submitted" with `role="status"`.
  - "Your requests" rows show the `StatusGlyph` words "Waiting for review", "Approved" and "Not approved".
  - A failed load shows `SectionError` and a retry button. No requests means no section.
- [ ] **Step 2:** Run the three test files. They should FAIL.
- [ ] **Step 3: Implement** per spec §2.
  - In `useCreateJoinRequest`, replace `throw new Error(message)` with an `ApiRequestError` that carries the same message and the response status.
  - Update the manifest's selectors and the `.mdx` step titles to "Request to join" and "Send request". The mdx line "Select Submit Request" becomes "Select Send request".
- [ ] **Step 4:** Tests PASS. Then run `pnpm guard:page-template`, `pnpm guard:design-tokens` and `pnpm guard:class-resolution`, plus the help guard that checks manifests (`pnpm help:verify` if it exists; grep `package.json` for `help:`).
- [ ] **Step 5: e2e.** Add a `responsive-overflow` block for `/account/join-community` signed in `as=owner`. Bump the count.
- [ ] **Step 6:** Commit: "Join a community: on the focus template".

### Task 3: Welcome on the focus template

**Files:**
- Modify: `apps/web/src/app/(authenticated)/welcome/page.tsx`. Add the comment `// page-template: delegated to apps/web/src/components/onboarding/welcome-screen.tsx`, and pass `canReadCompliance`.
- Modify: `apps/web/src/components/onboarding/welcome-screen.tsx` and `welcome-snapshot-cards.tsx` (rewrite or replace).
- Modify tests:
  - `apps/web/__tests__/components/onboarding/welcome-screen.test.tsx`
  - `welcome-snapshot-cards.test.tsx`
  - `apps/web/__tests__/app/welcome/page.test.ts`
- Modify: `scripts/page-template-baseline.json`

**Interfaces:**
- Produces: `WelcomeScreenProps` gains `canReadCompliance: boolean`. Unused props may be removed: `primaryColor`, `recentActivity` and `community.slug`. If any is removed, `page.tsx` stops computing it.

- [ ] **Step 1: Write the failing tests**
  - Heading "Welcome, Maria".
  - The header text contains "Board President at Sunset Condos".
  - For each of owner, board, manager and tenant, assert the facts listed in spec §3.
  - Compliance row:
    - With `canReadCompliance: false`, no text matches /compliance/i.
    - With `true` and `totalItems: 0`, it reads "Not set up yet".
    - With `true` and 25/18, it reads "72% · 18 of 25 items satisfied" and links to `/communities/<id>/compliance`.
  - There is no "Excellent" / "Good" / "Critical" text.
  - Exactly one `button` named "Go to your dashboard". It calls the bootstrap mutation and then `router.push('/dashboard?communityId=<id>')`.
  - The checklist section is absent when there are no items.
- [ ] **Step 2:** Run the test files. They should FAIL.
- [ ] **Step 3: Implement** per spec §3.
- [ ] **Step 4:** Tests PASS. Then run `pnpm guard:page-template`, `pnpm guard:design-tokens` and `pnpm guard:class-resolution`.
- [ ] **Step 5:** Commit: "Welcome: sections on the focus template".

### Task 4: Claim root manager on the focus template

**Files:**
- Modify: `apps/web/src/app/(authenticated)/dashboard/claim-root/page.tsx`. Add the comment `// page-template: delegated to apps/web/src/components/dashboard/ClaimRootClient.tsx`.
- Modify: `apps/web/src/components/dashboard/ClaimRootClient.tsx`
- Modify: `apps/web/__tests__/components/dashboard/claim-root-ui.test.tsx`
- Modify: `scripts/page-template-baseline.json`, `apps/web/e2e/responsive-overflow.spec.ts`, `ci-safe-specs.json`

**Interfaces:**
- Consumes: `useMyRootless`, `useClaimRoot` and `useDisputeRootClaim` from `@/hooks/use-claim-root`, unchanged. Check that they reject with `ApiRequestError` (they use `requestJson`).

- [ ] **Step 1: Write the failing tests**
  - Heading "Claim root manager".
  - Section "Communities without a root manager" with one row per community and an outline "Claim" button.
  - The footer has "Claim all" and the note.
  - Claim results:
    - claimed → the word "Claimed", and the button is gone
    - `already_claimed` → "Already claimed"
    - error → "Couldn't claim"
  - A REJECTED claim shows a danger banner with the server's words, and the Claim buttons stay enabled.
  - A failed load shows `SectionError` and Retry calls `refetch`.
  - Empty shows "None of your communities is missing a root manager." and no "Claim all".
  - With `?dispute=5`, the section "Dispute this claim" comes first. Confirming shows the outcome word in a `role="status"` region. A rejected dispute shows the `failureMessage` words.
- [ ] **Step 2:** Run the test file. It should FAIL.
- [ ] **Step 3: Implement** per spec §4.
  - Wrap `mutateAsync` in try/catch, or use `mutate` with `onError`, and keep the error in state for the banner.
- [ ] **Step 4:** Tests PASS. Then run `pnpm test apps/web/__tests__/hooks/use-claim-root.test.tsx`, `pnpm guard:page-template` and `pnpm guard:design-tokens`.
- [ ] **Step 5: e2e.** Add a `responsive-overflow` block for `/dashboard/claim-root` signed in `as=cam` with `communitySlug: 'sunset-condos'`. It has nothing to claim, which is fine: it checks the frame. Bump the count.
- [ ] **Step 6:** Commit: "Claim root manager: on the focus template".

### Task 5: Docs

**Files:**
- Modify: `DESIGN.md`, `.claude/rules/design.md`

- [ ] **Step 1: Update both files.** Say that the focus pages have moved (picker, Welcome, Claim root, Join a community, the Stripe return page). Remove the sentence that reserves `page-header:exempt` for `select-community`; the hatch stays, with no user. Keep the two files agreeing.
- [ ] **Step 2:** Run `grep -n "select-community" DESIGN.md .claude/rules/design.md`. It should show no stale exemption claim.
- [ ] **Step 3:** Commit: "Docs: the focus pages are moved".
