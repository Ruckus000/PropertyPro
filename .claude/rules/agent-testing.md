<important if="testing authenticated features, using preview tools, or verifying UI">

# Agent Testing

**DO NOT read `.env.local` or try to extract credentials.** Start the local
agent sandbox and use its printed `/dev/agent-login` endpoint instead.

**Integration tests: use the LOCAL DB runner, never prod.** `.env.local`'s
`DATABASE_URL` points at **production**, so running the integration suite via
`scripts/with-env-local.sh` seeds/mutates prod (this is how test communities
leaked). Instead run `pnpm test:integration:local` (or `pnpm db:test-local:setup`
/ `:reset`) — it uses a disposable localhost Postgres mirroring CI. See
[integration README](../../apps/web/__tests__/integration/README.md).

## How to Log In as a Demo User

The dev server exposes `/dev/agent-login?as=<role>` which authenticates the browser session as a demo user without needing any passwords or env vars.

**Step 1** — Start the safe, per-worktree dev server:
```
pnpm agent:live:web
```

**Step 2** — Navigate to the agent-login endpoint:
```
preview_eval: window.location.href = '/dev/agent-login?as=owner'
```

The sandbox never sources `.env.local`; it starts local Supabase Auth, Storage,
and Postgres, then migrates and seeds the demo personas. `pnpm agent:env:reset`
returns only this worktree to a clean baseline.

**Publishing a document (PDF)** needs a browser the host can run. The bundled
Chromium is Linux x64 only, so on macOS `agent:live:web` uses installed
Chrome/Chromium or a shell-exported `PUPPETEER_EXECUTABLE_PATH` (it prints which,
or warns). A slim Linux container needs `libnss3`. A sandbox publish never
verifies Vercel: after a Chromium or puppeteer bump, the evidence is a real
publish on the deployed SHA (a `documents` row with `source_type = 'authored'`
plus its Storage object), not this sandbox.

## When the sandbox will not start, or the editor hangs

Diagnosed 2026-09-30. Check these in order before touching app code:

1. **Docker VM memory.** Every worktree sandbox is a full Supabase stack, and
   stacks from other worktrees, other agents (Codex) and other projects share one
   Docker Desktop VM (about 8 GB by default). When that VM swaps, three different
   symptoms follow:
   - a new stack's containers are OOM-killed while starting ("Killed", then
     `LegacyHealthCheckTimeoutError`);
   - Docker's embedded DNS times out, so Kong logs `DNS resolution failed`, every
     `/auth/v1/user` call hangs, and every authenticated route hangs or answers
     401 after about 28 seconds;
   - the app's Postgres connects time out (`CONNECT_TIMEOUT 127.0.0.1:<port>`).

   Measure it: `docker exec <any container> cat /proc/pressure/memory`. A `full`
   value well above zero means the VM is thrashing. Fix it by stopping stacks
   nobody is using (`supabase stop` keeps their data) or by raising Docker
   Desktop's memory. `agent-env.sh` already disables analytics and Vector (about
   800 MiB per stack).
2. **Node version.** Use the `.nvmrc` major (`nvm use`). Under another major,
   pnpm prints `WARN Unsupported engine` on stdout. The script now filters that
   out, but it is still the wrong runtime.

## Disposable Fixture Login

Create a fixture when a seeded persona cannot express the scenario. The CLI
requires `@agent.local` emails and `agent-` community slugs, then prints a
password-free login URL:

```
pnpm agent:fixture:community -- --slug agent-review --name "Review HOA" --type hoa_720 --root-email root@agent.local --root-name "Root Agent"
pnpm agent:fixture:user -- --community agent-review --email reviewer@agent.local --name "Reviewer Agent" --role resident --owner
preview_eval: window.location.href = '/dev/agent-login?email=reviewer@agent.local'
```

Fixtures are local-only and immutable: use a new `@agent.local` email or reset
the sandbox after a fixture already exists. Do not create platform-admin
fixtures; use the existing admin dev login route when testing the admin app.

**Step 3** — Verify the login worked:
```
preview_snapshot()
```

## Available Roles

> **The community you land in is NOT a property of the role.** With no
> `?communityId=`, the route picks `communities[0]` from
> `findUserCommunitiesUnscoped`, which ends in `.orderBy(communities.name)` — so
> a multi-community demo user lands in whichever of their communities sorts
> **first alphabetically**. Today that is *Palm Shores HOA*, which is seeded on
> **Essentials**, where Payments / Violations / Board / Operations are all
> plan-gated and render "Upgrade now". This silently changes whenever a seed
> community is added or renamed.
>
> An earlier version of this table listed "Sunset Condos" for six roles. That
> was wrong for four of them. The column below is measured against
> `pnpm seed:demo` on 2026-08-05 and re-checked against `ROLE_EMAIL_MAP` on 2026-09-09 —
> treat it as a snapshot, not a guarantee. The two `root_*` rows were added in #919 on
> 2026-08-07 and this table did not catch up until 2026-09-09; if `?as=` rejects a value
> listed here, read `apps/web/src/app/dev/agent-login/route.ts` rather than this file.

| `?as=` value | Role | Member of | Lands in **without** a pin |
|---|---|---|---|
| `owner` | Unit Owner | Palm Shores, Sunset Condos | **Palm Shores HOA** (Essentials) |
| `tenant` | Tenant/Renter | Sunset Condos | Sunset Condos |
| `board_president` | Board President | Palm Shores, Sunset Condos | **Palm Shores HOA** (Essentials) |
| `board_member` | Unit Owner + Board Member seat (resident) | Sunset Condos | Sunset Condos |
| `cam` | Community Assoc. Manager | Palm Shores, Sunset Condos | **Palm Shores HOA** (Essentials) |
| `pm_admin` | PM Company Admin | all three | `/pm/dashboard/communities` (PM tier — no community pin) |
| `founding_admin` | Root Manager | Palm Shores | Palm Shores HOA (Essentials) |
| `site_manager` | Site Manager | Sunset Ridge Apartments | Sunset Ridge Apartments |
| `root_sunset` | Root Manager | Sunset Condos | Sunset Condos (Professional) |
| `root_sunsetridge` | Root Manager | Sunset Ridge Apartments | Sunset Ridge Apartments (Operations Plus) |
| `apt_tenant` | Tenant (lease and unit 101) | Sunset Ridge Apartments | Sunset Ridge Apartments (added 2026-12-21) |

Seeded plans: Sunset Condos = `professional`, Palm Shores HOA = `essentials`,
Sunset Ridge Apartments = `operations_plus`.

### Pinning a community (do this whenever the surface is plan-gated)

Append `&communityId=<id>` to the endpoint:

```
preview_eval: window.location.href = '/dev/agent-login?as=board_president&communityId=1'
```

In Playwright, use the shared helper's `communitySlug` option rather than a raw
id — it resolves the slug from the login payload and **throws** if the slug is
not one of the user's communities:

```ts
import { loginAs } from './helpers/dev-login';
await loginAs(page, 'board_president', { communitySlug: 'sunset-condos' });
```

## Switching Roles

Navigate to the endpoint again with a different role:
```
preview_eval: window.location.href = '/dev/agent-login?as=cam'
```

## Making Authenticated API Calls

After logging in, session cookies are set. Use `fetch()` in the preview browser:
```javascript
preview_eval: fetch('/api/v1/documents').then(r => r.json()).then(d => JSON.stringify(d, null, 2))
```

## JSON Mode

Add `Accept: application/json` header for a JSON response instead of a redirect:
```javascript
preview_eval: fetch('/dev/agent-login?as=owner', { headers: { 'Accept': 'application/json' } }).then(r => r.json())
// Returns: { ok: true, user: {...}, community: {...}, portal: "..." }
```

</important>

## Testing on production (internal testing demo)

`/dev/agent-login` exists only in development. On the live site, sign in through
an **internal testing demo**: a demo community with synthetic data and one
password-free login per role. Agents may not type production passwords, so this
is the way to test signed-in features on production.

**Making one (the owner does this; the admin console needs TOTP):** admin console
→ Demos → New demo → Optional → tick **Internal testing demo**. It is open for a
year (`TESTING_DEMO_TRIAL_DURATION_MS`, `apps/admin/src/app/api/admin/demos/route.ts`).
Make one per community type you need to test. Retire it with the demo's Delete
button, which bans every login it has.

The `propertypro-ops` MCP can also create, list and retire testing demos with
`testing_demo_create` / `testing_demo_list` / `testing_demo_delete` (agent API, no
TOTP). `testing_demo_delete` refuses prospect demos, so it can only retire one made
for testing.

**Using it:** open the demo's link (`/demo/<slug>`, as the admin console's demo
list shows it) in the browser pane.
Under **Testing roles**, a button signs in as each role (`DEMO_TEST_PERSONAS`,
`packages/shared/src/demo/test-personas.ts`):

| Button | Stored role | Condo / HOA | Apartment |
|---|---|---|---|
| Root Manager | `root_manager` | yes | yes |
| Property Manager | `property_manager` | yes | yes |
| Board President (owner) | `resident`, owner, `board_president` seat | yes | no |
| Board Member (owner) | `resident`, owner, `board_member` seat | yes | no |
| Tenant | `resident`, not owner | yes (no unit) | yes (with lease and unit) |

The two prospect buttons stay above them: **Board Member** is a property manager
with a board seat, and **Resident** is an owner that lands on `/mobile`. To switch
role, go back to the demo link and pick another button.

**What to know before acting there:**
- **The link is the credential.** Anyone holding it can sign in as the root
  manager of that demo. Never put a slug in the repo, a PR, an issue or a
  commit: the GitHub repo is public.
- **The data is synthetic, but the site is production.** Emails a manager sends
  to the demo's own logins go nowhere (no MX for `*.getpropertypro.com`), but an
  invite or message to a real address is delivered. Stripe is in **live** mode:
  never complete a checkout. The test root manager can open one from Billing
  (`/api/v1/subscribe` has no demo check), and can request the demo community's
  deletion.
- **A testing demo never converts to a paying customer.** The demo upgrade page,
  its checkout route and the admin console's Convert all refuse it, because its
  test root manager holds the community's one root seat and the customer would
  get none.
- A condo or HOA test tenant has no unit, because only apartment demos seed
  leases. Unit-scoped tenant features show their no-unit state there.
- Native `window.confirm()` is auto-cancelled in the browser pane, so a delete
  behind one silently does nothing.
- Demo communities have no plan set, and the plan guard lets an empty plan
  through, so every feature is available and no plan gate can be tested there.
