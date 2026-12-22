# Capture run: setup and known traps

Until a shot is captured, its article renders that step without an image
(`guard:help-content` reports how many are pending). This is what a capture
run needs beyond a seeded app.

## Setup (local agent sandbox, measured 2026-12-14 on macOS)

Capture only against the local agent sandbox: its `DATABASE_URL` is loopback,
and it never reads `.env.local` (whose `DATABASE_URL` is production).

```
pnpm agent:env:prepare                                   # Supabase stack, migrations, demo seed
scripts/agent-env.sh exec pnpm help:capture:fixtures     # the rows the seed lacks (below)
node apps/web/scripts/sync-pdfjs-assets.mjs              # agent:live:web skips predev, so /pdfjs is missing
PLAYWRIGHT_TENANT_E2E=1 pnpm agent:live:web              # prints web=http://localhost:<port>
HELP_CAPTURE_BASE_URL=http://localhost:<port> \
  HELP_CAPTURE_COMMUNITY_IDS=condo=1,hoa=2,apartment=3 pnpm help:capture --all
```

- **`PLAYWRIGHT_TENANT_E2E=1` is required.** It switches off the per-user API
  rate limit (100 reads a minute), which is its only effect
  (`apps/web/src/lib/middleware/rate-limit-config.ts`). A run is about 300
  shots as a handful of demo users, so without it pages load half-empty:
  "Couldn't load…", skeleton rows, "Deadlines unavailable" in the top bar.
  The 2026-12-14 inventory hit 2,388 rate-limited requests this way.
- **A shot fails on any API error.** `capture.ts` watches every `/api/`
  response while a shot loads and runs its actions; any status of 400 or more
  fails the shot ("API error during capture: …"), so an error or loading state
  cannot ship as a help image. A shot whose step really shows a missing record
  lists the expected status in `allowApiStatus` (e.g. `[404]`).
- **Capture one shot at a time.** `/dev/agent-login` mints a one-time link per
  login, and two logins as the same user at once invalidate each other
  (`verifyOtp failed … Email link is invalid or has expired`, then a 500).
  `capture.ts` is serial; keep any helper script serial too.
- **Capture `manager/residents` before any resident shot.** `rs-resend`'s
  invite button shows only for a resident who has never signed in, and every
  resident shot signs in as `owner` (Olivia Owner).
- Clips are cut where a magenta square flashes at the corner, found in the
  video (`cutAfterMarker`), not by the clock: a busy machine stamps frames
  seconds late, which left loading skeletons at the start of clips and in
  their posters. A run that prints "cut marker not found" cut by the clock;
  look at that clip.
- Check the ids with `select id, slug from communities` in the sandbox if
  `HELP_CAPTURE_COMMUNITY_IDS` might differ (a fresh sandbox gives 1, 2, 3).
- Online payments and violation fines are off by default (`pay-now`,
  `pay-form`, `vi-fine`): `pnpm demo:enable-gates`.
- `pay-form` also needs Stripe **test** keys (`STRIPE_SECRET_KEY`,
  `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`) and `STRIPE_EXPECTED_LIVEMODE=false` in
  the sandbox's `secrets.env`, `apps/web/.next` deleted (the publishable key is
  built in), and a connected account that can take charges. Reuse one from an
  earlier test run instead of repeating Stripe's onboarding: list the test-mode
  accounts, pick one with `charges_enabled`, and save its id in the sandbox's
  `stripe_connected_accounts` row for Sunset Condos with `onboarding_complete`,
  `charges_enabled` and `payouts_enabled` true. The shot opens the form and
  never submits it.
- Texting on for the community plus `SMS_DISPATCH_ENABLED=true` (`em-r`).
  Leave it off unless you need that shot: it makes an accidental send real.
  It also adds a Text alerts section to every Settings shot, so capture `em-r`
  alone, on a server started for it (see "Shots that need their own server").
- `bal-clear` needs an owner who owes nothing, and only `owner` at Palm Shores
  does, but Palm Shores is seeded on Essentials, which locks Payments. Switch
  the sandbox's plan for that one shot, then switch it back, since every other
  HOA shot shows Essentials:
  `update communities set subscription_plan = 'professional' where slug = 'palm-shores-hoa'`.
- Several sandboxes share one Docker VM. Before preparing, count them
  (`docker ps --format '{{.Names}}' | grep -c supabase_db`) and watch
  `/proc/pressure/memory` in any container while a run is going.

## Shots that need their own server

`em-r` (texting on) and `tp-public` (a public-site page) each need a setting
that would change other shots, so capture them alone. The public site is served
only on the community's own host, and `*.localhost` never counts as one
(`packages/shared/src/middleware/subdomain-router.ts`), so give the server a root
domain that does: `localtest.me` resolves to 127.0.0.1. A manifest route that
starts with `{site}/` opens on `<slug>.$HELP_CAPTURE_SITE_HOST`.

```
PLAYWRIGHT_TENANT_E2E=1 scripts/agent-env.sh exec env SMS_DISPATCH_ENABLED=true \
  NEXT_PUBLIC_ROOT_DOMAIN=localtest.me:<port> \
  pnpm --filter @propertypro/web exec next dev --turbopack --port <port> --hostname 127.0.0.1
scripts/agent-env.sh exec env HELP_CAPTURE_BASE_URL=http://localhost:<port> \
  HELP_CAPTURE_SITE_HOST=localtest.me:<port> \
  pnpm help:capture resident/emergency/emergency-alerts --only=em-r
```

Then stop that server and go back to `pnpm agent:live:web` for everything else.
`scripts/agent-env.sh exec` skips the check `agent:live:web` makes that
`apps/web` has no `.env` file of its own; confirm that by hand first, or Next
loads it (and with it, production values the sandbox never sets).

## Re-seeding

- **If fixture rows vanish mid-run, the sandbox re-seeded.** Compare the
  mtime of `$TMPDIR/propertypro-agent-env/<worktree id>/prepared.fingerprint`
  with the run's start. Every `agent-env.sh` command (`exec` and
  `agent:live:web` included) re-seeds when that fingerprint changes. Until
  2026-12-21 it hashed a locale-sorted file list, so a terminal (no locale) and
  the desktop app's preview (`en_US.UTF-8`) disagreed and every switch between
  them re-seeded, deleting the fixtures. It sorts with `LC_ALL=C` now.

- `agent:env:prepare` re-runs the seed only when migrations, `scripts/seed-demo.ts`
  or `scripts/config/demo-data.ts` change. A change under
  `packages/db/src/seed/` is NOT picked up: wipe and re-seed to see it.
- **The seed fails on a database the fixtures have already changed**
  (`leases_move_out_after_start`: the fixtures move two Sunset Ridge leases).
  `pnpm agent:env:reset` cannot recover from that, because it runs the seed
  before it wipes the database. Wipe it directly, then prepare and run the
  fixtures again:

  ```
  pnpm exec supabase --workdir "$TMPDIR/propertypro-agent-env/<worktree id>/supabase-project" db reset
  pnpm agent:env:prepare && scripts/agent-env.sh exec pnpm help:capture:fixtures
  ```

## Leases: capture in story order, on a fresh sandbox

The lease manifests change data as they run: they send a renewal offer, record
the response, record the renewal, take a unit offline, add and cancel an upcoming
lease. Each depends on the one before, and `help:capture manager/leases` runs them
alphabetically, which puts `recording-a-renewal` before `renewing-a-lease`. Reset
the sandbox (see Re-seeding), then capture them one by one in this order:

```
lease-statuses managing-leases adding-a-lease editing-a-lease deposit-notice
ending-a-lease-early move-in-out move-out-and-holdovers renewing-a-lease
recording-a-renewal transferring-units unit-offline upcoming-lease expiry-alert-windows
```

`expiry-alert-windows` goes last: it saves a 120-day window, which every lease
shot after it would show.

## Fill values that depend on the date

A `fill` value may use `{date+N}` (`YYYY-MM-DD`) or `{datetime+N}`
(`YYYY-MM-DDT12:00`), N days from the capture day, so a shot that needs a date
inside a notice window stays true whenever it is re-captured. `mt-warn` fills
`{datetime+1}` (a board meeting inside its 48 hours) and `vi-hear` fills
`{datetime+7}` (a hearing inside its 14 days).

## Personas

- **`boardOnly` resident articles use `board_member`**: an owner with a board
  seat at Sunset Condos. `board_president` is a manager with a designation and
  sees manager screens.
- Resident packages and visitors use `tenant` at the condo.
- Apartment resident screens use `apt_tenant`: a Sunset Ridge tenant with a
  lease and unit 101 (added 2026-12-21; `tenant` belongs to the condo only).

## Example data

The demo seed (`pnpm seed:demo`) titles each compliance record as its
requirement ("Annual Budget"), describes it in the requirement's words, and
files it in the category the app itself uses for that requirement. Apartment
units carry floors, and every apartment lease is a whole-month term (so the
lease panel names it instead of saying "Custom term").

`pnpm help:capture:fixtures` adds what the seed does not have, local databases
only, safe to re-run:

- pending packages and an expected visitor (`pk-*`, `vs-*`);
- a move-in checklist (`mio-*`);
- a contract near expiry with bids (`ct-*`);
- an active poll (`poll-vote`);
- a policy with an agent email (`ins-coi`);
- the digest turned on (`dig-card`);
- a pinned announcement outside the demo registry (`dash-ann`, `an-*`), and an
  apartment one (`dash-apt`): demo communities hide the seed's own announcements;
- an access request (`jr-*`) and an ARC submission (`arcr-*`);
- elections (`el-*`, `bal-cast`): it also switches `electionsAttorneyReviewed`
  on for Sunset Condos, with a draft, an open and a closed election;
- a meeting up to five days ahead, still this month (`mt-day`, `mt-detail`), and a past
  meeting with minutes (`mt-past`, `min-list`);
- a community to join, "Sunrise Palms Condominium" (`gs-join-*`): community search
  never lists demo communities, and every seeded community is one;
- a forum thread (`fr-list`), reserve assets (`rv-list`) and a storm report (`st-list`);
- a condo maintenance request (`wo-inbox`, `mr-list`) and a wind-mitigation report (`ins-wind`);
- one compliance record that is owed and overdue (insurance) and one posted late
  (the Q&A sheet), for the compliance and dashboard shots.

The demo seed itself also feeds production's nightly demo reset and the admin
console's demo communities, so anything only a screenshot needs belongs in the
fixtures, not the seed.

## Review every image

Nothing checks a shot against the UI it shows, and a shot can resolve every
selector and still be wrong: an empty state where the step shows a record, a
toast over the control, the wrong community. `media-index.json` records each
shot's capture date (`[width, height, "YYYY-MM-DD"]`). Re-run
`pnpm help:capture <section>/<category>` after changing a screen a guide shows,
then look at every image it wrote.

## Deliberately not captured

- Account deletion and emergency-broadcast undo: capturing them would schedule
  a deletion or send an alert.
- `manager/pm/onboard-community` (`ob-add`, `ob-form`, `ob-plan`): Add Community
  shows only for the portfolio's billing owner while they are a root manager in
  it (`decideAddCommunityAccess`). The demo's billing owner (`pm_admin`) is a
  property manager everywhere, and making it a root would take the root seat
  from a persona other shots and e2e specs use. The steps render as text.
