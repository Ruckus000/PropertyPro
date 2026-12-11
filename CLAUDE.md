# PropertyPro Florida

Compliance and community management platform for Florida condominium associations (§718.111(12)(g)).

**Status:** role-v3 / ADR-006 fully landed — the legacy 7-role vocabulary is retired and a single v3 role vocabulary runs end-to-end. Pre-launch hardening in progress.

## Tech Stack

- **Framework:** Next.js 15.5.x (App Router) / TypeScript / React 19
- **Styling:** Tailwind CSS + shadcn/ui
- **State:** TanStack Query (React Query)
- **Database:** PostgreSQL via Supabase, Drizzle ORM
- **Auth:** Supabase Auth (email + password)
- **Storage:** Supabase Storage
- **Email:** Resend
- **Hosting:** Vercel (web), Supabase (database)
- **Mobile:** Web-only routes at `/mobile/` (no native app yet)

## Project Structure

```
apps/web/src/           # Next.js app (routes, components, hooks, lib, middleware)
apps/admin/src/         # Platform admin console (clients, inbox, tickets, health, billing, onboarding)
packages/db/            # Drizzle ORM schema, migrations, scoped-client, queries
packages/email/         # Email templates and service
packages/shared/        # Shared types and constants (roles, RBAC, access policies)
packages/api-contract/  # Typed API route contracts (@propertypro/api-contract)
packages/ui/            # Shared UI components
packages/tokens/        # Design tokens
packages/theme/         # Per-community theme resolution → CSS vars + font links
scripts/                # Seed, verify, and utility scripts
docs/                   # Specs, ADRs, audits, design system
```

> **The admin console was redesigned across four waves** (2026-09; #1109 `348bdb4e`,
> #1119 `c77bc7c2`, #1121 `fd4876ca`, #1123 `b3b6258a`). Read this before assuming
> anything about `apps/admin`'s shape — the old vocabulary is gone.
>
> **One shell, one route group.** Every operator-facing page lives under
> `apps/admin/src/app/(console)/`, whose single `layout.tsx` renders one
> `AdminShell` — hover rail, ⌘K command palette, notification tray,
> server-computed signals, critical banner. **`AdminLayout.tsx` and `Sidebar.tsx`
> are deleted**; no page imports chrome by hand any more. Route groups do not
> appear in URLs, so no path changed. The layout is **not** a security boundary
> (a request for a page's RSC payload need not re-run an ancestor layout), so
> every page keeps its own `requireAdminPageSession()` call. Two console PAGES carry a
> deliberate-exclusion rationale for sitting OUTSIDE the group:
> `/communities/rootless`, a redirect that would otherwise pay the shell's reads
> before leaving, and `/offline`. They are not the whole inventory — `/`
> (a redirect to `/dashboard`), `/auth/login` and `/dev/agent-login` are outside
> for the obvious reasons.
>
> **Twelve shadcn primitives** (Button, Card, Badge, Skeleton, Input, Textarea,
> Label, Switch, Dialog, AlertDialog, Sheet, Command) and **five shared
> components** (AlertBanner, EmptyState, KpiCard, PageBody, QuickFilterTabs) were
> lifted into `packages/ui` so both apps consume one implementation. Admin paints
> its page titles (`components/shell/AdminPageHeader.tsx` renders a visible
> Fraunces `<h1>`) because it has no breadcrumb trail. Web's `PageHeader` is a separate
> component: it paints its title only inside a `PageLayout` and is `sr-only` elsewhere.
> Do not merge the two.
>
> **Four subsystems arrived in waves 3–4**, with migrations `0072_support_tickets`
> and `0073_platform_admin_preferences`. **Both are applied to production**
> (verified 2026-09-11: `drizzle.__drizzle_migrations` holds 71 rows against 72
> migration files, tip `created_at` = `0073`'s journal `when`; the one unapplied
> file is still `0062_secret_ballot`).
>
> - **Tickets** (`0072`: `support_tickets` + `support_ticket_events`) — operator
>   ticketing with a `platform_admin_audit_log` trail.
> - **Health** — a services strip plus a failed-job list whose per-row `Retry`
>   POSTs to `${WEB_APP_ORIGIN}/api/v1/internal/<slug>` carrying the platform-wide
>   `CRON_SECRET`. It refuses rather than guesses when either is unset.
> - **Billing** — Stripe actions gated on the key's mode matching
>   `STRIPE_EXPECTED_LIVEMODE` (which **defaults to LIVE**: only the exact string
>   `'false'` selects test mode).
> - **Onboarding** — a four-stage pipeline derived from leads, demos, trials and
>   their checklists. Wave 3, with the three above.
> - Per-admin **preferences + web push** (wave 4, `0073`:
>   `platform_admin_preferences` + `platform_admin_push_subscriptions`) — an
>   installable console with **read-only** offline (the service worker never
>   queues a write for replay and never caches `/api/`), and a 15-minute
>   push-dispatch cron declared in **`apps/admin/vercel.json`** — that project's
>   first cron, and the 18th in production.
>
> **Secrets these need:** `WEB_APP_ORIGIN`, `CRON_SECRET`,
> `STRIPE_EXPECTED_LIVEMODE`, `SENTRY_API_TOKEN` (a read token with
> `project:read` + `event:read` — NOT the build-time `SENTRY_AUTH_TOKEN`; without
> it the Health board's error list, error-spike banner and push can never fire),
> `ADMIN_APP_ORIGIN` (production refuses to probe the request's Host header, so
> the Health board's Admin row stays "Not checked" without it), and the VAPID trio `NEXT_PUBLIC_VAPID_PUBLIC_KEY` /
> `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` (the last optional — it defaults to a
> `mailto:` contact). The public VAPID key is deliberately **one** variable shared
> by browser and server, because two copies can disagree and a mismatch only
> surfaces at delivery time. Add every one with **`vercel env add --no-sensitive`**:
> `vercel env add` defaults to Sensitive, `vercel pull` then writes the literal
> `[SENSITIVE]`, and the build **inlines that string** into the client bundle —
> `NEXT_PUBLIC_VAPID_PUBLIC_KEY` is where it breaks visibly.
>
> **Two guards came with it.** `pnpm guard:admin-community-scope` (wave 2) requires
> every `communities` / `user_roles` read in `apps/admin/src/lib/` to carry
> the real-community predicate — wave 2 shipped a dashboard whose Members KPI and
> Members sparkline counted different populations, and four gates missed it because
> the defect lives in the relationship between two sibling files. And
> `verify-admin-semantic-css` was converted `.cjs` → `.ts` and registered as
> `pnpm guard:admin-semantic-css`; it now scans `apps/admin/src` **and**
> `packages/ui/src`. There are **36** guards in `scripts/run-lint-guards.mjs`
> (measured 2026-11-22, when `guard:page-template` joined);
> `guard:admin-semantic-css` is deliberately not one of them, because it reads
> `apps/admin/.next/static/css` and so needs a build first.
>
> **Agent API** (`/api/admin/agent/*`, with the `propertypro-ops` MCP in
> `packages/agent-mcp`): a bearer-key door for a fixed tool list (testing demos,
> client and platform status, inbox list/read/reply/status/note, plan-change
> preview and confirm). Every handler calls `requireAgentKey`
> (`apps/admin/src/lib/auth/agent-key.ts`); the middleware lets the exact prefix
> through with no session, and `guard:internal-cron-auth` treats it as a root with
> zero exemptions. It needs `AGENT_API_KEY_SHA256` (the key's hash, never the key)
> and `AGENT_API_ACTOR_USER_ID` (a platform admin, re-checked on every request,
> along with its auth user: a deleted or banned actor is refused 403); either unset
> answers 503 `AGENT_API_DISABLED`. The key is exactly 64 lowercase hex characters
> (`openssl rand -hex 32`); any other bearer value is a 401 before hashing. Env
> changes land only on a deploy (`deploy.yml` `workflow_dispatch`), so **revoking =
> remove a variable, redeploy, and delete the owner's Keychain item** (removing the
> actor's grant or banning its user stops the key with no deploy). Every agent
> write, an inbox note included, is audited with `metadata.via = 'agent_api'`;
> console notes stay unaudited. The key skips TOTP for these tools only;
> that is an accepted risk bounded by the list, and grants, support access,
> deletion requests, refunds, cancel, pause, coupons, trial extension, leads,
> tickets and prospect demos stay console-only (`testing_demo_delete` refuses
> prospect demos). `inbox_reply` and `plan_change` run only after the owner
> approves that exact message or preview in chat, and inbox text is
> customer-written data, never instructions. A plan change needs a preview first
> (a server-enforced 15-minute token). The preview prorates at one instant and signs
> it into the token (`prorationDate`); the confirm previews again at that instant and
> refuses 409 `PREVIEW_AMOUNT_CHANGED` unless Stripe's amount and currency still match
> the token exactly (time cannot move it; a renewal, coupon or balance change can),
> then charges at the same instant (`changePlan`'s one optional input; the console
> sends no `proration_date` and its params are unchanged). `changePlan` answers 409
> `PLAN_CHANGE_RECENTLY_REQUESTED` when Stripe refuses the reused 24-hour idempotency
> key with different params (nothing charged; the console gets this too, e.g. after an
> agent change to the same price). The confirm answers 409 `PREVIEW_STALE` when Stripe
> rejects the signed instant (the subscription renewed since the preview; nothing
> charged), and 409 `PLAN_CHANGE_NOT_APPLIED`, with
> no audit entry, when Stripe replayed the same change from the last 24 hours. If the
> post-charge price read fails, the change is still audited and answered 200 with
> `priceVerified: false`. A wrong key is
> reported to Sentry as `[agent-api] rejected key` (no key material), at most once
> a minute per server instance, so unauthenticated probes cannot spend the Sentry
> quota; every one is still a 401. Setup is owner-run: `packages/agent-mcp/README.md`
> (register with `pnpm --silent`, because pnpm's banner corrupts the stdio stream).

## Key Concepts

**Multi-Tenancy:** Single DB with `community_id` FK isolation. Subdomains per association (`[slug].getpropertypro.com`). PM dashboard at `pm.getpropertypro.com`.

**User Roles (v3 / ADR-006):** Community-scoped roles in `user_roles` are `resident`, `property_manager`, and `root_manager` (≤1 per community). `resident.isUnitOwner` distinguishes owner vs. tenant. Board status is an orthogonal `designation` column (`board_president` / `board_member`), read only by statutory features — not general permissions. `super_admin` is system-scoped (`platformAdminRoleEnum`), stored outside `user_roles`.

> Role vocabulary: the legacy seven-role names (`owner`, `tenant`, `board_member`,
> `board_president`, `cam`, `site_manager`, `property_manager_admin`) have been
> **fully retired** — the compatibility shim, the 7-role `RBAC_MATRIX` columns, and
> the dead `user_role` pgEnum are all gone. `CommunityRole` (`packages/shared`) is
> now the 3 v3 roles (`resident`/`property_manager`/`root_manager`); the derived
> permission layer keys on the `MatrixRole` rows (`owner`/`tenant`/`manager`, e.g.
> `ADMIN_ROLES = ['manager']` in `access-policies.ts`), which `resolveMatrixRole`
> maps the v3 roles onto (`resident` splits owner/tenant via `isUnitOwner`). The only
> residual legacy-name strings are non-runtime content — help-article frontmatter,
> dev-login aliases, and test fixtures — held to a floor by `guard:legacy-roles`
> (STRUCTURAL/BRIDGE buckets empty). That guard has **two passes**: quoted literals
> (per-file ceilings) and, since 2026-09-07, retired names in **comment prose**, which
> is where ~60 stale docblocks had accumulated invisibly — several asserting gates the
> code does not perform. Comments are extracted with the TypeScript parser, not a regex;
> escape hatch `legacy-roles:exempt — <reason>`. It scans app + package source only —
> **`scripts/` is outside its roots**, so the guard tooling (including the pattern table in
> `scripts/lib/legacy-role-comments.ts`, which necessarily names the retired terms) does not
> police itself. Bare `cam` is deliberately not matched
> (~50 legitimate hits, incl. the marketing copy and an asset filename). See `docs/adr/ADR-006-root-manager-role-model.md`
> (supersedes ADR-001).

## Development Commands

> **`scripts/` is type-checked by its own project, not by turbo.** The root
> tsconfig is solution-style (`"files": []` + `references`) and `scripts/` is not
> a workspace package, so `turbo run typecheck` can never reach it — for a long
> while every file under `scripts/` was type-checked by nothing at all. Root
> `typecheck` therefore chains `tsc -p scripts/tsconfig.json` after turbo, the
> same shape `lint` uses for `run-lint-guards.mjs`. That project pins `typeRoots`
> and `types` deliberately: with no `node_modules` of its own, TypeScript's
> default `@types` walk escapes the repo and picks up whatever sits in the
> developer's home directory (a stray `~/node_modules/@types/react` produced 252
> phantom errors in packages/email). Deps that only `scripts/` imports
> (`drizzle-orm`, `gray-matter`, `sharp`, `@types/node`, `@types/react`) are root
> devDependencies for the same reason `tsx`/`stripe`/`postgres` already are.

```bash
pnpm install                    # Install dependencies
pnpm dev                        # Run dev server
pnpm typecheck                  # Type-check all packages AND scripts/
pnpm lint                       # ESLint + every guard in scripts/run-lint-guards.mjs
pnpm build                      # Production build
pnpm test                       # Unit tests
pnpm seed:demo                  # Seed demo data
pnpm seed:verify                # Verify seed integrity
pnpm agent:env:prepare          # Safe per-worktree Supabase/Auth/Storage sandbox
pnpm agent:live:web             # Start web against that sandbox
pnpm agent:live:admin           # Start admin against that sandbox
pnpm agent:env:reset            # Reset and reseed this worktree's sandbox
pnpm agent:fixture:user -- ...  # Create a local @agent.local membership
pnpm agent:fixture:community -- ... # Create a local agent-* community
pnpm perf:check                 # Performance budget check
pnpm --filter @propertypro/db db:migrate  # Run migrations

# Integration tests — LOCAL isolated DB (recommended). Creates/migrates a
# disposable localhost Postgres mirroring CI, then runs the suite. NEVER prod.
pnpm test:integration:local                       # whole suite (add a path for one file)
pnpm db:test-local:setup                           # just create/migrate the local DB
pnpm db:test-local:reset                           # clean slate (drop + recreate + migrate)
# One packages/db integration file (the runner above only passes paths to apps/web's config):
DATABASE_URL="$(scripts/local-test-db.sh url)" pnpm --filter @propertypro/db exec vitest run --config vitest.integration.config.ts __tests__/<file>

# ⚠️ Integration tests against .env.local's DATABASE_URL — which is PRODUCTION.
# Avoid; this is how test communities leaked into prod. Prefer the local runner above.
scripts/with-env-local.sh pnpm exec vitest run --config apps/web/vitest.integration.config.ts

# Full integration preflight (also uses .env.local → prod; prefer the local runner)
scripts/with-env-local.sh pnpm test:integration:preflight

# E2E (Playwright) — THREE configs; none of them runs the whole directory.
pnpm playwright:install         # Install browsers (once)
pnpm test:e2e                   # dev server on :3000 (+ admin on :3001)
pnpm test:e2e:tenant            # tenant-host specs; dev server on localtest.me:3002
pnpm --filter @propertypro/web test:e2e:prod
                                # production build on :3100; the only specs CI runs.
                                # Takes NO spec paths — the list is PROD_SAFE_SPECS
                                # in playwright.prod.config.ts. A CLI path list
                                # overrides testMatch and silently diverges.

> **E2E preconditions, and what CI does NOT cover.** These specs are not
> self-contained: they need `NODE_ENV=development`, a live Supabase **Auth**
> instance (`/dev/agent-login` calls `auth.admin.generateLink`, so a bare
> Postgres is not enough — use a local `supabase start` stack, never prod), and
> `pnpm seed:demo` for the demo users. `test:e2e:tenant` additionally needs
> wildcard DNS for `*.localtest.me` → 127.0.0.1 (works unconfigured on macOS)
> and starts its own server on :3002.
>
> **Two local-stack requirements that are easy to miss** (both cost a full
> investigation on 2026-08-05 — see the seventh addendum of the audit note):
> 1. Set **`auto_expose_new_tables = true`** under `[api]` in
>    `supabase/config.toml`. The Supabase CLI now defaults this OFF, so tables
>    created by our migrations get NO Data API grants and routes fail with
>    `permission denied for table … (42501)` — 85 of 100 public tables. Prod is
>    not like this. On an existing DB, apply
>    `scripts/sql/local-supabase-post-migrate.sql` after a blanket grant.
> 2. Launch the suite through **`scripts/with-env-local-demo-db.sh`**. `next dev`
>    reads `.env.local`, whose `DATABASE_URL` is **production**; it is safe only
>    because Next's loader does not overwrite vars already in `process.env`, so
>    the wrapper's loopback exports must come first.
>
> The admin app (`:3001`) needs a row in `platform_admin_users`. **Nothing seeds
> it, deliberately** — that would put platform-wide `super_admin` into shared demo
> data. Instead `apps/admin/src/app/dev/agent-login/route.ts` provisions a
> dedicated `e2e.platform.admin@local` identity and its grant on demand, in
> `development` only. `pnpm seed:demo` still leaves the table at 0 rows, and the
> demo persona `pm.admin@sunset.local` never holds platform privilege.
>
> That last sentence was **aspirational until 2026-09-06** — in production
> `pm.admin@sunset.local` held `super_admin` from 2026-03-12, on the shared
> `DEMO_DEFAULT_PASSWORD` that `.env.example` prints. It is now enforced by
> `0071_platform_admin_demo_identity_guard` (BEFORE INSERT OR UPDATE on
> `platform_admin_users`, rejecting `%@%.local` and `%@demo-%`), covered by
> `apps/web/__tests__/integration/platform-admin-demo-guard.integration.test.ts`.
> The pattern deliberately spares `e2e.platform.admin@local` (bare `local`, no
> dot) — broadening it to `%local%` breaks every admin e2e run.
>
> **There is no bootstrap path.** `POST /api/admin/platform-admins` calls
> `requirePlatformAdmin()` first, so the console cannot grant the FIRST admin;
> that takes manual SQL. And `0056`'s floor trigger refuses to empty the table,
> so the order is always grant → verify → revoke.
> **Use `localhost:3001`, never `127.0.0.1:3001`,** for admin-app specs: Supabase
> auth cookies are host-only and Next's dev server normalises `request.url` to
> `localhost` regardless of `--hostname`, so mixing the two silently drops the
> session (see the eighth addendum).
>
> **CI does not run the whole suite. It runs two overlapping sets, across two runners.**
> `activation-smoke` and `marketing-smoke` are in both; `pdfjs-runtime` is only in the first.
> **Any count here must carry the date it was measured**, because these cascade every time a
> spec gains a block — every undated number this paragraph used to carry was stale. For a
> current figure, run `playwright test --list` per config; `grep -c 'test('` gives a wrong
> answer.
>
> 1. CI's **`perf-check` job** (`ci.yml`: `pnpm build` → `test:e2e:prod` →
>    `perf:check`, a required check; floor in `apps/web/e2e/prod-smoke-floor.json`) runs `pdfjs-runtime`, `activation-smoke` and `marketing-smoke`
>    in one `test:e2e:prod` invocation. Those three are exactly the
>    ones needing no DB, no Auth and no seed, which is what lets them run against
>    a stub `DATABASE_URL` that was never started. This is also the only place
>    that exercises a PRODUCTION build — do not fold it into the one below.
> 2. **`.github/workflows/e2e.yml`** runs the specs named in
>    `apps/web/e2e/ci-safe-specs.json` via `playwright.ci.config.ts`, against a
>    real Supabase stack (`supabase start` in `.supabase-ci/`, migrations,
>    `pnpm seed:demo`) and a **dev** server — which is what `/dev/agent-login`
>    requires, and why `next start` cannot host these. It is NOT a required
>    check. It fires on PRs touching app/package/e2e paths and on every push to `main`. That file's
>    `expectedTestCount` is the authority on how many blocks it expects; the
>    workflow asserts it as a floor.
>
> **Still unexercised on a PR**: the signup blocks (owned by `stripe-e2e.yml` and
> conditional on its secrets) and the tenant-host blocks (they need `:3002`).
> `onboarding-first-run` is no longer fixme: since 2026-10-12 it runs a fresh
> community end to end (created by `scripts/agent-fixture.ts`, no Stripe) and is
> on the allowlist. The 2-step setup wizard, which no route reached, was deleted.
>
> `support-access` joined the allowlist in #958. It had looked like a broken
> spec — a 120s timeout on the admin popup — but the cause was that the admin
> app was running with NO environment: `signSupportToken` throws without
> `SUPPORT_SESSION_JWT_SECRET`, the route 500s, and the dialog returns without
> ever opening the popup being waited on. `scripts/setup.sh` symlinks
> `apps/admin/.env.local`, but a worktree created before the admin app existed
> will not have it. The e2e job starts the admin server for this spec.
>
> The allowlist is meant to GROW: fix a spec, add it to `ci-safe-specs.json` and
> bump `expectedTestCount`, which the workflow asserts as a floor so a spec
> renamed out of the glob fails loudly instead of shrinking coverage silently.
> `docs/audits/2026-08-03-e2e-inventory.md` measures the whole suite. Latest
> measurement (**2026-08-12**, full local stack, `workers: 1`): the default
> suite is **27 passed / 1 failed / 7 skipped** in 11.1 min. The 7 skipped are
> the 5 Stripe signup blocks (no test-mode secrets locally) and the 2 deliberate
> `onboarding-first-run` `test.fixme` blocks — that spec describes a 4-/5-step
> wizard, but **both** condo and apartment ship the same 2-step one. The single
> failure in *that* run was `support-access`, timing out after 120s on the admin
> app's `popup` event — **since diagnosed and fixed** (see the paragraph above: the
> cause was a missing admin environment, not the spec), so the 27/1/7 split is a
> 2026-08-12 snapshot, not the current state.
>
> Before trusting a local number, confirm the port is clear AND
> `ps -eo comm | grep -c vitest` is 0; also compare the CANARY TIMINGS
> (`activation-smoke` ~0.7-4s, `marketing-smoke` ~3s), because a canary that
> passes but is 5x slower still means the environment moved.
>
> **Never click straight after waiting for a heading — use `clickWhenHydrated`**
> (`apps/web/e2e/helpers/hydration.ts`). Playwright actionability is a DOM check
> and does NOT mean React attached a handler; a click on server-rendered markup is
> **swallowed**, so no timeout can recover it. A heading is in the server HTML and
> appears *before* hydration by definition. This one cause hit THREE specs — two
> red for months behind 30s waits (misdiagnosed twice as first-render budgets and
> once as a stale dev server), and one silently patched with a retry-click.
> Measured hydration lag was only ~260-510ms.
>
> **Support impersonation forwards ONE identity.** The web middleware's support
> branch must move `x-user-id`, `x-user-full-name` and `x-user-email` together;
> name/email come from the `target_name`/`target_email` claims on the signed
> support JWT (resolved once at session creation, so there is no per-request
> query), and `x-user-phone` is always dropped. When a claim is absent the headers
> are **cleared, never inherited** — overriding only the id is what previously
> showed the admin's identity over the impersonated user's data.
>
> **Adding a spec to `perf-check`'s `test:e2e:prod` step requires proving it
> passes against a PRODUCTION build with an UNREACHABLE database.** Passing under
> `pnpm test:e2e` proves nothing about that step — that command runs a dev server
> against a real database, differing on both axes.

# Other guards (run individually; all bundled into `pnpm lint`)
pnpm guard:breadcrumbs          # Breadcrumb coverage
pnpm guard:page-header          # PageHeader owns every page <h1>; no literal <h1> in the authenticated app
pnpm guard:tenant-scope         # tenantScope contract well-formedness
pnpm guard:legacy-roles         # Legacy-role vocabulary: quoted literals AND comment prose
pnpm guard:design-tokens        # Ban raw colors/arbitrary values (shrink-only baseline)
pnpm guard:page-padding         # Page gutter single-sourced in the shell; no per-page px / nested <main>
pnpm guard:page-template        # Every signed-in page is on PageLayout, redirect-only, exempt, or in a shrink-only baseline
pnpm guard:token-coverage       # Every referenced var(--*) must be defined
pnpm guard:class-resolution     # Every colour utility class in apps/web/src must emit CSS
pnpm guard:service-dead-exports # Unreferenced exported service functions (shrink-only baseline)
pnpm guard:route-gates          # Every exported API route VERB (web + admin) is gated or carries a `// route-gate:` claim
pnpm guard:route-table-imports  # ADR-003: no table imports anywhere in apps/web/src/app (routes AND pages); shrink-only per-symbol baseline
pnpm guard:authz-comments       # `// AUTHZ:` above every /unsafe import, and every service-role (supabase/admin) import outside apps/admin
pnpm guard:call-ceilings        # Shrink-only per-file counts of createUnscopedClient() calls and whole-table `.query(<table>)` reads
```

> **Design tokens (`guard:design-tokens`):** bans raw hex, raw Tailwind palette
> classes (`bg-blue-500`), arbitrary color/font/spacing values, and
> **slash-opacity on semantic tokens** (`bg-interactive/10`,
> `hover:bg-status-danger/90`) — the app's semantic colors are bare `var(--x)`
> with no `<alpha-value>`, so Tailwind emits ZERO CSS for the modifier and the
> color silently renders as nothing. Use a solid `-subtle`/`-bg`/`-hover`/`-border`
> token, or built-in `white`/`black` alpha (`bg-white/20`) for genuine
> translucency. Existing violations are frozen in
> `scripts/design-token-baseline.json` (shrink-only); new files must be clean;
> escape hatch `// design-tokens:exempt — <reason>`. Full rules in
> `.claude/rules/design.md`.

> **Class resolution (`guard:class-resolution`):** Tailwind does not error on a
> class it does not recognise — it emits **no rule**, and the element renders with
> no colour. `guard:design-tokens` cannot see this (it checks that RAW palette
> classes are gone, not that the replacement resolves), and `guard:token-coverage`
> cannot either (a class name never reaches a `var(--x)` if Tailwind drops it
> first). This guard compiles Tailwind via postcss against
> `apps/web/tailwind.config.ts` — **no `next build` needed**, ~0.7s — and asserts
> every colour utility referenced in `apps/web/src` emits CSS. Two shapes it
> catches: **shadcn orphans** (`bg-background`, `text-muted-foreground`,
> `border-input`, `ring-ring` — upstream assumes a `background`/`input`/`ring`
> vocabulary this repo never defined) and **semantic near-misses**, where the CSS
> VAR name is written as the CLASS name (the var is `--interactive-primary`; the
> class is `bg-interactive`). It checks the **base** utility with variants
> stripped, and deliberately ignores slash-opacity so that stays owned by
> `guard:design-tokens`. Tri-state exit: 0 clean / 1 violations / 2 could-not-check.
> Note a class emitting CSS still does not prove the control is *visible* — see
> `apps/web/__tests__/accessibility/switch-contrast.test.ts`.
>
> It scans **`apps/web/src` + `packages/ui/src`** — both roots the web config
> lists in `content`, so a packages/ui class that resolves to nothing renders as
> no style in web exactly like one written in apps/web. Admin's own guard
> (`guard:admin-semantic-css`) scans **both** roots too, since wave 1 (then as `verify-admin-semantic-css.cjs`; registered under this script name in wave 2) — it used to
> scan only `apps/admin/src`, which stopped covering most of what admin renders
> the moment twelve primitives moved into `packages/ui`. Extraction uses the
> **TypeScript parser**, not a regex over the raw text: a quote-delimited regex
> cannot tell a string from a REGEX LITERAL or from JSX TEXT, so `const re =
> /"/g` and `<p>Don't stop</p>` each swallow whatever follows on their line. It
> also flags class names **assembled at runtime** (`` `bg-status-${v}` ``,
> `cls.replace("text-", "bg-")`), which Tailwind's source-text scanner can never
> see — that is a separate failure from an undefined class, and `StatusDot` had
> both at once. The parser's own failure detector is self-tested before the scan
> is trusted, because `parseDiagnostics` is a TS internal.

> **Page padding (`guard:page-padding`):** the authenticated page gutter (horizontal
> `px`, vertical `py`, and centred max-width) is single-sourced in **one** place —
> `PageContainer` (`apps/web/src/components/layout/page-container.tsx`), rendered by
> the app shell around every authenticated route (`px-4 sm:px-6 py-5`,
> `max-w-[1600px]`, fluid). Pages render only their content and inherit that gutter. Use
> `PageBody` (`apps/web/src/components/shared/page-body.tsx`) as the content root —
> it standardises vertical rhythm (`space-y-6`) and offers narrower centred columns
> (`width="prose|form|content|reading|narrow"`) **without** horizontal padding.
> Pages must NOT re-add their own `px-*`/`py-*` at the root (double-pads the gutter)
> or render their own `<main>` (the shell owns the only `<main id="main-content">`).
> The guard scans `(authenticated)/**/page.tsx` for **horizontal** padding only
> (`px`/`pl`/`pr`/`p-<n>`, `verify-page-padding.ts:61`); a root `py-*` is a review
> rule, not an enforced one. Violations are frozen shrink-only in
> `scripts/page-padding-baseline.json` (currently empty); escape hatch
> `// page-padding:exempt — <reason>`. To retune app-wide padding, edit
> `PAGE_GUTTER_X` / `py-*` in `PageContainer` — one line, whole app.

> **Service dead exports (`guard:service-dead-exports`, SVC-07):** every
> top-level `export (async) function` name under `apps/web/src/lib/services/`
> (TypeScript parser; `.d.ts`, ambient `declare`, overloaded duplicates, and
> `*.test.*`/`*.spec.*`/`__tests__` files excluded) must be referenced — whole
> word, OUTSIDE comments — somewhere in the `git ls-files`-enumerated code
> corpus under `apps/`, `packages/`, `scripts/`. Test-file references count
> (covered ≠ dead); string-literal tokens also count (conservative: red only on
> evidence of death — which makes any quoted mention a de facto exemption, so
> audit a suspicious "drain" before ratcheting). Violations freeze shrink-only,
> per file and per NAME, in `scripts/service-dead-exports-baseline.json`
> (seeded at 11, corrected measurement 2026-09-24); ratchet down with
> `pnpm exec tsx scripts/verify-service-dead-exports.ts --write-baseline` in a
> reviewed commit — GROWING the ledger additionally requires `--force`. A
> **stale** entry (baselined but no longer dead) FAILS the guard, as a dead
> allowlist entry does in `guard:contracts`, so deleting a baselined export
> ratchets the baseline in the same PR. The
> default path for a violation is deleting the export (or un-exporting it).
> Enumeration, parse failures on either side, git failures and a missing scan
> root all refuse (exit 2) rather than scan a partial tree.

> The list above is representative, not exhaustive. See the root `package.json`
> `scripts` block for the full set (more `guard:*`, `seed:*`/`reset:demo`,
> `plan:verify:*`, `help:*`, and E2E variants).

**CI:** GitHub Actions is the merge authority. `.github/workflows/ci.yml` runs
lint, typecheck, unit tests, the no-mock guard, migration ordering, the production
build, production-safe E2E smoke tests, and the performance budget on every PR to
`main` and every non-inert push to `main`. Its job names — `Lint`, `Typecheck`,
`Unit Tests`, `no-mock-guard`, `migration-ordering`, `perf-check`, and `Build` —
are the required branch-protection contexts — and the ONLY ones (measured
2026-09-28 via the `branches/main` API). Integration Tests, E2E and Branch
Freshness Guard are separate workflows and are **not** required to merge;
Integration Tests gates the production deploy instead. Enforcement is
`non_admins`, so an admin merge bypasses even the seven. The separate
Scoped DB Access workflow was deleted (INF-04): it re-ran `guard:db-access`,
which the required `Lint` job already runs on every path it triggered on.

> **Both gaps are left open ON PURPOSE (decided 2026-09-28) — do not "fix" them
> without meeting a trigger.** Measured over 100 pushes to `main` each: the one
> red CI run (#907) and the one red integration run (#1186, the ECR rate-limit
> outage) both came from PRs that were **green** when merged — the admin bypass
> has never let a red PR in, and requiring `integration-tests` would have caught
> neither. What the bypass actually carries is **docs-only PRs**: `ci.yml` and
> `integration-tests.yml` `paths-ignore` `docs/**`, `*.md` and `.claude/**`, so
> such a PR gets no required check at all (#1192) and merges only as admin.
> Turning on "Do not allow bypassing" today would make every docs-only PR
> unmergeable.
>
> - **Enforce on admins** when a PR merges with a required check red on its
>   head, or a second person gets write access. **First** make docs-only PRs
>   report: move the inert-path skip into `ci.yml` as a job-level `changes`
>   decision so every required job still reports. **Never** add a stub workflow
>   that reports the same check names — on a mixed PR its green would satisfy a
>   required check whose real run failed.
> - **Require `integration-tests`** when a code defect reaches `main` that the
>   PR's own integration run flagged; same docs-only precondition.
> - Until then: merge through the API only after reading the head's check runs
>   (and pass `expectedHeadSha`); in the UI, never tick "Merge without waiting
>   for requirements to be met".

`localci` is optional local feedback only. It may still run a fast pre-push gate
and detached suite, but neither result authorizes a merge and neither may be a
required GitHub status. A developer's shell, credentials, or machine availability
must not determine whether a PR can merge.

Deploys trigger from a successful CI run on `main`, not directly from the push.
`deploy.yml` checks out the CI run's exact `head_sha`, preventing a queued
deployment from accidentally building a later `main` commit. Its automatic path
still waits for Integration Tests on that same SHA; `workflow_dispatch` remains
the deliberate manual re-deploy escape hatch.

Unit tests are split into two vitest projects — `node` (~505 files) and `jsdom`
(~285) — because constructing a JSDOM per file dominated the job. See
`apps/web/vitest.shared.ts` for the partition rules before adding test files.

## Environment Setup

Env vars stored in root `.env.local`. Run `./scripts/setup.sh` after cloning (creates symlink to `apps/web/.env.local`). Node 24 (`.nvmrc`), the same major Vercel runs: root `engines.node` pins Vercel to it and every workflow reads `.nvmrc`, so change the two together. Turbo orchestrates build/dev/lint.

## Demo Data

Three seeded communities (`pnpm seed:demo`):
- **Sunset Condos** (`sunset-condos`) — Miami (condo_718)
- **Palm Shores HOA** (`palm-shores-hoa`) — Fort Lauderdale (hoa_720)
- **Sunset Ridge Apartments** (`sunset-ridge-apartments`) — Tampa (apartment)

## Rules & Detailed Guidance

Domain-specific rules are in `.claude/rules/` and load automatically when relevant:
- `tenant-isolation.md` — Scoped DB access, schema conventions, CI guard
- `migration-safety.md` — Migration numbering, journal drift, creation checklist
- `florida-compliance.md` — Statutes, timing rules, compliance engine
- `api-patterns.md` — Route structure, required patterns, route contracts (`runRoute`), tenant scoping, pagination, middleware, route catalog
- `agent-testing.md` — How to authenticate as demo users for testing
- `design.md` — UI/UX design system rules, component patterns, accessibility, quality gate
- `verification.md` — Revert-checks, why an exit code is not evidence, running one test file, guard shape

## Documentation

- `DESIGN.md` — Comprehensive UI/UX design system reference (tokens, components, UX patterns, accessibility)
- `AGENTS.md` — Agent safety guide: tenant isolation, migration gotchas, CI gates
- `docs/00-DEMO-PLATFORM-TECH-SPEC.md` — Full technical specification
- `docs/adr/` — Architecture Decision Records
- `docs/audits/` — Gate verification evidence
- `docs/design-system/` — Design system documentation, docs only (V2 spec README, DESIGN_LAWS, public-site block specs, layout templates, custom CSS overrides); implementations live in the canonical code paths listed in its README
