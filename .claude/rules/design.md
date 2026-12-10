<important if="creating components, writing UI code, building pages, styling elements, or modifying frontend">

# Design System Rules

Full reference: `/DESIGN.md`. The two files must agree: a change to one updates the other in the same pull request. Tokens are DEFINED in `packages/tokens` (`src/primitives.ts` / `src/semantic.ts` / `src/static.ts`) and GENERATED into `packages/ui/src/styles/tokens.css` — never hand-edit that file.

## Direction

**A calm record book where time is always visible.** The app is mostly quiet: paper, ink and hairlines. Six rules decide the rest (approved by the owner; full text in `docs/superpowers/specs/2026-11-21-page-anatomy-design.md`). They govern the signed-in app in `apps/web`, not marketing, the public site or `apps/admin`.

1. **Time is the product.** A record with a deadline shows how much time is left, never a bare date.
2. **Quiet until it matters.** Coral means the action to take: the primary button and links (and the focus ring, which shows where you are about to act). Other colour is for status and time only.
3. **One page, one shape.** Every page is a header, a main column and an optional side panel, in one of the six `PageLayout` templates.
4. **Say something true first.** A page opens with a figure or fact that is useful before the first record exists. A failed load is never drawn as a zero, an empty list or "all clear".
5. **Fewer boxes.** Type and rules carry the hierarchy. Never a card inside a card.
6. **Icons name, glyphs tell.** An icon says what kind of thing this is. A `StatusGlyph` says what state it is in.

**Not built yet, so do not import it or describe it as existing:** the statute chip, the icon registry, the other canvas parts (calendar, chart), and coral that ignores a community's brand colour.

**Built in batch 7 (2026-12):** the time-left chip and the key-figure band. A statutory deadline shows `TimeLeft` (`apps/web/src/components/shared/time-left.tsx`): it reads the record's clock (`state`, `deadline`, `postedAt`), never its status, takes its level from `deadlineLevel` (`lib/meetings/meeting-status.ts`) and a required `basis`, and prints the date in the community's time zone (`formatDeadlineStamp`). A record posted late reads "Posted N late" and is recorded, not owed (owner decision 2026-12-08): its status word is "Posted late", in a neutral badge with its own filter, and no count of what needs doing includes it. Count overdue rows with `isOwedOverdue` / `isPostedLateRecord` (`@propertypro/shared`), never `status === 'overdue'` alone. The score still leaves it out of satisfied for the 12 months its status stays `overdue`. Tabs in `PageLayout`'s `tabs` slot take their look from `apps/web/src/components/shared/page-tabs.ts` (`PAGE_TABS_LIST` / `PAGE_TAB`): ink underline, wrapping, never coral. A page that opens with headline figures puts a `KeyFigureBand` (`packages/ui/src/components/shared/key-figure-band.tsx`) first in its body. A figure whose read failed passes `state: 'unavailable'` and says "Couldn't load", never 0; when the read behind the whole page fails, leave the band out and let the page's error say so. Where the spec differs from `DESIGN.md` or `.claude/rules/design.md` on something already built, those two files are right: the owner changed table text size, the selected-filter look and the rollout order after the spec was written.

## Component Tooling

- Use `cn()` from `@/lib/utils` (clsx + tailwind-merge) for all class composition
- shadcn/ui components: canonical layer for standard controls, Tailwind + CVA. Twelve of them (Button, Card, Badge, Skeleton, Input, Textarea, Label, Switch, Dialog, AlertDialog, Sheet, Command) now live in **`packages/ui/src/components/ui/`** so both apps consume one implementation; the matching `apps/web/src/components/ui/` files are one-line re-export shims, so every existing `@/components/ui/...` import still resolves and remains the right thing for web code to write. The rest (Checkbox, Separator, Tooltip, Popover, Tabs, Select, Table, DropdownMenu, Chart, HelpTooltip) are still implemented in `apps/web/src/components/ui/`.
- Design system components: `packages/ui/src/components/` — status Badge family, NavRail (admin only; web has its own sidebar), PhoneFrame, TipTap editor. The old `@deprecated` `packages/ui` `Button`/`Card` are **deleted**; the shadcn Button/Card above are the only ones, and admin uses them too.
- Layout primitives: `packages/ui/src/primitives/` — Stack (HStack/VStack/Center), Text, Box with polymorphic `as` prop
- Domain patterns: five moved to **`packages/ui/src/components/shared/`** (AlertBanner, EmptyState, KpiCard, PageBody, QuickFilterTabs); `apps/web/src/components/shared/` re-exports them, and KpiCard/EmptyState are thin web wrappers that bind `next/link` and resolve the web-only preset keys — packages/ui has no `next` dependency. The page kit (PageLayout, Section, RecordRow, SidePanel, StatusGlyph, StepStrip, KeyFigureBand) is in the same `packages/ui` directory with no web re-export: import each part by file path. The rest (PageHeader, DataTable, StatusBadge, Breadcrumbs, …) are still implemented in `apps/web/src/components/shared/`. Documented (not implemented) at `docs/design-system/README.md`
- Status config: canonical source `packages/ui/src/constants/status.ts`, re-exported via `apps/web/src/lib/constants/status.ts`
- New components: Tailwind classes + CVA variants. Own the source (shadcn model), never install as a dependency.
- **`packages/ui` declares `"sideEffects": ["**/*.css"]` — keep every module in it import-time pure.** Without that field a bundler must assume any module in the package might have import side effects, so it cannot drop unused exports, and tsup emits every component into one shared chunk: importing a single symbol retained all of them. That is what put the web site-editor route 107 KiB over its hard perf budget (771.7 → 664.6 KiB once the field landed). The value is a narrow glob, not `false`, because the package still ships CSS (`./styles.css`) and an untrue `false` would let a bundler silently drop a stylesheet import. Adding an import-time side effect — a bare `import './x'`, a stylesheet import, a global config call, a self-registering map — breaks a promise nothing type-checks: webpack drops it in production builds only, and no test fails. `packages/shared` makes the same promise and `pnpm guard:shared-side-effects` enforces it; that guard accepts `--root`, so `pnpm exec tsx scripts/verify-shared-side-effects.ts --root packages/ui/src` audits this package too. It currently reports 71 findings that are all `"use client"` directive prologues (14) and same-module `X.displayName = …` assignments (57) — both safe, and both idioms the guard has no exemption for because `packages/shared` has neither.

## Spacing

- 4px base grid. ONLY token values: space-1(4px), space-2(8px), space-3(12px), space-4(16px), space-5(20px), space-6(24px), space-8(32px)
- Component internals: `inline`/`stack`/`inset` semantic spacing
- Page layout: `section`/`page` semantic spacing. Inside a `PageLayout` the layout sets the gaps (`gap-5`, `gap-x-6`), so add none between its parts. On dashboards not yet moved: sections `space-y-6`, grids `gap-6 lg:grid-cols-2`
- Macro spacing is constant across viewports. Only micro spacing adapts.
- NEVER use ad-hoc spacing values.
- **Exception: the public association site** (`components/public-site`) is a
  marketing-style page, not app UI. Its page rhythm uses Tailwind's larger
  standard steps, single-sourced in `blocks/SiteSection.tsx` (section padding up
  to `py-24`, column gaps up to `gap-12`) and `blocks/HeroBlock.tsx` (hero padding
  up to `pt-72`). Component internals there still keep to the scale above, and
  arbitrary `p-[13px]`-style values stay banned everywhere.
- **Page gutter is the shell's job, not the page's.** The authenticated page gutter
  (horizontal `px`, vertical `py`, centred max-width) is single-sourced in
  `PageContainer` (`components/layout/page-container.tsx`, rendered by the app shell:
  `px-4 sm:px-6 py-5`, `max-w-[1600px]`, fluid). Build a page with
  `PageLayout` (see Page templates), which owns the spacing between its parts. A page
  not yet moved uses `PageBody` (`components/shared/page-body.tsx`) as its content
  root: it owns vertical rhythm (`space-y-6`) and optional narrower centred columns
  (`width="prose|form|content|reading|narrow"`), and applies NO horizontal padding.
  Never put a `PageBody` inside a `PageLayout`.
  Do NOT add root `px-*`/`py-*` (double-pads the gutter) or a page-level `<main>`
  (the shell owns the only `<main>`). `guard:page-padding` enforces the horizontal half
  only — root `px`/`pl`/`pr`/`p-<n>`, and a nested `<main>` (shrink-only
  `scripts/page-padding-baseline.json`; escape hatch `// page-padding:exempt — …`).
  Retune app-wide padding by editing `PAGE_GUTTER_X`/`py-*` in `PageContainer`.

## Colors & Surfaces

- ALWAYS use semantic CSS variables: `--text-primary`, `--surface-card`, `--border-default`, `--interactive-primary`. Never raw hex.
- Borders first, shadows second. Use `--border-default` before reaching for elevation.
- Elevation: E0 (flat — cards at rest, no shadow) → E1 (sticky bars; card hover only where a call site opts in) → E2 (dropdowns/popovers) → E3 (modals). E2/E3 are ONLY for overlays. Buttons carry no shadow in any variant. Shadows are slate-tinted and single-sourced from `--elevation-*`; Tailwind `shadow-sm`/`shadow`→E1, `shadow-md`→E2, `shadow-lg`/`xl`/`2xl`→E3.
- One filled primary button per view region (card/modal/page header/form footer); everything else `outline`/`ghost`/`link`. It sits in the page header, except on a form page (footer, with Cancel only in the header) and a settings page (section footer).
- Coral is for the primary action, links and focus rings. Selected navigation, tabs, filters and the current step are ink. `QuickFilterTabs` defaults to coral, so pass `tone="ink"`. On a phone it stays on one row and scrolls sideways (`ScrollRow`, `packages/ui/src/components/shared/scroll-row.tsx`; owner decision 2026-11-30); put any other row of choices in `ScrollRow` too, which brings the selected and the keyboard-focused choice into view. `Badge`'s default variant and a switch that is on are coral too, and are not a precedent.
- Radius (Geist scale, adopted 2026-11-03): xs(4px), sm(6px) inputs, md(8px) cards/buttons, lg(12px) modals, full badges/avatars. Tailwind `rounded-*` read `var(--radius-*)`, so a radius edit is a token edit.
- Status: NEVER color alone. Always icon + text + color. Inside a `PageLayout`: `StatusGlyph` with its word. On pages not yet moved: `StatusBadge`, which reads `getStatusConfig()` from `packages/ui/src/constants/status.ts` (re-exported via `apps/web/src/lib/constants/status.ts`). What each glyph means, and the missing shared table, are in DESIGN.md (Status Communication): reuse the feature's existing map, never add a second one.

## Token enforcement

- `pnpm guard:design-tokens` bans raw hex, raw Tailwind palette classes
  (`bg-blue-500`), arbitrary colors (`bg-[#…]`, `shadow-[…rgba(…)]`),
  functional color literals (`rgba(…)`, `hsl(…)`, `oklch(…)`), arbitrary font
  sizes (`text-[13px]`), and arbitrary pixel spacing (`p-[13px]`) in `apps/*/src`.
- It also bans slash-opacity on the app's SEMANTIC tokens
  (`slash-opacity-semantic`: `bg-interactive/10`, `hover:bg-status-danger/90`,
  `focus:ring-interactive/40`, `border-edge/50`, …). Those tokens are declared
  as bare `var(--x)` with no `<alpha-value>` channel, so Tailwind emits ZERO
  CSS for the modifier — the color silently renders as nothing. Fix by reaching
  for a solid token that already encodes the tint (`-subtle` / `-bg` / `-hover` /
  `-border`, e.g. `bg-interactive-subtle`, `bg-status-danger-bg`,
  `hover:bg-interactive-hover`). For a real darken with no darker semantic token,
  use the raw palette var (`hover:bg-[var(--red-900)]`). For GENUINE
  translucency (glass over a photo), use built-in `white`/`black` alpha
  (`bg-white/20`, `bg-black/40`) — Tailwind's built-in palette IS defined with
  rgb channels, so those compile.
- Existing violations are frozen in `scripts/design-token-baseline.json`
  (shrink-only; per-file, per-rule ceilings). New files must be clean; existing
  baselined files cannot exceed their frozen per-rule counts. Caveat: ceilings
  are counts, not pinned lines — a baselined file with slack below its ceiling
  can absorb a new violation undetected, so ratchet ceilings down
  (`--write-baseline` in a reviewed PR) whenever a drain lands.
- Escape hatch: `// design-tokens:exempt — <reason>` on the offending line
  (email-template hex, chart/canvas internals).
- Renamed/moved files must arrive clean or update the baseline in the same PR.
- `pnpm guard:class-resolution` answers the question `guard:design-tokens`
  structurally cannot: does the class you wrote resolve to any CSS at all?
  Tailwind emits nothing for an undefined class rather than erroring, so
  `bg-input`, `text-muted-foreground` and `bg-status-owner` all rendered as no
  style with every check green. It compiles `apps/web/tailwind.config.ts` (no
  build needed) and fails on classes that produce no rule, plus class names
  assembled at runtime, which the scanner can never see. It scans
  `apps/web/src` **and** `packages/ui/src`. **A new semantic class must exist in
  the config's `theme.colors`, not just in `tokens.css`** — that gap is what
  made `text-status-owner` / `text-status-board` invisible in web while
  `apps/admin/tailwind.config.ts` already declared them.
- Intentionally-literal files kept frozen in the baseline (do not drain):
  `apps/web/src/app/(marketing)/marketing-theme.css` (marketing palette),
  `apps/web/src/lib/documents/render-authored-html.ts` (authored-doc export styling),
  `apps/web/src/styles/mobile.css` + `components/mobile/` + `app/mobile/`
  (out of standardization scope until their own migration programs).

  > **`apps/admin` is NO LONGER frozen, and its migration (audit item P3-6) is
  > DONE.** Admin's Tailwind config maps the full semantic families
  > (`content` / `surface` / `edge` / `interactive` /
  > `status` / `nav`) to the token custom properties, so new admin code MUST use
  > semantic classes. Admin **adopts Florida Modern**: surfaces and borders
  > resolve through the warm `sand` ramp (page `#FBF7F1`, cards `#FFFEFC`,
  > borders `#EFE7DC`) and status-info is teal, not blue — so the older note
  > below about "informational blue status badges … intentionally kept blue" is
  > superseded for every migrated file.
  >
  > **Raw-palette drain is COMPLETE — admin went 1,088 → 0.** The last 15 were
  > the dark `Sidebar.tsx` internals, and wave 1 of the console redesign
  > (`348bdb4e`, #1109) **deleted that file** along with `AdminLayout.tsx`; the
  > same commit dropped its baseline entry. What remains frozen for admin is the
  > demo-preview mockups (they render user-supplied branding, so their raw hex,
  > font and colour values are legitimately literal). For current counts read
  > the `apps/admin/` entries in `scripts/design-token-baseline.json` rather than
  > a number here; numbers in this paragraph have gone stale before.
  >
  > **After any batch, and after ANY edit to `apps/admin/tailwind.config.ts`,
  > run `pnpm guard:admin-semantic-css`** (needs a build first). It
  > asserts every semantic class referenced in admin source actually emits CSS —
  > a failure mode `guard:design-tokens` cannot see, because it only checks that
  > raw classes are gone, not that the replacement resolves. An unrecognised
  > class emits no rule and renders as no style, silently. It caught exactly
  > that twice: `bg-status-owner-subtle` (admin's config mirrored web's status
  > family, which omits `owner`/`board`) and `bg-surface-card/30`.
  >
  > **Admin no longer needs a dark-chrome vocabulary, so do not go build one.**
  > The old note here said the dark sidebar was a genuine token-layer gap. The
  > redesign resolved it by removing the dark chrome rather than by extending the
  > tokens: `components/shell/AdminRail.tsx` is light, on the ordinary semantic
  > families — `bg-surface-muted`, `text-content-tertiary`, `hover:text-content`,
  > `border-edge-subtle`, and `bg-interactive` + `text-content-inverse` for the
  > active pip. It uses **no** raw palette classes and, despite the config
  > declaring a `nav-*` family, none of those either. The token layer is still
  > single-theme light with only `surface-inverse{,-subtle}` + `text-inverse` for
  > dark, and that is now a limitation nothing in admin is waiting on.
  >
  > Known limitation, same class: the token layer ships a semantic **status**
  > scale but no **categorical** palette. Community-type chips, plan/block
  > tiers, the featured star and the three-step staleness escalation stay on raw
  > ramps behind `design-tokens:exempt`, because the nearest tokens match by
  > colour and lie about meaning (`status-owner` is violet and means unit
  > ownership). A categorical palette in packages/tokens would close these.
  >
  > `node scripts/admin-token-codemod.mjs [--dry] <path...>` is kept for anything
  > that arrives on raw palette classes later — it encodes the mapping table and
  > reports what it declines to map rather than approximating. There is no
  > remaining backlog for it to run over.

  **Historical note:** admin's *brand* hue was migrated tech-blue →
  "Florida Modern" coral for cross-surface brand consistency (`coral-*` classes,
  which the guard does not count; informational blue status badges — Trial,
  Cancelled, Converted, community-type/plan chips — intentionally kept blue), and
  the admin baseline was ratcheted down to lock in that drain. **Mobile** got the
  same scoped brand exception: its demo-preview mockup brand defaults
  (`app/mobile/page.tsx`) were swapped tech-blue → coral (hex→hex, baseline counts
  unchanged); mobile chrome stays warm-stone neutral (`mobile.css`) with
  status-blue badges kept — no other mobile de-blueing was needed since its
  brand hue already flows through the coral `--interactive-primary`/`--theme-primary`
  tokens. Also frozen:
  `dark:` raw-palette variants layered on semantic base classes
  (app/layout.tsx, CommandItem.tsx —
  `announcement-feed/toolbar.tsx` and `ui/chart.tsx` no longer carry a baseline
  entry and were dropped from this list) — dark mode is explicitly out of
  scope per the spec
  (docs/superpowers/specs/2026-07-13-design-system-standardization-design.md,
  "the token layer must not pretend to theme"); these are the app's only
  dark-mode story and must not be mapped to non-theming tokens or deleted
  without a product decision.

## Component Dimensions

- Geist density, adopted 2026-11-03. **The signed-in app scales with the screen:** `:root:has([data-app-shell])` in `apps/web/src/app/globals.css` sets a fluid root, `clamp(100%, 69.23% + 0.4808vw, 125%)`. That is 16px up to 1024px wide, 18px at 1440 and 20px from 1856. Type and the Tailwind spacing scale (`apps/web/tailwind.config.ts`) are rem, so text, control heights and padding grow together. Every px figure in this section is the size at a 16px root. Write sizes on the rem scale, because arbitrary px values (`text-[13px]`, `size={18}`, `min-h-[500px]`) do not scale. Marketing, the public site and admin keep a fixed root. Large text is on by default, so default-mode interface text (`text-sm`) renders 16px and prose (`text-base`) 18px at a 16px root; standard mode gives 14/16. `apps/admin` is at parity: no root font-size override, Geist + Geist Mono loaded from its own `apps/admin/src/app/fonts/` copies (byte-identical to web's; `apps/admin/__tests__/styles/` pins both), Fraunces kept for `AdminPageHeader`.
- Buttons: every size is 44px below `md` (768px). From `md` up: sm(28px) default(32px) lg(40px) icon(32px). Radius md. No shadow on any variant. Variants: default/secondary/outline/ghost/destructive/link. Canonical: `packages/ui/src/components/ui/button.tsx` (web re-exports it from `apps/web/src/components/ui/button.tsx`).
- Overriding a control's height or width: write the `md:` twin too. tailwind-merge only drops a class in the SAME variant, so `className="h-auto"` on a Button replaces `h-11` but leaves the primitive's `md:h-8` standing, and the button is fixed-height again from 768px up. Use `h-auto md:h-auto` (and `w-auto md:w-auto` on an icon button); pinned in `packages/ui/src/components/ui/__tests__/button.test.tsx`.
- Inputs and Select triggers (`SelectTrigger`, which sits beside Input in every form): 44px below `md`, 32px from `md` up. Radius sm. `border-edge-control`, no shadow, 1px border, 2px on focus. `border-edge-control` (`--border-control`, sand-500) is the one border that meets WCAG 1.4.11's 3:1 on every `surface-*` token and status `-bg` tint (not on the `-subtle` tints: 2.65 to 2.82); use it for the edge of a form field and nothing else (rules, cards and tables stay on `border-edge` / `border-edge-strong`). Hand-built `<input>`/`<select>` fields outside the primitives still carry `border-edge-strong` (about 125 lines, 2026-11-24) and move with their page; `signup/address-autocomplete.tsx` passes `border-edge-strong` to `Input` on purpose, to match the hand-built fields beside it until the signup page moves.
- Textareas: a multi-line field with a 60px minimum height at every width (not a 44/32 control). Radius sm, `border-edge-control`, no shadow.
- Cards: radius md, flat at rest (E0, no shadow). Padding 16 (`CardHeader` `p-4`, `CardContent`/`CardFooter` `p-4 pt-0`). E1 on hover only where a call site opts in.
- Modals: radius lg. E3. Widths: sm(400) md(560) lg(720) xl(960).
- Table rows: `py-2` body cells at `text-base` (one step above interface text, owner decision 2026-11-23: about 43px in large text at a 16px root), 32px header (`h-8`) at `text-sm`, 12px cell padding. Do not set a smaller text size on `<Table>` or its cells: tailwind-merge lets a caller's `text-sm` win. Dimensions live in `apps/web/src/components/ui/table.tsx`.
- Page frame: `PageContainer` gutter `px-4 sm:px-6`, `py-5`, `max-w-[1600px]` (fluid, centred above that). Components that must lay out by the width of their own box (the sidebar changes how much of the viewport a page gets) use the `cq` container-query vocabulary: mark the box `cq`, then `cq-sm`/`cq-md`/`cq-lg:` apply from 480/720/960px of that box (named container `cq`, `apps/web/tailwind.config.ts`). Touch heights (44px vs 32px) stay on the viewport `md:` breakpoint, never on `cq-*`. Something that takes height for granted (a sticky bar, a fixed-height drawing pad) uses `short:`, a window at most 32rem tall (a phone on its side, a page zoomed to 200% or 400%), to give the page back. Tailwind emits `short:` before the width screens, so where both match an `md:` (or `sm:`) class wins: never set one property with both.
- **Navigation (batch 6, 2026-12).** One sidebar component, three forms: the full sidebar (14.25rem) from 1280px by the user's saved choice, the rail (3.5rem) from 768 to 1279px with a menu button in the top bar that opens the drawer, and the drawer (18rem) below 768px. The saved choice and the folded groups live in the `pp_nav` cookie (`{ expanded, closed }`), so the server renders the right form on first paint. The form changes by CSS alone, through the `nav-full:` and `nav-rail:` Tailwind variants (`apps/web/tailwind.config.ts`); never branch on width in script. The selected item carries the ink place mark. The shell owns the sidebar, the top bar and the drawer; pages render none of them. There is no top tab row and no top-bar More menu. Web no longer uses `NavRail`, which stays for admin. The sidebar's width changes the `cq` box a page lays out in, so use `cq-*` rather than viewport breakpoints for layout inside the page. Spec: `docs/superpowers/specs/2026-11-30-shell-design.md`.
- **Page weight: point a `@propertypro/ui` shim at the component's own file.** A web shim that re-exports from the package barrel makes any server component that imports it ship every `'use client'` export in the barrel. The shared Button shim points at `packages/ui/src/components/ui/button` for that reason; do the same for new shims.
- Touch targets: 44px below 768px; on desktop (>=768px) the floor for a control is 32px. Button `sm` (28px) is the single dense exception, still above WCAG 2.5.8's 24px minimum. Dialog/Sheet close buttons are `md:h-9` (36px), which meets the floor. Shared controls that are not Button (QuickFilterTabs, TabsTrigger, the AlertBanner dismiss, sidebar items) carry the same 44px floor; for a raw `<button>` or standalone link write `min-h-11 md:min-h-0`. `ponytail:` raw `<button>`s outside the shared primitives are held only to WCAG 2.5.8's 24px AA floor (probed at 375px by `e2e/responsive-overflow.spec.ts` via `e2e/helpers/target-size.ts`), not 44px; census 2026-11-03: 352 raw buttons in `apps/web/src`, 31 floored. Trigger: the 24px probe fails, or a phone user reports a control they cannot hit.

## State Handling

- Every data-dependent view MUST handle loading (Skeleton), empty, error and success states.
- **A section, list or record failed to load:** `SectionError` with `onRetry` inside a `PageLayout` (header, tabs and panel stay); AlertBanner danger with Retry on pages not yet moved.
- **A save, send or delete failed:** AlertBanner danger in the form or dialog, or a toast when the action has no form. Keep what was typed. There is no global mutation error handler, so an unhandled failure says nothing at all; get the words from `failureMessage` (`apps/web/src/lib/api/failure-message.ts`).
- **Something the whole page must know:** AlertBanner in `PageLayout`'s `banner` slot.
- **Nothing exists yet:** `SectionFirstRun` inside a `PageLayout`; a setup guide or scene where `docs/design-system/patterns/empty-states.md` gives the page one; `EmptyState` on pages not yet moved. Use configs from `apps/web/src/lib/constants/empty-states.ts`, and always include a constructive action when the viewer has one.
- **Filters hide everything:** one line naming the filter and "Clear filters". No illustration.
- Read the query's `isError` before drawing an empty state, a zero or "all clear". `data ?? []` on its own turns a failed load into good news; `apps/web/__tests__/states/` pins the cases that did.
- Confirm with the shared Dialog or AlertDialog, never `window.confirm()`. Existing calls, some on moved pages, are debt and not a precedent.
- Compliance escalation: calm(>30d) / aware(8-30d) / urgent(1-7d) / critical(overdue). See `packages/ui/src/tokens/compliance.ts`.
- Form states: focus (ring), disabled (muted bg + disabled text), error (border-error + danger text), required (asterisk).
- Button states: normal, hover, focused, pressed, disabled, loading.

## Accessibility

- NEVER suppress `:focus-visible`. All interactive elements must show the focus ring.
- All decorative icons: `aria-hidden="true"`. Collapsible sections: `aria-expanded`. Alerts: `role="alert"`.
- Respect `prefers-reduced-motion`. Motion must be functional (feedback/orientation/attention), never decorative.
- Body text minimum: 16px in both text modes, i.e. `sm` and up with large text (the default) and `base` and up in standard mode. Caption (`xs`, 12px standard / 14px large) is metadata-only, never primary content.

## UX Writing

- Empty state titles: encouraging, action-oriented ("Let's get you compliant", not "No data found")
- Error messages: what happened + what to do ("We couldn't load this data. Please try again.")
- Button labels: verb-first ("Upload Document", "Add Owners", "Export Report")
- Status labels: one word per state across the app. `StatusBadge` takes it from `STATUS_CONFIG`; `StatusGlyph` takes it from the feature's status map

## Page Navigation & Breadcrumbs

- Breadcrumbs are **not authored per page.** A single global trail renders in
  the app shell (`apps/web/src/components/layout/shell-breadcrumbs.tsx`),
  derived from the URL plus the page's `<h1>`. Pages must NOT render their own
  breadcrumb, back-link, or inline trail — the shell owns the only back
  affordance.
- Every authenticated detail/new/edit page MUST render a page-title `<h1>` so
  the trail can resolve a real leaf label — via `<PageHeader title="...">` (the
  canonical header, which renders the `<h1>`). `guard:breadcrumbs` also accepts a
  literal `<h1>`, but `guard:page-header` rejects one, so use `PageHeader`. The current
  page label is that `<h1>` title.
- **`PageHeader` paints its title and description only inside a `PageLayout`.**
  Outside one (every page not yet moved) the decision transferred from the
  PropertyPro design prototype (2026-09-02) still holds: the `<h1>` is rendered
  `sr-only` — it still names the page for the breadcrumb leaf, assistive tech and
  `guard:breadcrumbs` — and `description` is accepted but not rendered. What
  paints is a toolbar: left-slot `children`, then `actions` and Help at the right
  edge; when none of those exist, nothing paints (no empty band). Inside a
  `PageLayout` it paints the `<h1>` in the display face, the `description`, a
  place mark for `icon` (a ready element such as `<Package />` supplied by the
  caller; PageHeader must not import `nav-config`, which would put ~22 icons into
  every page's client chunk) and `status`, over a bottom rule.
  `pnpm guard:page-header` fails on any literal `<h1>` in the authenticated app
  (every `(authenticated)/**/*.tsx` plus the page-shell components it lists), so
  a page cannot quietly paint a title the rest of the app no longer has. Escape
  hatch `// page-header:exempt — <reason>`, reserved for a page with no rail;
  no page uses it today.
- **This whole section is about `apps/web` only.** `guard:page-header` and
  `guard:breadcrumbs` both root at `apps/web/src/app/(authenticated)`. The admin
  console has no breadcrumb trail, so it has its own header that always **paints**
  the title: use `AdminPageHeader`
  (`apps/admin/src/components/shell/AdminPageHeader.tsx`), which renders a visible
  Fraunces `<h1>` plus optional `description` / `eyebrow` / `backHref` / `actions`.
  Do not import web's `PageHeader` into admin or merge the two.
- Parent-crumb labels are derived from route segments in
  `apps/web/src/lib/breadcrumbs/segment-labels.ts`. Section labels that map to a
  sidebar nav item are pulled from `nav-config.ts` by id (single source — a
  sidebar rename flows through automatically); breadcrumb-only sub-segments and
  intentional divergences live in that file's `SUB_SEGMENT_LABELS`. To relabel a
  section, edit nav-config (for nav-linked sections) or `segment-labels.ts` (for
  sub-segments) — never hard-code a crumb on a page.
- Crumb hrefs are built by `build-auto-trail.ts`: nested `/communities/[id]/...`
  routes are path-scoped (no `?communityId=`); top-level routes keep
  `?communityId=` for tenant context. This is handled centrally — pages don't
  construct crumb hrefs.
- Pages that delegate chrome to a client component opt out of the page-title
  check with a top-of-file `// breadcrumbs:exempt — delegated to <path>` comment
  naming the file that renders the `<PageHeader title=…>`/`<h1>`.
- Redirect-only pages opt out with a top-of-file
  `// breadcrumbs:exempt — redirect-only page` comment.
- The CI guard (`pnpm guard:breadcrumbs`) enforces the page-title requirement on
  the in-scope glob: `**/[<param>]/page.tsx`, `**/new/page.tsx`,
  `**/[<param>]/edit/page.tsx` under `apps/web/src/app/(authenticated)/`.

## Page templates

- Build a signed-in page with `PageLayout` (`template`: `list`, `detail`, `form`,
  `settings`, `canvas` or `focus`), `PageHeader` in its `header` slot, and the Section kit (`Section`,
  `SectionHeader`, `SectionToolbar`, `SectionFooter`, `SectionError`,
  `SectionFirstRun`) or `RecordList` / `RecordRow` for the body. Records are shown one way
  per page: rows for narrative records, the shared `DataTable` for tabular ones, cards
  (in a `bare` section) for records with their own controls. All of these except
  `PageHeader` and `DataTable` live in `packages/ui/src/components/shared/`.
- The `settings` template is one column of sections. Give it a `menu` and, from `cq-lg`
  (960px of the page's own box), the menu sits in a sticky 13rem column beside a `max-w-3xl`
  main column; below that it is a row above the sections. A settings page has no side
  panel. Every Settings page on the settings template shares one menu (`SettingsMenu`, built by `settingsMenuFor` in
  `lib/settings/settings-menu.ts`): each item shows under the same test the page it opens
  uses to let people in. On `/settings` its items are in-page anchors (`inPage`); on the
  other pages they link, and `current` marks where you are with the ink place mark, never
  coral. Below `cq-lg` it is one row that scrolls sideways; it does not wrap, because it is
  navigation, not a filter row. Change plan (form template) and the Stripe return page
  (focus template) draw no menu.
- Settings bodies use `SectionRow` (label, hint and control), `SectionGroup` (a titled block
  inside a section) and `SectionLinkRow` (a row that opens another page; pass
  `linkComponent`). `SectionHeader` takes an `id` for the menu's anchor. Each section has one
  filled primary, in its `SectionFooter`, and every other action in it is `outline`. On a
  phone the footer stacks its note above its buttons.
- Status inside these pages is a `StatusGlyph` with its word. The optional side
  panel (`panel` prop) holds a glance figure and the "who can see this" sentences.
- The route's `page.tsx` does auth and permission checks, then renders one client
  or server component that owns the `PageLayout`. It names that file in a leading
  `// page-template: delegated to <path>` comment.
- List rows carry no Edit or Delete (those live on the record's page). A table keeps
  about five columns. Both are owner decisions. Pin a wide table's action column
  (`meta.pinEnd`) so an action is never off screen.
- **Decided by the owner on 2026-11-30.**
  - A record title that opens its record is ink, medium weight, underlined on hover and
    keyboard focus. Not coral. Use `RECORD_TITLE_LINK` (`record-row.tsx`); a title that
    is the row's only Edit control (Amenities) is an action, so it stays coral.
  - Filters too long for a phone stay on one row and scroll sideways, with a faded edge
    that shows there is more, every one reachable by keyboard. From `md` they wrap. Page
    tabs still wrap.
  - People see "Canceled", never "Cancelled". Stored statuses and code names do not
    change, and neither do the published legal pages. A word built at runtime from a
    stored value goes through `shownSpelling` (`lib/utils/shown-spelling.ts`).
  - Gate check-in pauses when the denied list cannot be checked, and staff choose "Try
    Again" or "Check In Anyway". It never checks in first and warns after, and
    a button answers only for the visitor it was drawn for.
- The guards see the frame, not what is inside it. Photograph the page with real rows
  at 1440, 1280, 768 and 375 before calling it moved.
- `pnpm guard:page-template` checks every signed-in page: it has a `PageLayout`,
  delegates to a file that has one, only redirects, or carries
  `// page-template:exempt — <reason>`. Pages not yet moved are listed in
  `scripts/page-template-baseline.json`, which can only shrink.
- Reference pages: Packages (`components/packages/packages-staff-page.tsx`,
  `packages-resident-page.tsx`), Visitors staff view
  (`components/visitors/visitors-staff-page.tsx`), Emergency Alerts
  (`components/emergency/emergency-{list,detail,new}-page.tsx`) and Settings
  (`components/settings/settings-page.tsx`, the first on the settings template). Copy their
  structure for the next page you move. Each has one view; there is no preview
  switch. Account, Data export, Transparency and Roles & access (the model for a root-only
  page with row actions, `components/settings/roles-page.tsx`) have moved too, and so have Billing, Change plan, Payments
  (`components/settings/payments-page.tsx`, the model for a settings page with a server access
  gate: not a manager, plan-locked, ok) and the Stripe return page. No Settings page remains
  unmoved. The focus pages have moved too: the community picker, Join a community, Welcome,
  Claim root manager and the Stripe return page. Join a community
  (`components/join-requests/join-community-page.tsx`) is the model for a focus page with more
  than one section; the column spaces its sections itself, so add no gap between them.
- Help is one dialog and one reading frame. The help dialog
  (`components/help/help-docs-modal.tsx`) is the only help in the app shell (the website editor
  keeps its own help drawer over the same articles): the top-bar `?` button, a
  page header's Help button, the `?` key and `?help=<category>/<slug>` links open it, and where
  there is no community the button is hidden and `?` does nothing. The help center (`/help`,
  frame `components/help/center/help-center-shell.tsx`) is a reading frame of its own, not a
  `PageLayout`, so its pages carry `// page-template:exempt — help center reading frame
  (page-anatomy spec §9)`; Contact and Statutes live there. Manage FAQs (`/help/manage`) is on
  `PageLayout` (list template) in the app shell.
- Settings sections only some viewers see (the snowbird digest, text alerts, email footer,
  tenant access) load on first view through `next/dynamic`, from a client wrapper
  (`settings-sections-lazy.tsx`). Notice consent and support access stay static on purpose:
  lazy-loading them moved the shared zod chunk and grew other routes (measured 2026-12-08).
  `/settings` sits close to its hard route budget, so check `perf:check` after adding to it.

</important>
