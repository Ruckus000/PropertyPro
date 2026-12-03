# Deployment Runbook — PropertyPro Florida

**Last Updated:** 2026-12-02 — §3: production secrets in the `Production` GitHub environment.
2026-12-01 — §2, §4 and §4.1: no Vercel previews, variables in Production only.
Before that, 2026-09-09 — §6 rewritten, plus the environment table, §4.2's opening
line, §7.1 and the *Subdomain Not Resolving* steps. Dated correction notes are inline.
**Phase:** P4-60

---

## 1. Architecture Overview

```
GitHub (main) ──push──► GitHub Actions CI ──pass──► Vercel Deploy (Production)
                            │                              │
                            ├─ lint                        ├─ getpropertypro.com
                            ├─ typecheck                   ├─ *.getpropertypro.com (wildcard)
                            ├─ test                        └─ SSL via Let's Encrypt
                            └─ build
                                                     Supabase (Managed Postgres)
PR branch ──push──► GitHub Actions CI only (no Vercel deployment)
```

## 2. Environments

| Environment | URL | Branch | Auto-deploy |
|-------------|-----|--------|-------------|
| Production | `getpropertypro.com` | `main` | Yes (via `deploy.yml` on push to `main`, gated on Integration Tests — a `workflow_dispatch` run skips that gate; see §6.2) |
| Preview | None | PR branches | No: `git.deploymentEnabled` is `false` in both `vercel.json` files. Review a branch in the local agent sandbox (`pnpm agent:live:web`) |
| Local dev | `localhost:3000` | Any | N/A |

## 3. Required GitHub Secrets

Production secrets live in the GitHub environment **`Production`**, which only
`main` may use (Settings > Environments > Production > Deployment branches and
tags). A job reads them only if it names the environment, so every job that
reads one carries `environment: production`; jobs that are not deployments add
`deployment: false`. `scripts/__tests__/production-secrets-environment.test.ts`
fails if a job reads one without it. Add or replace a value with
`gh secret set <NAME> --env Production --repo Ruckus000/PropertyPro`, which asks
for it without echoing. Deploy, Production Health and Nightly Demo Reset
therefore run only from `main`: a manual run from another branch is refused, so
an edit to one of these jobs is first exercised after it merges.

### Production environment secrets

| Secret | Read by | Where to get it |
|--------|---------|-----------------|
| `VERCEL_TOKEN` | `deploy.yml` (both deploy jobs) | Vercel > Account Settings > Tokens: scoped to the team, with an expiry date. Deploys stop when it expires |
| `SCHEMA_CHECK_DATABASE_URL` | `deploy.yml` `schema`. **Required by every deploy**: unset, every deploy is refused | §3.1 |
| `READINESS_CHECK_SECRET` | `production-health.yml` | Same value as the Vercel variable of the same name |
| `DATABASE_URL` | `reset-demo.yml` | Same value as the web project's Vercel variable |
| `SUPABASE_SERVICE_ROLE_KEY` | `reset-demo.yml` | Same value as the web project's Vercel variable |
| `DEMO_DEFAULT_PASSWORD` | `reset-demo.yml` | Same value as the web project's Vercel variable |

### Repository secrets

Identifiers and public values, which any workflow may read.

| Secret | Read by | Where to get it |
|--------|---------|-----------------|
| `VERCEL_ORG_ID` | `deploy.yml` | `.vercel/project.json` after `vercel link` |
| `VERCEL_PROJECT_ID` | `deploy.yml` (web) | `.vercel/project.json` after `vercel link` |
| `VERCEL_PROJECT_ID_ADMIN` | `deploy.yml` (admin) | Vercel > `property-pro-admin` > Settings > General (Project ID) |
| `NEXT_PUBLIC_SUPABASE_URL` | `reset-demo.yml` | Supabase Dashboard > Project Settings > API |

`stripe-e2e.yml` also reads `STRIPE_SECRET_KEY` and `STRIPE_PUBLISHABLE_KEY`
(test mode only) as repository secrets. They are not set today; see that file.

### 3.1 `SCHEMA_CHECK_DATABASE_URL`

Before building, Deploy compares the commit's Drizzle schema with production's
`pg_catalog` and refuses if the code declares a table, column or enum value
production lacks. The failure names the migration to apply. That is the check
that would have stopped the 2026-10-29 outage (#1416 shipped before `0095`).
See `scripts/verify-prod-schema.ts`.

It reads only `pg_catalog`, which every role can read, so it connects as a role
with **no** table or schema grants. Create it once in the Supabase SQL editor,
with a password you generate (`openssl rand -hex 24`):

```sql
create role schema_check login password '<generated>'
  nosuperuser nocreatedb nocreaterole noinherit;
alter role schema_check set default_transaction_read_only = on;
alter role schema_check set statement_timeout = '15s';
```

Then add it as a `Production` environment secret (the `schema` job names that
environment) as the **Session pooler** string from the dashboard's
Connect panel, with the user swapped for `schema_check.<project-ref>` and that
password.

Check it before relying on it: `DATABASE_URL='<that string>' pnpm db:schema:verify`
should print `declared: … tables` and exit 0. A known-held gap (today
`0062_secret_ballot`'s `selection_digest`) prints as `allowed:` and is listed in
`KNOWN_MISSING` in the script.

If the check itself is broken (secret rotated, pooler down), a manual
**Run workflow** with `skip_schema_check` ticked deploys without it, with a
warning on the run.

### Repository Variables

| Variable | Description | Value |
|----------|-------------|-------|
| `INTEGRATION_TESTS_ENABLED` | Enable CI integration tests | `true` or `false` |

## 4. Required Vercel Environment Variables

Configure in Vercel Dashboard > Project > Settings > Environment Variables.

Set every variable for **Production** only. Nothing deploys to Preview, and local work uses the
agent sandbox or `.env.local`, so a server secret belongs to no other environment. Change an
existing variable's environments in the dashboard (untick them): `vercel env rm <name> preview`
removes the whole record when it covers more than one environment.

| Variable | Scope | Description |
|----------|-------|-------------|
| `NEXT_PUBLIC_SUPABASE_URL` | All | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | All | Supabase anon/public key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only | Supabase service role key |
| `DEMO_TOKEN_ENCRYPTION_KEY_HEX` | Server only | AES-256-GCM key used to decrypt `demo_instances.auth_token_secret` |
| `DATABASE_URL` | Server only | Pooled connection string (port 6543) |
| `DIRECT_URL` | Server only | Direct connection string (port 5432, migrations only) |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | All | Stripe publishable key. **Inlined into the client bundle at build time** — changing it requires a redeploy, not just an env update. Must be the same account+mode as `STRIPE_SECRET_KEY`. |
| `STRIPE_SECRET_KEY` | Server only — **both apps** | Stripe secret key. Its `sk_live_`/`sk_test_` prefix is what the app treats as this deployment's Stripe mode. Needed on `property-pro-admin` as well as `property-pro-web`: `apps/admin/src/lib/stripe.ts` uses it for the demo→customer conversion route. A cutover that updates only web leaves that route minting test-mode subscriptions. |
| `STRIPE_WEBHOOK_SECRET` | Server only | Stripe webhook signing secret. Endpoint-specific: a mode change means a *different* endpoint and therefore a different secret. |
| `STRIPE_CONNECT_WEBHOOK_SECRET` | Server only, web | Signing secret of the **Connect** webhook endpoint (same URL, "Events on connected accounts"). Resident payments, refunds and disputes arrive only there; without it none of them is credited. Optional while no community has `assessmentPaymentsEnabled`. Mode-specific like the one above. Setup: [the cutover runbook](runbooks/stripe-live-cutover.md) §3. |
| `RESEND_API_KEY` | **Both apps, server only** | Resend email API key. The admin console needs it too, since the support-inbox reply route sends from there. **Without it on `property-pro-admin`, every reply reports "Sent" and goes nowhere** — `sendEmail` resolves with a `test_N` id in that mode. The reply route surfaces this as `delivered: false`, which is the only signal, because the readiness probe lives on the web app.
| `RESEND_FROM` | Server only, **web** | The `From:` on every sender except the admin support-inbox reply, which passes an explicit `support@`/`privacy@`/`contact@` — `apps/admin/src/app/api/admin/inbox/[threadId]/reply/route.ts` is the only `sendEmail` call site outside `apps/web`. Set in production to `PropertyPro <noreply@getpropertypro.com>`, which merely restates the hardcoded default at `packages/email/src/send.ts:6`; not set on `property-pro-admin`, correctly. **It is listed here because it is a DMARC trap, not because it needs configuring.** DKIM is published on the APEX only (`resend._domainkey`), so pointing this at a subdomain address — `@mail.` or `@send.getpropertypro.com` — would make every one of those senders fail alignment and be **rejected outright** by `sp=reject` — hard bounce since 2026-09-22, where the same mistake was merely quarantined before that — with nothing in CI or the repo to flag it. Keep it on the apex or unset. See `.env.example` section 3, which already carries the commented default. |
| `INBOUND_EMAIL_WEBHOOK_SECRET` | Server only, web | **Required** (min 32). HMAC for the inbound support-mail webhook. Fails **closed** — unlike §4.2's secrets, which fail silently. See `.env.example` section 14, and [the rotation runbook](runbooks/inbound-webhook-key-rotation.md). Must match Forward Email's "Webhook Signature Payload Verification Key". |
| `NEXT_PUBLIC_SENTRY_DSN` | All | Sentry client DSN |
| `SENTRY_DSN` | Server only | Sentry server DSN |
| `SENTRY_AUTH_TOKEN` | Build only | Source map upload token. Reaches the build only because `turbo.json` declares it (`guard:sentry-instrumentation`). A rejected token does not fail the build: the deploy run's "Report source map upload" step warns instead. |
| `SENTRY_ORG` | Build only | Sentry organization slug |
| `SENTRY_PROJECT` | Build only | Sentry project slug |
| `SENTRY_PROJECT_ADMIN` | Build only, **admin** | Sentry project slug for `apps/admin`. **Unset means admin's errors and source maps silently land in the WEB project** — `apps/admin/next.config.ts` falls back to `SENTRY_PROJECT`. Set on `property-pro-admin`. |
| `WEB_APP_BASE_URL` | Server only, **admin** | Base URL the demo→paid conversion flow sends the customer back to after Stripe checkout (`apps/admin/.../demos/[id]/convert`). Production: `https://getpropertypro.com`. |
| `UPSTASH_REDIS_REST_URL` | Server only | Upstash Redis REST endpoint |
| `UPSTASH_REDIS_REST_TOKEN` | Server only | Upstash Redis REST token |
| `NEXT_PUBLIC_APP_URL` | All | Web: `https://getpropertypro.com` (prod). Admin app: your admin host, e.g. `https://admin.getpropertypro.com` |
| `NEXT_PUBLIC_WEB_APP_URL` | Admin only | Web apex for tenant URLs/copy, e.g. `https://getpropertypro.com` (omit on web app) |
| `NEXT_PUBLIC_COOKIE_DOMAIN` | All | Production: `.getpropertypro.com` |
| `ADMIN_ORIGIN` | Web | Optional; CSP framing for admin→web previews, e.g. `https://admin.getpropertypro.com` |
| `SUPPORT_SESSION_JWT_SECRET` | **Both apps, server only** | **Required** — HMAC key for support-impersonation JWTs (min 32 chars). Admin signs, web verifies, so the **same value** must be set on `property-pro-admin` **and** `property-pro-web`. Generate with `openssl rand -hex 32`. See the note below. |
| `NODE_ENV` | All | `production` |
| `CRON_SECRET` | **Production, server only** | **Required — every scheduled job depends on it.** Vercel Cron authenticates all 17 jobs with this one platform-wide value. See §4.2. |
| `NOTIFICATION_DIGEST_CRON_SECRET` | Server only | Shared bearer secret |
| `READINESS_CHECK_SECRET` | Server only | Shared bearer secret for deployment readiness checks |
| `PAYMENT_REMINDERS_CRON_SECRET` | Server only | Shared bearer secret |
| `COUPON_SYNC_RETRY_CRON_SECRET` | Server only | Shared bearer secret |
| `PROVISIONING_RETRY_SECRET` | Server only | Shared bearer secret |
| `REAUTH_JWT_SECRET` | Server only | **Required** (min 32). Signs short-lived re-auth tokens. Without it the billing portal and account deletion 500 from the user's point of view, with nothing in the UI explaining why. See §4.2. |
| `OAUTH_STATE_SECRET` | Server only | **Required** (min 16). HMAC for the OAuth `state` parameter. `signOAuthState` throws without it, so "Connect Google Calendar" 500s rather than degrading. See §4.2. |
| `COMMUNITY_EMAIL_UNSUBSCRIBE_SECRET` | Server only | **Required** (min 16). Signs the no-login unsubscribe link on announcements, notifications, digests and calendar reminders. Fails **silently** — see §4.2. |
| `SNOWBIRD_UNSUBSCRIBE_SECRET` | Server only | **Required** (min 16). Same, for the snowbird digest. Fails silently. |
| `INSURANCE_ALERTS_UNSUBSCRIBE_SECRET` | Server only | **Required** (min 16). Same, for insurance alerts. Fails silently. |

### 4.1 `SUPPORT_SESSION_JWT_SECRET` — required, no fallback

Support access (admin impersonation of a tenant user) works by having
`apps/admin` **sign** a short-lived HS256 JWT that `apps/web` **verifies**.
Both sides read `SUPPORT_SESSION_JWT_SECRET`, so the two projects must carry
the identical value.

Until 2026-08-05 both sides fell back to a constant checked into the repo
whenever `NODE_ENV !== 'production'`. Any deployment not explicitly running
with `NODE_ENV=production` would therefore accept a `pp-support-session` cookie
that anyone with a checkout could forge — impersonation of any user in any
community, with no admin session. That fallback has been removed.

The feature now **fails closed** when the secret is absent: the admin app
returns `500 SERVER_MISCONFIGURED` when creating a session, and the web app
rejects every support cookie. To configure it:

```bash
openssl rand -hex 32
```

Set that one value on both projects, for `production` only:

```bash
vercel env add SUPPORT_SESSION_JWT_SECRET production --no-sensitive \
  --scope <team-id> --project property-pro-admin
```

Repeat for `property-pro-web`. Use `--no-sensitive`: a Sensitive variable is written
back by `vercel pull` as the literal string `[SENSITIVE]`, which the build then inlines.

Put a value of your own (not production's) in the root `.env.local` too:
`apps/web/e2e/support-access.spec.ts` drives the real signer and verifier and cannot pass without it.

### 4.2 The secrets that fail *silently*

These are grouped because they share a property nothing else in §4 has:
**when they are missing, production keeps serving traffic and nothing reports a
problem.** A missing `DATABASE_URL` announces itself immediately. These do not.

Each was, at some point, actually unset in production, and none of them
surfaced:

- **`CRON_SECRET`** — Vercel Cron only sends `Authorization: Bearer
  $CRON_SECRET` **when the variable exists**. Unset, it sends no header at all,
  every scheduled job answers 401, and the Vercel dashboard still shows each
  cron as registered and firing on schedule. All 17 jobs — payment reminders,
  late fees, assessment generation, compliance alerts, demo expiry, account
  lifecycle — can be dead for months behind a green dashboard.

  It is one platform-wide value, **not** per route. A `PER_ROUTE ?? CRON_SECRET`
  fallback does **not** fix this: `??` only reaches the fallback when the
  per-route secret is *unset*, and the routes that were configured all had
  theirs set — so they would go on rejecting the platform's token, and the
  fallback would quietly repair only the routes nobody had configured. The
  actual fix is that `requireCronSecret`
  (`apps/web/src/lib/api/cron-auth.ts`) accepts *any* of the candidates it is
  handed, so a route stays reachable by both its dedicated secret and by
  `CRON_SECRET`.

- **`REAUTH_JWT_SECRET`** (min 32) — signs short-lived re-authentication
  tokens. The billing portal and account deletion 500 without it.

- **`OAUTH_STATE_SECRET`** (min 16) — HMAC for the OAuth `state` parameter on
  "Connect Google Calendar". Signing throws without it, so that connect returns
  500 rather than degrading. (Stripe Connect onboarding no longer uses OAuth.)

- **`COMMUNITY_EMAIL_UNSUBSCRIBE_SECRET`**, **`SNOWBIRD_UNSUBSCRIBE_SECRET`**,
  **`INSURANCE_ALERTS_UNSUBSCRIBE_SECRET`** (min 16) — sign the no-login
  unsubscribe links. **These are the quietest failure in this section.** The
  signers return `null` instead of throwing (deliberately: an unset variable
  must not take down every association's mail), so the send still succeeds and
  announcement, event-reminder, snowbird-digest and insurance-alert emails
  still carry a `List-Unsubscribe-Post: List-Unsubscribe=One-Click` header —
  while the URL it points at falls back to `/settings?communityId=…`, which is
  login-walled. The mail therefore *advertises* RFC 8058 one-click unsubscribe
  and cannot honour it. Gmail and Yahoo's bulk-sender rules treat that as a
  failed unsubscribe, so it is a deliverability problem and not only a
  compliance one. (Notification-pipeline emails — meeting, violation and ARC
  notices, maintenance updates, documents, the notification digest — never
  advertise one-click: their opt-out sets `email_frequency` to `never`, which
  would also stop statutory notices. See `topicAllowsOneClick`.)

`SUPPORT_SESSION_JWT_SECRET` belongs to this set too; it has its own section
above (§4.1) because it must carry the identical value on **both** Vercel
projects.

Generate **each** with the same command:

```bash
openssl rand -hex 32     # 32 bytes → 64 hex characters
```

Add them with `--no-sensitive`, for the same reason as §4.1.

#### Verifying them

`/api/v1/internal/readiness` exists to make this a monitorable signal rather
than silence. It checks every secret named in this section — the ones above,
`SUPPORT_SESSION_JWT_SECRET` from §4.1, and `INBOUND_EMAIL_WEBHOOK_SECRET` from the table
in §4 — for presence and minimum length, and reports `degraded` — not `healthy` — when any is
missing:

```bash
curl -H "Authorization: Bearer $READINESS_CHECK_SECRET" \
  https://www.getpropertypro.com/api/v1/internal/readiness
```

Each check is keyed by the lowercased variable name — `checks.cron_secret`,
`checks.otp_hmac_secret`, `checks.token_encryption_key`,
`checks.reauth_jwt_secret`, `checks.oauth_state_secret`,
`checks.support_session_jwt_secret`,
`checks.community_email_unsubscribe_secret`,
`checks.snowbird_unsubscribe_secret`,
`checks.insurance_alerts_unsubscribe_secret`,
`checks.inbound_email_webhook_secret`.

**`checks.email_delivery` is also there, and it is the one to read first.**
`sendEmail` does not throw when `RESEND_API_KEY` is unset — it collects the
message in an in-memory inbox and returns successfully, so every verification
email, invitation and statutory notice is discarded while each call site
reports success. `EMAIL_DRY_RUN` does the same deliberately, and is correct for
an ops script but never for a deployed app. The check reports the resolved
delivery mode, so either state fails rather than passing unnoticed.

> **A failing check names the variable but never prints its value** — only a
> length. A readiness body is safe to paste into a ticket or a monitor alert.

This also catches the `[SENSITIVE]` mistake described above, though it was not
designed to: a variable pulled back as the literal string `[SENSITIVE]` is 11
characters, under every floor here, so the check fails rather than reporting
green over a publicly-known key.

A green readiness check proves the variables are *set*. To prove the cron path
actually **works end to end**, read the freshness of a job's output — this
endpoint needs no auth, and a recent timestamp means a scheduled job ran *and*
authenticated:

```bash
curl https://www.getpropertypro.com/api/v1/internal/revenue-snapshot/health
# {"status":"healthy","last_snapshot_at":"…","hours_since":21.4}
```

On a freshly provisioned environment — the most likely moment to run this —
there is a third shape, with neither timestamp nor age:

```json
{"status":"unhealthy","reason":"no_snapshots_ever"}
```

`revenue-snapshot` runs at `0 2 * * *`, and the endpoint returns **503** once
`hours_since` passes 26 (one daily run plus a two-hour grace). A 503 here means
the job stopped running — most likely a 401, most likely this secret. It is
already suitable for an external uptime monitor.

## 5. Domain & DNS Configuration

### 5.1 Vercel Domain Setup

**Web app (`apps/web`):**

1. In Vercel Dashboard > Project > Settings > Domains, add:
   - `getpropertypro.com` (apex — **currently redirects to `www`**)
   - `www.getpropertypro.com` (**the host that actually serves**)
   - `*.getpropertypro.com` (wildcard for tenant subdomains)

> **`www` is canonical, not the apex.** This section previously said the
> reverse ("www … optional; redirect to apex"), which did not match production.
> Measured 2026-09-09: `https://getpropertypro.com/` returns **307** to
> `https://www.getpropertypro.com/`, and the redirect covers **every** path
> including `/api` (`apex/api/health` → 307, `www/api/health` → 200).
>
> Two things already depend on `www` answering directly, so do not flip the
> redirect casually:
> - `.github/workflows/production-health.yml` probes `https://www.…` with
>   `curl -fsS` and **no `-L`**, so a 307 would fail the job.
> - The **Forward Email inbound webhook** (§ below) is a live DNS TXT record
>   pointing at `https://www.getpropertypro.com/api/v1/webhooks/inbound-email`.
>   Webhook providers POST and do not follow redirects, so inbound support mail
>   would be dropped until DNS was updated.
>
> **Known inconsistency, not yet resolved:** `NEXT_PUBLIC_APP_URL`,
> `NEXT_PUBLIC_WEB_APP_URL`, `WEB_APP_BASE_URL` and the Supabase **Site URL**
> all still name the **apex**, so `getWebAppOriginFromEnv()` returns the apex
> and internal redirects take a second hop through Vercel. Harmless today.
> Settling it means either pointing those at `www`, or flipping the redirect
> *and* updating the health check and the webhook DNS record together.
>
> This mismatch had one real casualty: because `www` is in
> `RESERVED_SUBDOMAINS`, `robots.ts` served `Disallow: /` and `sitemap.ts`
> served an empty sitemap on the only host anyone reaches — the whole marketing
> site was de-indexed. Fixed by teaching both files `isApexHost`, which already
> treated `www` as apex-equivalent for middleware.

**Admin app (`apps/admin`):**

- Add `admin.getpropertypro.com` to the admin Vercel project.

2. Vercel will provide DNS records to configure.

### 5.2 Supabase Auth (Redirect URLs)

In Supabase Dashboard > Authentication > URL configuration, add redirect patterns for:

- `https://getpropertypro.com/**`
- `https://*.getpropertypro.com/**` (or enumerate tenant hosts if wildcard is not available)
- `https://admin.getpropertypro.com/**`

Set **Site URL** to the canonical web apex (e.g. `https://getpropertypro.com`).

### 5.3 DNS Records

> **Corrected 2026-09-05.** This section previously described a Cloudflare
> setup with proxy/grey-cloud guidance. **DNS is on Vercel**, not Cloudflare —
> `dig NS getpropertypro.com` returns `ns1.vercel-dns.com` / `ns2.vercel-dns.com`
> — so none of that applied. Records are managed in the Vercel dashboard under
> the domain, and there is no proxy setting to get wrong.

| Type | Name | Content |
|------|------|---------|
| `A` | `@` | Vercel apex address (assigned in the Vercel domain UI) |
| `CNAME` | `www` | `cname.vercel-dns.com` |
| `CNAME` | `*` | `cname.vercel-dns.com` — the per-community subdomains depend on this |

### 5.4 Email DNS Records

> **Corrected 2026-09-05.** The table here previously listed an apex SPF
> (`include:send.resend.com`) and a `p=quarantine` DMARC record. **Neither
> exists** — verified against the authoritative nameserver. What is actually
> live is DKIM on the apex plus SPF on the `send.` subdomain, which is what
> Resend provisions. Do not "restore" the old rows; they describe a
> configuration this domain never had.

**Live today (verified `dig`, 2026-09-05):**

| Type | Name | Content | Purpose |
|------|------|---------|---------|
| `TXT` | `resend._domainkey` | *(value from the Resend dashboard)* | DKIM for outbound |
| `TXT` | `send` | `v=spf1 include:amazonses.com ~all` | SPF for Resend's sending subdomain |
| `MX` | `send` | `10 feedback-smtp.us-east-1.amazonses.com` | Bounce feedback |

**Apex SPF is deliberately absent.** Resend's envelope MAIL FROM is on
`send.getpropertypro.com`, which already carries SPF, and DMARC's default
relaxed alignment accepts the organizational-domain match. Adding an apex SPF
is optional hygiene, and getting it wrong (`-all` plus a forgotten sender)
breaks outbound mail.

> **Supabase Auth uses custom SMTP pointed at `smtp.resend.com`** (Dashboard →
> Project Settings → Auth → SMTP). Recorded here because it is dashboard-only
> config that leaves **no trace in this repo**, and it is the fact the DMARC
> ratchet turned on.
>
> `auth.resetPasswordForEmail` (`apps/web/src/lib/auth/password-reset.ts:63`) is
> the one production email Supabase sends itself — signup verification was
> deliberately routed around it through Resend (`signup.ts:473-475`), and
> `packages/email/src/templates/password-reset-email.tsx` is exported
> (`packages/email/src/index.ts:18`) and unit-tested, but nothing sends it. Because
> that SMTP is Resend, the mail is signed by the same apex `resend._domainkey` key as
> everything else and aligns.
>
> **Repoint that SMTP at any other provider and password reset breaks under
> `p=quarantine`** — silently, and only for the account-recovery path. No other
> provider has a DKIM selector on this domain (~40 probed 2026-09-10: Google,
> SendGrid, Mailgun, SES, Zoho, Brevo, Postmark, SparkPost, Mailchimp — only
> `resend` exists), and SPF cannot rescue it either, since another provider's
> envelope domain aligns with `getpropertypro.com` under neither relaxed nor
> strict. If it must change, publish that provider's DKIM on the apex first.

### 5.5 Inbound Mail (Forward Email)

> **RESOLVED 2026-09-07 by upgrading to Enhanced Protection.** Kept in full,
> because the finding is the reason the plan tier is load-bearing and a
> downgrade would silently undo it.
>
> **The finding, measured in production 2026-09-06: Forward Email's free plan
> sends webhooks UNSIGNED, and our ingress fails closed, so inbound mail does
> not work on the free plan.**
>
> Their pricing page advertises "Send emails to webhooks" on the free tier, and
> that part is true — they do POST to the endpoint. What it does not say is that
> the signature is paid-only. From their source:
>
> * `helpers/get-settings.js` populates `webhookKey` only inside
>   `if (domain && domain.plan !== 'free')`.
> * `helpers/on-data-mx.js` attaches the header only
>   `...(recipient.webhookKey ? { 'X-Webhook-Signature': … } : {})`.
>
> So on the free plan there is no signature at all, our route returns 401, and
> Forward Email then fails the ENTIRE SMTP delivery — including any sibling
> recipient on the same alias. Measured directly: `zzztest@` (catch-all to Gmail,
> no webhook) delivered; `hello@` (same catch-all PLUS a webhook) delivered
> nowhere. A webhook that 401s takes the whole message down with it.
>
> Three ways out, none of them free-and-signed:
>
> 1. **Enhanced Protection, $3/mo, unlimited domains** — signatures start
>    arriving and the code works unchanged. Cheapest path; ~40% of one Google
>    Workspace seat.
> 2. **Verify by source IP instead of HMAC** — their own docs propose this
>    ("check that the remote server's IP address is one of ours"), and they
>    publish the list at forwardemail.net/ips. Free, weaker, and brittle: an IP
>    they add without us refreshing fails closed again.
> 3. **Switch to Resend Inbound** — Svix-signed on the free tier, no new vendor,
>    but inbound counts against the same 3,000/mo quota as outbound.
>
> **Option 1 was taken on 2026-09-07.** Signatures now arrive and the code was
> not changed to accommodate this. Verified the same day: MX resolves to
> `mx1`/`mx2.forwardemail.net`, the apex carries six aliases routed to the
> webhook, and `support_inbox_messages` holds three rows — two inbound and one
> outbound reply — all `normalization_status = ok`.
>
> **Do not downgrade this domain back to the free plan.** No code would change,
> no test would redden and no alert would fire; inbound mail would just start
> failing closed again, and the failure eats the whole SMTP delivery rather than
> only the portal copy.


Receiving `support@` / `privacy@` / `contact@` is what feeds the admin console's
Inbox. **These records are live as of 2026-09-07** — the sequence below is kept
because **order matters** if they are ever rebuilt.

**Add the endpoint first.** With no MX record the webhook can be deployed and
serving 401s to the world with zero blast radius. If MX lands before the alias
TXT exists, Forward Email rejects at SMTP time and the address still bounces —
but now it *looks* configured, which is worse than the honest bounce.

1. **Verification TXT** on `@`, value from the Forward Email dashboard.
2. **Alias routing TXT** on `@`, routing each local part to the webhook:

   ```
   forward-email=support:https://www.getpropertypro.com/api/v1/webhooks/inbound-email?raw=false&attachments=false,privacy:…,contact:…,hello:…,postmaster:…,abuse:…
   ```

   `?raw=false&attachments=false` is **not optional**. Forward Email POSTs the
   whole message, including a full raw copy, and attachment bodies JSON-encode
   as integer arrays roughly 4-6x their real size. Vercel rejects request
   bodies over 4.5 MB **before the handler runs**, so without these flags a
   single ~900 KB PDF silently fails to arrive with no log line and no row.

3. **MX last**, priority 10: `mx1.forwardemail.net`, `mx2.forwardemail.net`.
4. **DMARC**, which closes launch blocker #4:

   **Live since 2026-09-10** (Vercel DNS, `ns1/ns2.vercel-dns.com`, TTL 60):

   ```
   _dmarc  TXT  v=DMARC1; p=reject; sp=reject; pct=100; rua=mailto:<id>@dmarc.postmarkapp.com; aspf=r;
   ```

   **Ratcheted to full `reject` on 2026-09-22 (owner, Vercel DNS): `p` first, then `sp`
   the same evening** — the move-both discipline closed within hours, not a revision cycle.
   Ratchet history: `p=none; sp=none` (live 2026-09-07) → `p=quarantine; sp=quarantine`
   (2026-09-10) → `p=reject; sp=quarantine` (2026-09-22 a.m.) → `p=reject; sp=reject`
   (2026-09-22 p.m.). Every step verified the same way, and it matters: **the first
   `sp` edit did not land** — Vercel's form accepted it and the zone kept serving
   `sp=quarantine` from the *authoritative* `ns1/ns2.vercel-dns.com`, which only a
   direct-NS query catches (recursors and the dashboard both looked fine). Re-verify any
   DNS edit against the authoritative servers, with an empty-answer control query on a
   random nonexistent `_dmarc.*` host to rule out wildcard echo. `rua` and `aspf=r`
   survived all four edits untouched.

   `rua=` points at Postmark's free DMARC Digests (weekly summaries by
   email, and no mailbox of ours has to accept gzipped XML) because aggregate
   reports arrive as gzipped XML attachments — exactly the payload class the
   webhook deliberately does not store. Pointing `rua=` at our own domain would
   deliver them somewhere that drops them.

   **The weekly digest lands in `lordruckus.nb@gmail.com`** — the address
   registered with DMARC Digests when the record went in on 2026-09-07, and the
   only place these reports become readable. Named here because it is **not** a
   mailbox any tooling in this repo can see, so nothing here can notice a digest
   arriving, or failing to. Receivers emit aggregate reports roughly daily;
   Postmark summarises them weekly.

   **Do not try to confirm that registration from DNS.** Both
   `<domain>._report._dmarc.postmarkapp.com` and its `dmarc.` sibling are
   **wildcards** — checked 2026-09-10, they return the same answer for a domain
   nobody owns. They authorise the reporting, which is all RFC 7489 §7.1 asks,
   but they are not evidence of who registered it. An earlier revision of this
   section cited one of them as though it were.

   **`fo=1` is not in the live record, and its absence costs nothing.** `fo`
   selects which *forensic* reports are generated, and forensic reporting
   requires a `ruf=` address, which we deliberately do not publish — those
   reports carry message content, which is PII we have no reason to collect.
   An earlier revision of this block printed `fo=1`; it was inert.

   **Ratcheted 2026-09-10, `p=none; sp=none` → `p=quarantine; sp=quarantine`.**
   The instruction here used to read *"start at `p=none`, read a week of reports,
   then ratchet"*. The reports were skipped **deliberately**, and the reasoning
   matters more than the outcome: DMARC went live 2026-09-07 and Postmark digests
   weekly, so the first digest was not due until ~2026-09-14 — and with zero real
   customers it would have described almost no mail. That advice is written for
   domains with production volume. What replaced it was a structural audit: one
   provider, one chokepoint every sender goes through
   (`packages/email/src/send.ts`), every `From:` on the apex, DKIM on the apex, no
   subdomain sender, no subdomain
   `_dmarc` to override `sp=`, and a real delivered message already showing
   `dkim=pass`/`spf=pass`/`dmarc=pass` (#1067).

   **`sp=` moves with `p=`, always.** `sp=none` is an opt-*out*, not an omission — a
   record reading `p=quarantine; sp=none` leaves every subdomain `From:` wholly
   unenforced, which is the half of the namespace an attacker would pick. That is why
   the ratchet named both (#1104), and why the next move to `p=reject` must name both
   too.

   **`aspf=r` is load-bearing — do not "tighten" it to `s`.** SPF alignment for
   every sender depends on the envelope domain `send.getpropertypro.com` matching
   the apex `From:` under *relaxed* org-domain comparison. Strict alignment would
   drop SPF for every sender at once; DKIM would still carry them, but the
   second mechanism would be gone.

   **The ratchet rationale, restated 2026-09-22 with the move complete.** The reject
   policy (both tags) went live **before the first Postmark digest was read** — the same
   deliberate skip as the 2026-09-10 ratchet, and its justification still holds as of
   this writing: `RESEND_FROM` is set on `property-pro-web` Production (listed 2026-09-22,
   value per the table in §3 = apex `noreply@`), every `From:` resolves through
   `resolveFromAddress` (`packages/email/src/send.ts:6`, apex default), **no subdomain
   sender exists anywhere in `apps/web` / `apps/admin` / `packages/email`** (grep re-run
   2026-09-22), and `_dmarc.www.getpropertypro.com` measures absent — so the policy
   governs exactly the traffic the structural audit cleared.
   **First digest READ 2026-09-22 — the tail item is closed.** Window Sep 13–20 (the
   last pre-reject week): **8 messages, one source (`amazonses.com`, `54.240.11.x` —
   whois-confirmed Amazon, and Postmark classifies it under "sources we know belong to
   you"), 100% SPF-aligned AND 100% DKIM-aligned per IP, 0% unaligned, no unknown-source
   section.** The thing the structural audit could not see — **a sender nobody knew
   about** — is empirically absent, and the digest independently confirms the alignment
   mechanism documented at the top of this section: the apex carries **no SPF record**
   (verified live 2026-09-22), so SPF alignment is riding `send.getpropertypro.com`'s
   `v=spf1 include:amazonses.com ~all` plus relaxed org-domain matching (`aspf=r`), with
   DKIM at the apex (`resend._domainkey`, present). The digest's own
   "policy is set to quarantine" line reflects the report window, not the live record —
   do not read it as drift.
   **Standing posture under full `reject`:** a sender that turns up misaligned is now
   **bounced, not merely quarantined**. That is intended — a subdomain `From:` with no
   DNS of its own is unsupportable — but it means the next digest (~2026-09-27, the
   first window fully under reject) deserves one glance, and a new *intentional*
   subdomain sender needs its own `_dmarc` (or DKIM + alignment) before it can mail.
   **That glance is manual: read the weekly Postmark digest email.** Postmark's free
   plan emails a weekly aggregate digest; its API, which a scripted check needs, is a
   paid plan. An automated watcher (`dmarc-digest-check.yml` + `scripts/dmarc-digest-
   check.ts`) was added on 2026-09-28 but never ran: the `DMARC_API_TOKEN` secret it
   needed was never added, so it was red every Monday until it was disabled and then
   deleted on 2026-10-30, rather than paying for the plan. What to look for in each
   digest: any source other than `amazonses.com` (SES, Resend's upstream, the only
   legitimate sender) and any unaligned row. Under `reject`, either means mail is
   being bounced. Nothing alerts on this now. If a digest stops arriving, the `rua`
   pipeline broke.

   > **`propertyprofl.com` — the other domain, and now the softer target.** Verified
   > 2026-09-10 (wildcard control empty, so these absences are real): Google Workspace MX
   > (`aspmx.l.google.com`), SPF `v=spf1 include:_spf.google.com ~all`, **no DKIM** —
   > `google._domainkey` is absent, so Workspace signing was never enabled — and **no
   > DMARC at all**. It is not idle: 12 demo-instance personas carry
   > `demo-*@demo-*.propertyprofl.com` addresses. Hardening `getpropertypro.com` makes
   > this the easier of the two to spoof.
   >
   > Recorded, deliberately not acted on. With no DKIM there, a policy would rest on SPF
   > alone, and its DNS is on **Cloudflare** (`clay`/`ulla.ns.cloudflare.com`) — a
   > different console from every other record in this section, which is Vercel DNS.

**Verify:**

```bash
dig getpropertypro.com MX +short
dig _dmarc.getpropertypro.com TXT +short
```

then send a real message to `support@getpropertypro.com` and confirm the thread
appears at `/inbox` in the admin console.

**Rotating the webhook signing key** — when it has been exposed, or on a schedule — is
[its own runbook](runbooks/inbound-webhook-key-rotation.md). It is a two-sided edit with
an unavoidable outage across all six addresses, and the expected failure is silent.

## 6. CI/CD Pipeline

### 6.1 Workflow Overview

> `ci.yml` is the GitHub-hosted merge gate. `performance-budget-check.yml` (#804)
> and `notification-digest-cron.yml` (#920) remain deleted; their relevant checks
> live in CI.

| Workflow | File | Trigger | Purpose |
|----------|------|---------|---------|
| **CI** | `ci.yml` | PR + push to `main`, manual | Required lint, typecheck, test, migration, build, E2E smoke, and perf checks |
| **Deploy** | `deploy.yml` | Successful CI run on `main` | Production deploy, gated on Integration Tests for the CI-validated SHA |
| **Deploy (manual)** | `deploy.yml` | `workflow_dispatch` | Same deploy, deliberately bypassing the automatic Integration Tests wait |
| **Integration Tests** | `integration-tests.yml` | PR + push to main | Database integration tests (requires Postgres service) |
| **Branch Freshness** | `branch-freshness-guard.yml` | PR | Rebase enforcement (max 20 commits behind) |
| **Demo Reset** | `reset-demo.yml` | Daily 03:17 UTC (late evening ET; GitHub often starts it hours late) | Nightly demo data reset |

### 6.2 Branch Protection Rules

**Do not read the settings off this page — ask GitHub:**

```bash
gh api repos/Ruckus000/PropertyPro/branches/main/protection \
  --jq '{contexts:.required_status_checks.contexts, strict:.required_status_checks.strict,
         reviews:.required_pull_request_reviews, admins:.enforce_admins.enabled}'
```

Required contexts must be GitHub-hosted CI job names: `Lint`, `Typecheck`, `Unit Tests`,
`no-mock-guard`, `migration-ordering`, `perf-check`, and `Build`. Do not require
`localci/suite`: it is emitted from a developer machine and can disappear when
that machine or its credentials are unavailable.

> This section previously carried four `[x]` boxes — required reviews, `strict`, and
> no-bypass — under a note claiming it had been "verified live against the branch protection
> API". Three of the four were not set. A checkbox is a claim about another system's state, and
> this file cannot keep one true; the command above can.

`integration-tests` remains a separate workflow. It is not a required merge
context, but an automatic deployment waits for it to pass for the exact SHA that
CI validated. A `workflow_dispatch` deploy is intentionally an operator escape
hatch and does not wait for it.

## 7. Deployment Procedures

### 7.1 Standard Production Deploy

Production deploys happen automatically when a PR is merged to `main`:

1. PR passes the required GitHub Actions CI checks: Lint, Typecheck, Unit Tests,
   no-mock-guard, migration-ordering, perf-check, and Build.
2. PR is reviewed — by convention, **not** by enforcement: branch protection records
   `reviews: null` (§6.2). Vercel creates no deployment for a PR (§2)
3. PR is merged to `main`
4. `deploy.yml` triggers only after CI succeeds for the merged `main` SHA. It
   installs deps, then builds via Vercel CLI and deploys to production, gated on
   the Integration Tests run for that same SHA (§6.2).
   **It deploys CODE ONLY — it does not run migrations.**
5. The smoke test (`scripts/smoke-test-deploy.ts`) asks the public domains, not the
   generated deployment URL: each must serve the build this run made, answer 200
   at `/api/health` with the right `app`, and (web) answer 200 at `/auth/login`.
   Redirects count as failures. The deployment is already live by then, so a red
   smoke test means "look at production now", not "nothing shipped"
6. (Optional) Verify `/api/v1/internal/readiness` reports `schema_compatibility.status = "pass"`

> ### ⚠️ Migrations are NOT applied by the deploy pipeline
>
> **`deploy.yml` deploys code only.** There is no `db:migrate` step, and nothing
> in CI or the deploy path will apply a pending migration for you. **Merging a PR
> does not migrate production.**
>
> An earlier version of this document described migrations as "a gated step in
> `deploy.yml` … a failed migration aborts the deploy, so app code never ships
> ahead of its schema". **That has not been true since #743.** The gate was
> removed because it conflicted with the manual-apply model — it drifted the
> `__drizzle_migrations` ledger, failed on every run, and silently blocked all
> production deploys for roughly two weeks. It was also unsafe by design for
> contract migrations, since it ran migrate-first and would have dropped columns
> the still-live old code was reading.
>
> **You are responsible for ordering the schema change against the deploy:**
>
> - **Expand** (add a column/table): apply to production **BEFORE** merging the
>   code that reads or writes it.
> - **Contract** (drop a column/enum value): apply **AFTER** the new code that
>   stopped referencing it is live.
> - Pure policy/trigger **repair** migrations are order-independent.
>
> Apply them by hand via the Supabase MCP `apply_migration`, in statement order,
> then verify against `information_schema` / `pg_catalog` and record the ledger
> row. Full procedure and the current migration numbering live in
> [`.claude/rules/migration-safety.md`](../.claude/rules/migration-safety.md),
> which is the authoritative source — this section only summarises it.

### 7.2 Hotfix Deploy

For urgent production fixes:

1. Create a branch from `main`: `git checkout -b fix/description main`
2. Apply the fix, commit, push
3. Open a PR targeting `main`
4. CI runs automatically — ensure all checks pass
5. Merge the PR (follow standard flow, skip only non-essential reviews if time-critical)

### 7.3 Database Migration Deploy

Production migrations are applied **manually**, one at a time, by a human. They
are **not** run by `deploy.yml`, by CI, or by merging a PR — see the warning in
§7.1 for why the old gated step was removed. `.claude/rules/migration-safety.md`
is the authoritative procedure; this section is the short form.

**Order the apply against the deploy before you touch anything** — this is what
replaced the CI gate as drift protection, and getting it backwards is how you
take production down:

| Migration kind | Example | When to apply |
| --- | --- | --- |
| **Expand** | add a column, add a table, widen a `CHECK` | **BEFORE** merging the code that uses it |
| **Contract** | drop a column, drop an enum value | **AFTER** the code that stopped reading it is live |
| **Repair** | RLS policy / trigger / grant fix | Order-independent |

To apply:

1. Apply the migration's statements **in order** via the Supabase MCP
   `apply_migration` tool.
2. Verify the result against `information_schema` / `pg_catalog` — do not trust
   the tool's return value alone.
3. Record the `drizzle.__drizzle_migrations` ledger row (`hash` = sha256 of the
   migration file bytes, `created_at` = the journal `when`) so any later
   `drizzle-kit` run stays consistent.
4. Verify that record — this is the step that catches a mistake in step 3:

   ```bash
   scripts/with-env-local.sh pnpm db:ledger:verify
   ```

   Read-only, one `SELECT`. Exit `0` reconciled · `1` drift · **`2` could not
   check, which is not a pass**. It hashes every migration file against the
   ledger, so it sees orphan rows, `created_at`/`when` mismatches, unapplied
   files, and **stranded** ones — unapplied *and* below the ledger tip, which
   `drizzle-kit migrate` will silently skip forever. See
   [the runbook](runbooks/migration-ledger-reconciliation.md).

> **Do not run `pnpm --filter @propertypro/db db:migrate` to reach production.**
> Root `.env.local`'s `DATABASE_URL` points at **production**, so
> `scripts/with-env-local.sh` targets prod, not a local database. Beyond that,
> `drizzle-kit migrate` collides with the manually-maintained ledger and applies
> contract migrations migrate-first, which drops columns the live old code is
> still reading.
>
> `db:migrate` is for **disposable local databases only** — use
> `pnpm db:test-local:setup` / `pnpm db:test-local:reset`, which create and
> migrate a throwaway localhost Postgres mirroring CI.

### ON HOLD — do not apply: `0062_secret_ballot`

`0062_secret_ballot` is merged to `main` and present in the Drizzle journal, but
is **deliberately unapplied in production** and must stay that way until
e-voting clears attorney review.

It is a **contract** migration and it is **irreversible**: it drops
`submission_id`, `unit_id`, `voter_hash`, `is_proxy_vote` and `proxy_id` from
`election_ballots`. Re-adding the columns does not undo it — the linkage data is
gone. That destruction is the point (§718.128 secret ballot), but applied early
it destroys audit linkage for any election already recorded in exchange for a
secrecy property nothing is relying on yet.

**The ordering has inverted — verified against production 2026-09-07.** The
post-migration code is live, so this is no longer a contract migration that is
merely *safe* to defer: it is now a **precondition for enabling e-voting at
all**. `castBallot` writes `election_ballot_submissions.selection_digest`, which
production does not have (`42703`), and inserts into `election_ballots` without
`submission_id` / `unit_id` / `voter_hash`, which are `NOT NULL` there with no
default (`23502`). Setting `electionsAttorneyReviewed` on any community without
applying this migration first means the first ballot cast 500s. That is
invisible today only because the flag is absent on all 9 production communities.

**The migration could not have been applied as merged.** It dropped two FK
constraints by drizzle-generated names (`election_ballots_submission_id_…_fk`,
`election_ballots_unit_id_units_id_fk`) that production does not have —
production's elections tables came from the hand-written
`_archive/0102_elections_schema.sql` and carry Postgres' default `_fkey` names.
`apply_migration` would have aborted on statement 1. The migration now drops both
spellings `IF EXISTS`, so it applies to production and to a freshly migrated
local/CI database alike. Do not collapse those back to one name.

**Nothing would be lost today.** As of 2026-09-07 `election_ballots`,
`election_ballot_submissions`, `elections`, `election_candidates` and
`election_proxies` are all **empty** in production, so the irreversible linkage
destruction has no rows to destroy. That lowers the mechanical risk; it does not
lift the gate, which is about shipping the feature, not about data.

Two consequences worth stating plainly:

- **`main`'s highest migration number is not the next free one.** Production has
  applied everything except `0062`, which sits merged-but-unapplied while later
  numbers went in around it. Re-derive the next number from the production
  ledger and open branches, never from `main` alone.
- **`db:migrate` can no longer apply it — and that is now the risk.** This used
  to warn that a single `db:migrate` against a production `DATABASE_URL` would
  apply it. That is no longer true: `0062` is **stranded**. Drizzle applies a
  migration only when `lastApplied.created_at < folderMillis`, and `0062`'s
  journal `when` (1786414111600) sits below the production ledger tip
  (1788797631673), so the migrator skips it in silence — no error, no output.
  The exposure has inverted with it: the danger is no longer an accidental
  apply, it is someone running `db:migrate`, seeing it succeed, and believing
  `0062` went in. Shipping it takes a **manual** apply plus a hand-written
  ledger row. `pnpm db:ledger:verify` reports the stranding on every run.

**Important:** when you do migrate a local database, use the direct connection
(port 5432), not the pooled connection (port 6543). Drizzle reads `DIRECT_URL`
for migrations automatically.

After any migration-backed release, verify runtime schema compatibility before
declaring the deploy healthy:

```bash
curl -fsS \
  -H "Authorization: Bearer $READINESS_CHECK_SECRET" \
  "$NEXT_PUBLIC_APP_URL/api/v1/internal/readiness"
```

The readiness payload must report `schema_compatibility.status = "pass"`.

> **`schema_compatibility` is narrower than its name.** It calls
> `checkPendingSignupsSchema()` and nothing else
> ([readiness/route.ts](../apps/web/src/app/api/v1/internal/readiness/route.ts)),
> so it covers `pending_signups` only. A `pass` says nothing about any other
> table — it did not, for instance, notice that the live elections code has been
> writing to a `selection_digest` column production does not have. Treat it as a
> single targeted canary, not a schema diff, and verify the tables your migration
> actually touched against `information_schema` yourself.

### 7.4 Rollback

Vercel supports instant rollback to any previous deployment:

1. Go to Vercel Dashboard > Project > Deployments
2. Find the last known-good deployment
3. Click the three-dot menu > "Promote to Production"

For database rollbacks, Supabase provides point-in-time recovery (PITR) on Pro plans.

## 8. Monitoring & Alerting

| Service | Purpose | Dashboard |
|---------|---------|-----------|
| Vercel | Deployment status, function logs, analytics | `vercel.com/dashboard` |
| Sentry | Error tracking, performance monitoring | `sentry.io` |
| Supabase | Database health, connection pool, storage | `supabase.com/dashboard` |
| Stripe | Payment events, webhook delivery | `dashboard.stripe.com` |
| Upstash | Redis metrics, rate limit monitoring. The Sentry issue `rate_limit_redis_unavailable` means the app cannot reach it and login limits are counting per instance | `console.upstash.com` |

### Health Check Endpoints

| Endpoint | Method | Expected |
|----------|--------|----------|
| `/` | GET | 200 (marketing page) |
| `/api/v1/compliance` | GET (authed) | 200/401 |
| `/api/v1/internal/readiness` | GET + Bearer `READINESS_CHECK_SECRET` | `healthy`/`degraded`; `schema_compatibility` must pass |
| `/api/v1/internal/revenue-snapshot/health` | GET, **no auth** | 200 while `hours_since` < 26, else 503. The only check that proves the cron path *works* rather than that its config exists — see §4.2. |
| `/api/v1/internal/cron-health` | GET, **no auth** | 200 while EVERY scheduled job has succeeded inside its own window, else 503 naming the stale ones. Generalises the row above from one job to all seventeen. Returns slugs and timestamps only — never `last_error`, which can carry query text. A job registered but not yet run is reported `awaiting_first_run` and is NOT stale until its own window elapses — see [the runbook](runbooks/cron-alerting.md). |

## 9. Troubleshooting

### Build Failures

```bash
# Reproduce locally
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
DATABASE_URL=... NEXT_PUBLIC_SUPABASE_URL=... NEXT_PUBLIC_SUPABASE_ANON_KEY=... pnpm build
```

### Missing Environment Variables

Check Vercel Dashboard > Project > Settings > Environment Variables. Ensure all variables from Section 4 are set for Production.

To list what is actually set without revealing any value:

```bash
vercel env ls production --project property-pro-web
```

### Scheduled Jobs Silently Not Running

The symptom is that there is no symptom: the Vercel Cron tab shows every job
registered and firing, while nothing they were supposed to do has happened —
no reminder emails, no late fees, no generated assessments.

1. Open the Vercel Cron tab. **A wall of 401s is the direct signal**; the cron
   still reports as having fired.
2. Confirm `CRON_SECRET` exists for **Production** (`vercel env ls production`).
   Unset, Vercel sends no `Authorization` header at all, so every job 401s.
3. Confirm a job actually completed, not merely that config is present:
   `curl https://www.getpropertypro.com/api/v1/internal/cron-health`

   Prefer this over `revenue-snapshot/health`, which proves ONE job of seventeen
   ran. A 503 here names the stale jobs directly. (The older probe still works and
   is kept: `curl https://www.getpropertypro.com/api/v1/internal/revenue-snapshot/health`)

See §4.2 — and note that adding a per-route secret does **not** fix this.

### Subdomain Not Resolving

**DNS is on Vercel, not Cloudflare** — see §5.3. There is no proxy setting to get wrong, and
no Cloudflare dashboard to check.

1. Verify the wildcard domain is added in Vercel project settings
2. `dig <slug>.getpropertypro.com` — confirm it resolves to Vercel
3. Wait up to 5 minutes for DNS propagation

### Webhook Failures

1. Check Stripe Dashboard > Developers > Webhooks > Recent events
2. Verify `STRIPE_WEBHOOK_SECRET` matches the endpoint's signing secret
3. Check Vercel function logs for the webhook route

#### Local development must not share production's webhook endpoint

**A Stripe webhook endpoint is registered per Stripe account + mode, not per
deployment.** It holds one destination URL. So if local development uses the same
`STRIPE_SECRET_KEY` as production, a checkout completed on `localhost` is delivered
to whatever URL that endpoint points at — production — while the matching
`pending_signups` row exists only in the local database.

Symptom, and it is easy to misread as a production bug: FK violations on
`provisioning_jobs` for signups that exist in no database you can inspect.

```
insert or update on table "provisioning_jobs" violates foreign key constraint
"provisioning_jobs_signup_request_id_pending_signups_signup_requ"
```

This happened on 2026-08-10 — six local checkouts produced twelve production error
events (Sentry `PROPERTY-PRO-1G`). Nothing was wrong with the production code path.

For local work, forward events to your own machine instead:

```bash
stripe listen --forward-to localhost:3000/api/v1/webhooks/stripe
```

Use the signing secret the CLI prints as your local `STRIPE_WEBHOOK_SECRET` — it is
specific to that listener. A separate Stripe account for development works too.

Note that the mode guard in the webhook route does **not** protect against this: the
guard compares `event.livemode` against the mode of `STRIPE_SECRET_KEY`, and local
dev sharing production's key is by definition in the *same* mode. The guard catches a
different fault — an endpoint wired to a deployment whose keys are in the other mode.
