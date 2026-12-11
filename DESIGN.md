# PropertyPro Design System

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

**How the two files relate.** `.claude/rules/design.md` holds the rules for anyone changing UI; this file is the reference behind them. They must say the same thing. A change to one updates the other in the same pull request. If they differ, check the code, then correct both.

---

## Philosophy

PropertyPro is a **production compliance system**, not a marketing site. Every visual decision serves readability under deadline pressure, clear hierarchy without noise, and predictable interaction behavior.

**Dual audience:**
- **HOA board members** — tablet-first, readability-first typography, larger touch targets, straightforward status communication
- **Property managers** — desktop-heavy, denser scanning patterns, fast keyboard-accessible navigation, high information throughput

**Component architecture follows shadcn/ui principles:**
- **Ownership model** — components live in the project as source code, not npm dependencies. You own it, you customize it.
- **Two-layer separation** — behavior (Radix UI primitives) is decoupled from style (Tailwind CSS + CVA variants)
- **Composable styling** — `cn()` utility (clsx + tailwind-merge) for class composition. CVA for variant management.

Source: `docs/design-system/README.md`, `docs/design-system/DESIGN_LAWS.md`

---

## Token Architecture

Three-tier system. **Never use primitive tokens directly** — always go through semantic or component layers.

Tokens are DEFINED in `packages/tokens` (`src/primitives.ts` / `src/semantic.ts` /
`src/static.ts`) and GENERATED into `packages/ui/src/styles/tokens.css`. That
CSS file is never hand-edited — a sync test
(`packages/tokens/__tests__/sync.test.ts`) and `pnpm guard:token-freshness`
both fail the build if it drifts from source. Component-specific dimension
contracts live in `packages/ui/src/tokens/components.ts`.

```
Primitive (raw scales)     →  Semantic (purpose-driven)                →  Component (specific contracts)
packages/tokens/src/          generated packages/ui/src/styles/tokens.css   packages/ui/src/tokens/components.ts
```

### Key Semantic Tokens

| Category | Token | Purpose |
|----------|-------|---------|
| Text | `--text-primary` | Body text, headings |
| Text | `--text-secondary` | Supporting text, descriptions |
| Text | `--text-tertiary` | Metadata, timestamps |
| Text | `--text-disabled` | Disabled controls |
| Surface | `--surface-page` | Page background — `var(--sand-50)`, #FBF7F1 |
| Surface | `--surface-card` | Card/panel background — `var(--sand-0)`, #FFFEFC |
| Surface | `--surface-muted` | Subdued sections — `var(--sand-100)`, #F6EFE6 |
| Border | `--border-default` | Card boundaries, dividers |
| Border | `--border-subtle` | Light separators |
| Border | `--border-strong` | Emphasis borders |
| Border | `--border-control` | The edge of an input, textarea or select: `var(--sand-500)`, #938979, 3:1 on every surface token |
| Interactive | `--interactive-primary` | Primary actions (theme-overridable) |
| Interactive | `--interactive-primary-hover` | Primary hover state |
| Status | `--status-success-*` / `--status-danger-*` / `--status-warning-*` | fg/bg/border per status |
| Accent | `--status-premium-*` | "Florida Modern" gold — Professional-tier / premium markers (see `PlanBadge`). Not a status variant (no icon); consumed via `bg-status-premium-subtle` / `text-status-premium` (or `var()` refs in shared UI). |

The neutral story is two scales, not one: `--gray-*` for text and borders, and the warm `sand` ramp for surfaces (`packages/tokens/src/primitives.ts`, landed 2026-07-15). `--surface-page` resolves to `var(--sand-50)`.

> **`packages/ui/src/styles/tokens.css` is GENERATED from `packages/tokens/src/` and is the authority.** A table here restates a generated file and will drift from it; this one did, for about eight weeks, naming a `--surface-page-warm` that exists nowhere in the codebase. Read the token values out of `tokens.css`; use this table for the vocabulary and the intent.

### Spacing

4px base unit grid. Use **only** token values.

- **Page frame** (Geist density, adopted 2026-11-03): `PageContainer` owns the gutter — `px-4 sm:px-6` (16px under 640px, 24px from there up), `py-5` (20px), fluid up to `max-w-[1600px]`. Macro spacing between sections stays at the token scale below.
- **Micro** (component internals): `inline` (horizontal gaps 4–24px), `stack` (vertical gaps 8–32px), `inset` (padding 8–24px)
- **Macro** (layout composition): `section` (24–64px), `page` (48–80px)
- Macro spacing is constant across viewports. Only micro spacing adapts by breakpoint.
- **Container queries.** Components that must lay out by the width of their own box rather than the window's (the sidebar changes how much of the viewport a page gets) use `cq` plus `cq-sm` / `cq-md` / `cq-lg:`, which apply from 480 / 720 / 960px of the nearest `.cq` ancestor (a container named `cq`; defined in `apps/web/tailwind.config.ts`). Touch heights stay on the viewport `md:` breakpoint. Something that takes height for granted (a sticky bar, a fixed-height drawing pad) uses `short:`, a window at most 32rem tall (a phone on its side, a page zoomed to 200% or 400%), to give the page back. Tailwind emits `short:` before the width screens, so where both match an `md:` (or `sm:`) class wins: never set one property with both.
- **Navigation (batch 6, 2026-12).** One sidebar component, three forms: the full sidebar (14.25rem) from 1280px by the user's saved choice, the rail (3.5rem) from 768 to 1279px with a menu button in the top bar that opens the drawer, and the drawer (18rem) below 768px. The saved choice and the folded groups live in the `pp_nav` cookie (`{ expanded, closed }`), so the server renders the right form on first paint. The form changes by CSS alone, through the `nav-full:` and `nav-rail:` Tailwind variants (`apps/web/tailwind.config.ts`); never branch on width in script. The selected item carries the ink place mark. The shell owns the sidebar, the top bar and the drawer; pages render none of them. There is no top tab row and no top-bar More menu. Web no longer uses `NavRail`, which stays for admin. The sidebar's width changes the `cq` box a page lays out in, so use `cq-*` rather than viewport breakpoints for layout inside the page. Spec: `docs/superpowers/specs/2026-11-30-shell-design.md`.
- **Page weight: point a `@propertypro/ui` shim at the component's own file.** A web shim that re-exports from the package barrel makes any server component that imports it ship every `'use client'` export in the barrel. The shared Button shim points at `packages/ui/src/components/ui/button` for that reason; do the same for new shims.

### Token Enforcement

`pnpm guard:design-tokens` bans raw hex, raw Tailwind palette classes
(`bg-blue-500`), arbitrary colors (`bg-[#…]`), functional color literals
(`rgba(…)`, `hsl(…)`, `oklch(…)`), arbitrary font sizes (`text-[13px]`), and
arbitrary pixel spacing (`p-[13px]`) in `apps/*/src`. Existing violations are
frozen in `scripts/design-token-baseline.json` on a shrink-only, per-file
ceiling — new files must be clean, and baselined files can't exceed their
frozen count. Escape hatch: a `// design-tokens:exempt — <reason>` comment on
the offending line (email-template hex, chart/canvas internals).

---

## Typography

**Fonts:** Geist (sans-serif, body/data/headings — `--font-sans`) and Geist Mono (monospace — `--font-mono`), both vendored in `apps/web/src/app/fonts/` and loaded with `next/font/local`. `apps/admin` loads the same two faces from byte-identical copies in `apps/admin/src/app/fonts/` (as `--font-sans` / `--font-mono`) and sets no root font size; web scales its app-shell root with the viewport (see Type scale). Fraunces (display serif — `--font-display`) was removed from four authenticated components, which moved to Geist `font-semibold tracking-tight`: the dashboard status headline, the audit trail scope label, the site-editor title bar and the site settings heading. In the signed-in app Fraunces sets the page title (`PageHeader` inside a `PageLayout`) and the side panel's glance figure (`side-panel.tsx`), and nothing else new. It is also kept for login, signup (its `<h1>` comes from `components/auth/auth-frame.tsx`), the loading screen (`property-pro-loader.tsx`), the printable audit record, the marketing landing page, and in `apps/admin` the page title and the rail's mark. It also reaches any standalone visible `<h1>` in web through the global `h1` rule in `apps/web/src/app/globals.css` (for example the auth pages, help pages and the error/not-found pages). The marketing page keeps Inter, loaded by its own layout as `--font-marketing-sans`, so the app's sans face cannot restyle it.

> **Page titles are painted on every page built with `PageLayout`** (owner decision 2026-11-21, reversing 2026-09-02). Inside a `PageLayout`, `PageHeader` paints the `h1` in Fraunces (`font-display text-3xl font-medium`), the `description`, the place mark and the status. On a page not yet moved, it keeps the old behaviour: the `h1` is visually hidden and only the toolbar paints. Never paint a title by hand to make an unmoved page match; move the page.
>
> **`apps/admin` has its own header, on purpose.** The console has no breadcrumb trail, so a screen's `h1` is the only thing that names it: `apps/admin/src/components/shell/AdminPageHeader.tsx` paints a visible Fraunces `h1` (`font-display text-2xl md:text-3xl`) plus an optional `description`, `eyebrow`, `backHref` and `actions`. Do not merge the two components or import one into the other app. (`guard:page-header` polices only web's `(authenticated)/**`.)

| Token | Size | Usage |
|-------|------|-------|
| `xs` | 12px | Metadata labels only — never primary content |
| `sm` | 14px | Captions, helper text |
| `base` | 16px | Body text (minimum for readable content), table cells, section titles (semibold, `SectionHeader`) |
| `lg` | 18px | Emphasized body, subheadings |
| `xl` | 20px | Headings on surfaces outside the page kit |
| `2xl` | 24px | Headings on surfaces outside the page kit |
| `3xl` | 30px | Page titles (`PageHeader`), glance figures, hero text |

Those are the standard-mode token values. Large text is on by default, so the sizes the default experience renders are one step up. The tables give sizes at the browser default root of 16px.

**The signed-in app scales with the screen.** Inside the app shell (`[data-app-shell]`), `apps/web/src/app/globals.css` sets a fluid root: `clamp(100%, 69.23% + 0.4808vw, 125%)`. Type and Tailwind spacing are both rem, so text, control heights, padding and gaps all grow together, by the same factor:

| Viewport | Root | Default `text-sm` | Default button |
|---|---|---|---|
| up to 1024px | 16px | 16px | 32px |
| 1440px | 18px | 18px | 36px |
| 1856px and up | 20px | 20px | 40px |

Phones and tablets are unchanged, and the 44px touch heights below `md` are untouched because the root is 16px there. Percentages keep a user's own browser font-size setting. Marketing, the public site and `apps/admin` keep a fixed root. Values written in px (`text-[Npx]`, `size={18}` icon props, `min-h-[500px]`) do not scale, so new code uses the rem scale. Pinned by `apps/web/__tests__/styles/root-font-size.test.ts`.

| Token | Default (large text) | Standard |
|-------|----------------------|----------|
| `xs` | 14px | 12px |
| `sm` | 16px | 14px |
| `base` | 18px | 16px |
| `lg` | 20px | 18px |
| `xl` | 24px | 20px |
| `2xl` | 28px | 24px |
| `3xl` | 34px | 30px |

Interface text (`text-sm`) is 16px in the default experience and prose (`text-base`) is 18px; standard mode gives 14px and 16px. Values come from the `.large-text` block in `packages/ui/src/styles/tokens.css`.

**Rules:** Body text floor is 16px in both modes: `sm` and up with large text (the default), `base` and up in standard mode. Compliance document content uses `base` or `lg` minimum. Caption (`xs`) is metadata-only, never primary content. Large text is the `.large-text` class the root layout puts on `<html>`; choosing standard text size removes it before first paint (`LARGE_TEXT_INIT_SCRIPT`).

---

## Component System

Four layers, each with a specific role:

| Layer | Location | Purpose |
|-------|----------|---------|
| **shadcn/ui** | `packages/ui/src/components/ui/` (Button, Card, Badge, Skeleton, Input, Textarea, Label, Switch, Dialog, AlertDialog, Sheet, Command) + `apps/web/src/components/ui/` (Checkbox, Separator, Tooltip, Popover, Tabs, Select, Table, DropdownMenu, Chart, HelpTooltip) | **Canonical layer for standard controls** — form controls, dialogs, tables, tabs, buttons, cards — Tailwind + CVA. The twelve lifted into `packages/ui` are shared with admin; `apps/web/src/components/ui/` keeps a one-line re-export for each, so every `@/components/ui/...` import is unchanged |
| **Design system** | `packages/ui/src/components/` | Status Badge family, NavRail, PhoneFrame, TipTap editor. The old `@deprecated` `packages/ui` `Button`/`Card` are **deleted** — both apps now use the shadcn Button/Card above |
| **Primitives** | `packages/ui/src/primitives/` | Layout building blocks (Stack, Text, Box) — polymorphic `as` prop |
| **Domain patterns** | `packages/ui/src/components/shared/` (AlertBanner, EmptyState, KpiCard, PageBody, QuickFilterTabs, and the page kit: PageLayout, Section, RecordRow, SidePanel, StatusGlyph, StepStrip, KeyFigureBand) + `apps/web/src/components/shared/` (PageHeader, DataTable, StatusBadge, Breadcrumbs, …) | App-specific compositions. The first five are re-exported from `apps/web/src/components/shared/`; KpiCard and EmptyState go through thin web wrappers that bind `next/link` and resolve web-only preset keys, since `packages/ui` carries no `next` dependency. Documented (not implemented) at `docs/design-system/README.md` |

**When to use which:** shadcn/ui for standard controls. `packages/ui` for the branded/token-driven elements listed above. Primitives for layout. `apps/web/src/components/shared/` for domain-specific compositions — keep importing from the web paths where one exists; they resolve to the shared implementations. The page kit has no web re-export: import each part by file path (`@propertypro/ui/components/shared/section`).

### Component Dimensions

| Component | Heights | Radius | Notes |
|-----------|---------|--------|-------|
| Button | 44 below 768px; from 768px sm 28 / default 32 / lg 40 / icon 32 | md (8px) | Geist density adopted 2026-11-03; every size is 44px below `md`. No shadow on any variant. Canonical component: `packages/ui/src/components/ui/button.tsx`. Variants: default, secondary, outline, ghost, destructive, link |
| Input, Select trigger | 44 below 768px, 32 from 768px | sm (6px) | `border-edge-control` (3:1 on every surface token), no shadow; 1px border, 2px on focus |
| Textarea | min 60 at every width | sm (6px) | Multi-line field, not a 44/32 control. `border-edge-control` (3:1 on every surface token), no shadow |
| Card | — | md (8px) | Flat at rest (no shadow). Padding 16px (header `p-4`, content/footer `p-4 pt-0`). E1 on hover only where a call site opts in |
| Modal | — | lg (12px) | E3. Widths: 400/560/720/960px |
| Badge | 20 / 24 / 28 | full | Status indicators |
| NavRail item (admin only) | 44 | md (8px) | Rail: 64px collapsed, 240px expanded. Web's sidebar is its own component (see Navigation above) |
| Table row | about 43 (body) / 32 (header) | — | Body cells `py-2` at `text-base` (owner decision 2026-11-23), header `h-8` at `text-sm`, cell padding 12px. Never set a smaller text size on `<Table>` or its cells (a few still do: Directory setup, the resident import) |

Source: `packages/ui/src/tokens/components.ts` (Badge/Card/Modal/NavRail). Table dimensions live in `apps/web/src/components/ui/table.tsx`; the `table` block in `components.ts` still says 40 and nothing reads it. Button dimensions live in `packages/ui/src/components/ui/button.tsx`'s CVA. The deprecated `packages/ui` Button that kept the old 36/40/48 scale for admin is deleted — admin renders this same scale.

**Desktop control floor is 32px.** Below 768px every interactive control is 44px, and the primitives carry that rule so call sites do not. From 768px up a control is at least 32px; Button `sm` (28px) is the single dense exception, and it still clears WCAG 2.5.8's 24px minimum. The Dialog/Sheet close button is `md:h-9` (36px), which meets the floor.

---

## Surface & Elevation

**Borders first, shadows second.** Define surfaces with `--border-default` before reaching for elevation.

| Level | Name | Usage |
|-------|------|-------|
| E0 | Flat | Default cards (no shadow at rest), page surfaces |
| E1 | Raised | Sticky bars; card hover lift only where a call site opts in |
| E2 | Overlay | Dropdowns, popovers, sheets — **overlays only** |
| E3 | Modal | Dialogs, command palettes — **overlays only** |

**Radius scale** (Geist, adopted 2026-11-03): `xs` (4px) → `sm` (6px) inputs → `md` (8px) cards/buttons → `lg` (12px) modals → `xl`/`2xl` (20/24px) → `full` badges/avatars. Tailwind `rounded-*` read `var(--radius-*)`.

Shadows are slate-tinted (`rgba(15,23,42,…)`, never pure black) and single-sourced from `--elevation-e0..e3` (defined in `packages/tokens/src/static.ts`). Tailwind's `shadow-sm`/`shadow` map to E1, `shadow-md` to E2, and `shadow-lg`/`xl`/`2xl` to E3 — so the ladder holds even for stock utility classes.

Source: `packages/tokens/src/static.ts` (elevation values); `packages/ui/src/tokens/radius.ts`

### Accent Scarcity

- **One filled primary button per view region.** It sits in the page header, except on a form page (footer) and a settings page (section footer). Everything else in that region is `outline`, `ghost`, or `link`. A "region" is a card, modal, page header, or form footer. (Review-checklist rule — not lint-enforceable.)
- Brand coral (the "Florida Modern" primary, matching the marketing landing page) appears only on the primary action, links and focus rings. Selected navigation, tabs, filters and the current step are ink. Still coral, and not to be copied: `Badge`'s default variant, a switch that is on, and `QuickFilterTabs` without `tone="ink"` (its default). Per-community branding still overrides the primary via `--theme-primary`; the approved direction fixes it to coral in the signed-in app, and that is not built.
- Ink, not black: `--text-primary` is deep slate (`#111827`) by design — never introduce pure-black text.
- Data tables run close-set with tabular figures (`tabular-nums` is built into the canonical Table) while page chrome keeps generous macro-spacing.

---

## Page Templates

Signed-in pages are built from one kit, so every page has the same frame.

- `PageLayout` sets the frame (`template`: `list`, `detail`, `form`, `settings`, `canvas` or `focus`) and takes the header, optional tabs, an optional side panel and the body.
- `PageHeader` goes in the `header` slot. Inside a `PageLayout` it paints the title, description, icon and status.
- The body is made of `Section` blocks (`SectionHeader`, `SectionToolbar`, `SectionFooter`, `SectionError`, `SectionFirstRun`). Records are shown one way per page: rows (`RecordList` / `RecordRow`) for narrative records, the shared `DataTable` for tabular ones, cards for records with their own controls. A section that holds cards is `bare`.
- The `settings` template is one column of sections. Give it a `menu` and, from `cq-lg` (960px of the page's own box), the menu sits in a sticky 13rem column beside a `max-w-3xl` main column; below that it is a row above the sections. A settings page has no side panel. Every Settings page on the settings template shares one menu (`SettingsMenu`, built by `settingsMenuFor` in `lib/settings/settings-menu.ts`): each item shows under the same test the page it opens uses to let people in. On `/settings` its items are in-page anchors (`inPage`); on the other pages they link, and `current` marks where you are with the ink place mark, never coral. Below `cq-lg` it is one row that scrolls sideways; it does not wrap, because it is navigation, not a filter row. Change plan (form template) and the Stripe return page (focus template) draw no menu.
- Settings bodies use `SectionRow` (label, hint and control), `SectionGroup` (a titled block inside a section) and `SectionLinkRow` (a row that opens another page; pass `linkComponent`). `SectionHeader` takes an `id` for the menu's anchor. Each section has one filled primary, in its `SectionFooter`, and every other action in it is `outline`. On a phone the footer stacks its note above its buttons.
- `PageBody` is for pages not yet moved. Never put one inside a `PageLayout`.
- The kit lives in `packages/ui/src/components/shared/` (`page-layout.tsx`, `section.tsx`, `record-row.tsx`, `side-panel.tsx`, `status-glyph.tsx`, `step-strip.tsx`).
- `pnpm guard:page-template` enforces this. A page passes when it has a `PageLayout`, delegates to a file that has one, only redirects, or is marked exempt with a reason. Pages not yet moved sit in `scripts/page-template-baseline.json`, which can only shrink.
- Reference pages: Packages, Visitors (staff view), Emergency Alerts (list, detail and new) and Settings (`components/settings/settings-page.tsx`, the first on the settings template). Follow their structure when moving another page. Account, Data export, Transparency and Roles & access (the model for a root-only page with row actions, `components/settings/roles-page.tsx`) have moved too, and so have Billing, Change plan, Payments (`components/settings/payments-page.tsx`, the model for a settings page with a server access gate: not a manager, plan-locked, ok) and the Stripe return page. No Settings page remains unmoved. The focus pages have moved too: the community picker, Join a community, Welcome, Claim root manager and the Stripe return page. Join a community (`components/join-requests/join-community-page.tsx`) is the model for a focus page with more than one section; the column spaces its sections itself, so add no gap between them.
- Help is one dialog and one reading frame. The help dialog (`components/help/help-docs-modal.tsx`) is the only help in the app shell (the website editor keeps its own help drawer over the same articles): the top-bar `?` button, a page header's Help button, the `?` key and `?help=<category>/<slug>` links open it, and where there is no community the button is hidden and `?` does nothing. The help center (`/help`, frame `components/help/center/help-center-shell.tsx`) is a reading frame of its own, not a `PageLayout`, so its pages carry `// page-template:exempt` (page-anatomy spec §9); Contact and Statutes live there. Manage FAQs (`/help/manage`) is on `PageLayout` (list template) in the app shell.
- Settings sections only some viewers see (the snowbird digest, text alerts, email footer, tenant access) load on first view through `next/dynamic`, from a client wrapper (`settings-sections-lazy.tsx`). Notice consent and support access stay static on purpose: lazy-loading them moved the shared zod chunk and grew other routes (measured 2026-12-08). `/settings` sits close to its hard route budget, so check `perf:check` after adding to it.

---

## UX Patterns & States

### Every Data View Must Handle Four States

1. **Loading** — Skeleton placeholders for content areas, Spinner for in-progress actions, Button `loading` prop for submits
2. **Empty** — nothing exists yet, or the filters hide everything. The two never share wording
3. **Error** — what failed and what to do next
4. **Success** — The actual content, rendered with proper hierarchy

Which component draws each one is decided by the page it is on:

| State | Inside a `PageLayout` | Page not yet moved |
|---|---|---|
| A section, list or record failed to load | `SectionError` with `onRetry`, where the content would be. The header, tabs and panel stay | AlertBanner `status="danger"` with Retry |
| A save, send or delete failed | AlertBanner `status="danger"` in the form or dialog, beside the action; a toast when the action has no form. What was typed is kept | Same |
| Something the whole page must know | AlertBanner in the `banner` slot | AlertBanner above the content |
| Nothing exists yet | `SectionFirstRun`; a setup guide or scene where `docs/design-system/patterns/empty-states.md` gives the page one (these use EmptyState) | EmptyState, with configs from `apps/web/src/lib/constants/empty-states.ts` |
| Filters or search hide everything | One line naming the filter, plus "Clear filters". No illustration | Same |
| A confirmation | The shared Dialog or AlertDialog, never `window.confirm()` (existing calls, some on moved pages, are debt and not a precedent) | Same |

Read the query's `isError` before drawing an empty state, a zero or "all clear". `data ?? []` on its own turns a failed load into good news.

### Status Communication

4-tier compliance escalation (from `packages/ui/src/tokens/compliance.ts`):

| Tier | Condition | Treatment |
|------|-----------|-----------|
| Calm | >30 days remaining | Subtle neutral |
| Aware | 8–30 days | Standard brand |
| Urgent | 1–7 days | Prominent warning |
| Critical | Overdue | Persistent danger |

**Rule:** NEVER communicate status by color alone. Always pair with icon + text label. Critical items must be visible without scrolling on dashboard.

Inside a `PageLayout`, a record's status is a `StatusGlyph` with its word. On pages not yet moved it is a `StatusBadge`, which reads `getStatusConfig()` from `packages/ui/src/constants/status.ts` (re-exported via `apps/web/src/lib/constants/status.ts`). Never a hand-coloured pill on either. The five glyphs mean:

| `kind` | Means |
|---|---|
| `not-started` | Not started, or closed with nothing left to do |
| `in-progress` | Under way |
| `attention` | Someone needs to act |
| `overdue` | Late, failed or severe |
| `done` | Finished well |

`ponytail:` there is no shared status-to-glyph table, so each feature keeps its own map and they disagree (Expired, Submitted, Open, Archived, Closed). Reuse the feature's existing map and do not add a second one for the same record. Trigger: the next time a status word is added or changed, or the shared table is built.

### Form Design

- Labels above inputs, not floating labels
- All states defined: default, focus (ring), disabled (muted bg), error (`--border-error` + `--status-danger` text), required (asterisk)
- Inline validation errors below the field
- Group related fields with SectionHeader pattern
- Button states: normal, hover, focused, pressed, disabled, loading

### Data Display

- Tables use the shared `DataTable` in a `Section`; dimensions are in Component Dimensions above. About five columns; dropped data goes under the name or onto the record's page
- A wide table's action column is pinned (`meta.pinEnd`), so an action is never off screen
- List rows carry no Edit or Delete. Those live on the record's page
- A record title that opens its record is ink, medium weight, underlined on hover and keyboard focus (`RECORD_TITLE_LINK`, owner decision 2026-11-30)
- Filters too long for a phone stay on one row and scroll sideways with a faded edge, every one reachable by keyboard; from `md` they wrap (owner decision 2026-11-30)
- CSV export for any tabular data visible to admins

### UX Writing

- **Empty state titles:** Encouraging and action-oriented ("Let's get you compliant", not "No data found")
- **Error messages:** What happened + what to do ("We couldn't load this data. Please try again.")
- **Button labels:** Verb-first ("Upload Document", "Add Owners", "Export Report")
- **Status labels:** One word per state across the app. `StatusBadge` takes it from `STATUS_CONFIG`; `StatusGlyph` takes it from the feature's status map (see Status Communication). People see "Canceled", never "Cancelled" (owner decision 2026-11-30); stored values do not change

---

## Accessibility

- **Focus:** `:focus-visible` ring system — 2px solid, 2px offset. NEVER suppress on any interactive element.
- **Touch targets:** 44px minimum on mobile (<768px), 32px floor on desktop (>=768px); Button `sm` (28px) is the single dense exception, above WCAG 2.5.8's 24px minimum
- **Skip link:** `.skip-link` class supported for keyboard users
- **Motion:** All animations respect `prefers-reduced-motion`. Motion must be functional (feedback/orientation/attention), never decorative.
- **Color:** Never rely on color alone. Always icon + text + color for status.
- **Forced colors:** `@media (forced-colors: active)` fallback (3px solid CanvasText) for focus ring
- **ARIA:** `role="alert"` on AlertBanner and SectionError, `aria-expanded` on collapsible sections, `aria-hidden="true"` on decorative icons
- **Large text:** on by default (`.large-text` on `<html>`), one type step up; users can switch to standard size

Source: `packages/ui/src/styles/tokens.css` (focus ring + motion + forced-colors sections)

---

## Quality Gate

Every PR touching UI must pass:

- [ ] All spacing from the token scale (no ad-hoc px values)
- [ ] All colors from semantic tokens (no raw hex in components)
- [ ] All radii from the radius scale
- [ ] All shadows from the elevation scale
- [ ] Focus ring visible on every interactive element
- [ ] Touch targets meet minimums (44px mobile, 32px desktop)
- [ ] Status uses icon + text + color (never color alone)
- [ ] `prefers-reduced-motion` respected (no decorative animation)
- [ ] Loading, empty, and error states handled for all data-dependent views, and a failed load never reads as empty, zero or "all clear"
