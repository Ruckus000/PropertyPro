# Agent ops API and MCP — design

Date: 2026-12-11. Status: draft for owner approval.

## Intent

The owner wants Claude to handle a short list of platform-operator tasks on
**production** without the owner signing in to the admin console each time:

1. Set up and clear test accounts (internal testing demos).
2. Check client site status.
3. Check platform status.
4. Check and manage the PropertyPro support email (the support@ inbox).
5. Upgrade a community's plan, with the owner's approval each time. No card
   details are ever handled.

Today every one of these needs a console session, which needs a password and a
TOTP code (`requirePlatformAdmin`, aal2). Claude may not type production
passwords, and console sessions do not survive deploys. So these tasks always
wait on the owner.

## Goals

- Claude can do exactly the five tasks above from a Claude Code session, with
  no console sign-in.
- Every action runs the **same server code** the console runs, so behaviour,
  validation and safety checks (Stripe mode assertion, idempotency, inbound-HTML
  sanitising, threading) are not duplicated.
- Every write is recorded in `platform_admin_audit_log` under a named platform
  admin, marked as done through the agent API.
- The owner can switch the whole thing off with one environment variable.

## Non-goals

- The rest of the console: platform-admin grants, support access (acting as a
  customer), deletion requests, refunds, cancel, pause, coupons, trial
  extension, leads, tickets, onboarding, site templates, prospect demos.
- A general "admin API". New tools are added one at a time, by a reviewed diff.
- Any UI. The owner keeps using the console as before.
- Remote or cloud agents. The key lives on the owner's Mac only.

## Anti-goals (a failure even if it works)

- A key that can do anything a console session can.
- Claude able to charge a customer without the owner having seen the amount.
- Customer-written text (inbox messages) able to steer a write.
- The key, or any demo link, landing in the repo. **The GitHub repo is public.**
- A second copy of a console action's logic that drifts from the first.

## Constraints

- **Claude's own rules:** sending an email or changing what a customer is
  charged needs the owner's yes in chat for that specific action. Claude never
  enters card details, and never creates or handles the key itself.
- **Admin middleware** (`apps/admin/src/middleware.ts`) requires a session on
  every route except a fixed list of public paths and the `/api/admin/internal/`
  cron prefix. That prefix is safe only because every route under it calls
  `requireCronSecret` and `pnpm guard:internal-cron-auth` fails the build if one
  stops. The new prefix must follow the same pattern.
- **`pnpm guard:route-gates`** requires every exported verb in
  `apps/admin/src/app/api` to call a helper in `ADMIN_GATE_HELPERS`
  (`scripts/verify-route-gates.ts`) or carry a reviewed `// route-gate:` claim.
- **Deploys** go only through `deploy.yml` from `main`. A Vercel environment
  variable change takes effect only on the next deploy, so revoking or rotating
  the key means changing the variable and then redeploying (`workflow_dispatch`).
- **Stripe is live** in production. `changePlan`
  (`apps/admin/src/lib/server/billing-actions.ts`) bills the proration
  immediately (`proration_behavior: 'always_invoice'`) and needs an existing
  subscription. Nothing today previews the amount.
- **Prerequisite:** the internal testing demo work (branch
  `dev/production-demo-accounts-f24498`) must be merged first. The test-account
  tools build on it, and its versions of the demo routes and their tests are the
  baseline for the extractions below.
- **What "testing demo" means in data.** There is no column. A demo is a testing
  demo when users exist with the emails `allDemoTestPersonaEmails(slug)`
  (`packages/shared/src/demo/test-personas.ts`), i.e. `demo-<key>@<slug>.getpropertypro.com`.
  The admin helper `findDemoTestPersonaUserIds(slug)`
  (`apps/admin/src/lib/db/demo-queries.ts`) is the test; it is already what
  refuses conversion of a testing demo. List and delete use the same test.

## Approaches considered

1. **Agent API on the admin app, plus a local MCP** (chosen by the owner).
   Routes under `/api/admin/agent/` call the existing server functions and are
   unlocked by a dedicated bearer key instead of a session. A small stdio MCP on
   the owner's Mac holds the key and exposes the tools. The production secrets
   (service role, live Stripe key, Resend key) stay in Vercel.
2. **Local MCP that runs the admin server code directly.** No new endpoint, but
   the Mac would need the service-role key and the live Stripe secret, and the
   admin code depends on Next-only modules (`next/headers`, `server-only`) that
   do not run outside the app. Rejected: fragile, and puts the live Stripe key
   on a laptop.
3. **Owner signs in once in Claude's browser pane, Claude drives the console.**
   Rejected: the owner asked not to sign in, and sessions expire every deploy.

## Design

### The key

- The owner generates it (`openssl rand -hex 32`), stores it in the macOS
  Keychain, and sets **only its SHA-256** on the admin Vercel project as
  `AGENT_API_KEY_SHA256`. It is server-only and never inlined into a client
  bundle, so Vercel's default Sensitive type is fine (unlike the
  `NEXT_PUBLIC_*` variables in `CLAUDE.md`). Claude never sees the key.
- `AGENT_API_ACTOR_USER_ID` names the platform admin the agent acts for (the
  owner). Every request re-checks that this user still has a
  `platform_admin_users` row; if not, every agent route refuses.
- Either variable unset → every agent route answers 503 `AGENT_API_DISABLED`.
  That is the kill switch.

### `requireAgentKey()` (new, `apps/admin/src/lib/auth/agent-key.ts`)

- Reads `Authorization: Bearer <key>`, hashes it, compares to
  `AGENT_API_KEY_SHA256` with `timingSafeEqual`. Fails closed.
- Loads the actor's `platform_admin_users` row and returns
  `{ id, email, via: 'agent_api' }`, shaped like `PlatformAdminUser` so it can
  be passed straight to `logAdminAction` as `admin`.
- Added to `ADMIN_GATE_HELPERS` in `scripts/verify-route-gates.ts`.
- A wrong key is answered 401 and reported to Sentry as a message (no key
  material), so guessing shows up on the Health board. The key is 256 bits, so
  guessing is not a practical attack; the report is for noticing a leak or a
  misconfigured client.

### Middleware

- New exact prefix `/api/admin/agent/` passes the session gate, like
  `/api/admin/internal/`. Same comment discipline: the trailing slash matters,
  and safety comes from the guard below, not from the middleware.
- The general API rate limit still applies.

### Guard

Extend `scripts/verify-internal-cron-auth.ts` (or add
`guard:agent-auth`, builder's choice) so every `route.ts` under
`apps/admin/src/app/api/admin/agent/` must call `requireAgentKey` in every
exported verb. Tri-state exit, non-zero population, verified three ways
(`.claude/rules/verification.md`).

### One implementation per action

Where a console route holds its logic inline, move that logic into a function
that takes the actor, and have both the console route and the agent route call
it. The console route's behaviour, responses and tests must not change.

| Task | Shared function | Today lives in |
|---|---|---|
| Create testing demo | `createDemo(actor, input)` | `api/admin/demos/route.ts` POST |
| Retire testing demo | `retireDemo(actor, demoId)` | `api/admin/demos/[id]/route.ts` DELETE |
| Send inbox reply | `sendInboxReply(actor, threadId, body)` | `api/admin/inbox/[threadId]/reply/route.ts` |
| Inbox status / note | existing route logic, same treatment | `api/admin/inbox/[threadId]/{status,notes}` |
| Change plan | `changePlan` + `logAdminAction`, as `billingActionRoute` does | already shared |
| Client status | `getClientsData()` | already shared |
| Platform status | `getHealthReport()` | already shared |
| Inbox read | `getInboxThreads`, `getThreadDetail`, `getInboxOverview` | already shared |

### Agent routes and MCP tools

All JSON, all under `/api/admin/agent/`. Each MCP tool maps to one route.

| MCP tool | Route | Writes? |
|---|---|---|
| `testing_demo_create` (type, name) | `POST testing-demos` | yes. Always `forTesting: true`. Returns slug, link, roles |
| `testing_demo_list` | `GET testing-demos` | no. Only demos that have test-persona logins |
| `testing_demo_delete` (id) | `DELETE testing-demos/[id]` | yes. Refuses a demo with no test-persona logins, so a prospect demo cannot be retired this way |
| `client_status` (optional id or slug) | `GET clients` | no |
| `platform_status` | `GET health` | no |
| `inbox_list` (status filter) | `GET inbox` | no |
| `inbox_read` (thread id) | `GET inbox/[threadId]` | no |
| `inbox_reply` (thread id, body) | `POST inbox/[threadId]/reply` | yes, sends email |
| `inbox_set_status` / `inbox_add_note` | `POST inbox/[threadId]/{status,notes}` | yes, internal only |
| `plan_change_preview` (community, plan) | `POST billing/plan-change/preview` | no |
| `plan_change` (community, plan, previewToken) | `POST billing/plan-change` | yes, charges the card on file |

### Plan change: preview, then confirm

- **Preview** reads the subscription, resolves the target price exactly as
  `changePlan` does, and asks Stripe for the proration it would invoice now
  (upcoming-invoice preview for the same item and price; the builder confirms
  the exact call against the pinned Stripe API version). It returns: community
  name, current plan, new plan, interval, the amount due now, the new recurring
  amount, and a `previewToken`.
- The token is an HMAC over community id, subscription id, target price id,
  amount due, and an expiry of 15 minutes. Its key is `AGENT_API_KEY_SHA256`,
  so no new secret is needed and rotating the agent key also voids old tokens.
- Replaying a token inside its window cannot charge twice: `changePlan`'s
  Stripe idempotency key (`admin:change-plan:<sub>:<price>`, no time window)
  returns the first result for 24 hours. Confirm also refuses when the
  subscription is already on the target price.
- Both preview and confirm call `assertStripeActionMode()` first, so neither
  runs against the wrong Stripe mode.
- **Confirm** requires a valid, unexpired token that matches the request, then
  calls `changePlan` and writes `subscription_plan_changed` to the audit log
  with the preview amount in metadata. The agent route writes that entry itself;
  it does not go through `billingActionRoute` (which holds the console's session
  check), so there is exactly one audit entry per change.
- So the server, not only Claude's discipline, guarantees a plan change was
  preceded by a preview. Claude shows the owner the preview's community, plans
  and amount, and calls confirm only on the owner's yes.
- Only communities with an existing subscription can be changed (that is what
  `changePlan` supports). Others return a clear error. Moving a community with
  no subscription onto a plan is out of scope.

### Inbox and untrusted text

- `inbox_read` returns message bodies as data, already sanitised for display.
  The MCP labels them as customer-written text in its tool description and
  result.
- Claude drafts a reply in chat, the owner says yes to that message, then
  Claude calls `inbox_reply`. Nothing in a message body can trigger a write.

### Audit

- Every agent write calls `logAdminAction` with the actor and
  `metadata.via = 'agent_api'`.
- Creating a demo has no audit action today; add `demo_created` to
  `AdminAuditAction` (the table's `action` column has no CHECK).
- Reads are not audited (the console's reads are not either).

### The MCP

- Lives in the repo at `packages/agent-mcp/` (a workspace package; the workspace
  only covers `apps/*` and `packages/*`), stdio, built on the official MCP
  TypeScript SDK. No secrets in the repo.
- Reads the key from the Keychain at the first tool call, once per process
  (`security find-generic-password -s propertypro-agent-api -w`; the item is
  created with `-T ""`, so each read prompts). The base URL comes from
  `AGENT_API_BASE_URL`, which is required and must be https (loopback excepted);
  there is no default, so no admin origin is committed to the public repo.
- Registered in the owner's **user-level** Claude Code config, not the repo's
  `.mcp.json`, so the public repo carries no machine-specific setup. A README in
  the package gives the exact commands, for the owner to run.
- Thin: it validates arguments, calls the route, and returns the JSON. No
  business logic.

### Documentation

- `.claude/rules/agent-testing.md` and a new short section in `CLAUDE.md`
  (admin console block) name the agent API, its tool list, the kill switch and
  the two env vars.
- Project memory records that it exists and the approval rules for
  `inbox_reply` and `plan_change`.

## Decided by the owner

- Approach 1: agent API on the admin app plus a local MCP, chosen after being
  told that the key is a second way into these tools that skips TOTP. That is an
  accepted risk, limited by the fixed tool list.
- Scope: the five tasks above. Plan upgrades only with the owner's approval; no
  card details ever handled.

## Calls made by Claude (owner may override)

- Bearer key held hashed on the server, in the Keychain locally; one key, fixed
  tool list, no per-tool scopes.
- The preview token, so a charge cannot happen without a preview.
- Testing-demo delete refuses prospect demos.
- Inbox notes and status are included under "managing" email.
- Owner-run setup: generating the key and setting the Vercel variables.

## Left to the builder

- Response shapes stay plain JSON. Inputs are validated with Zod on the routes
  and in the MCP; the MCP has no response contracts beyond what its tests use.
- Exact route file names and response shapes, as long as they follow the table.
- Whether the guard is a new script or an extension of
  `verify-internal-cron-auth.ts`.
- The exact Stripe preview call, checked against the pinned API version.
- Workspace and build wiring for `tools/agent-mcp`, and its tests.
- How the console routes and the new shared functions are split, as long as the
  console routes' tests pass unchanged.
