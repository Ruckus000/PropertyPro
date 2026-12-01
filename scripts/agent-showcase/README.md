# Showcase data for promotional screenshots

Two fictional communities in this worktree's local sandbox. Nothing here touches
production, staging or `.env.local`. People, vendors, insurers, phone numbers
(555-01xx) and email domains (`.example`, `example.com`) are invented.

    scripts/agent-showcase/setup.sh            # first time in a worktree
    pnpm agent:live:web                        # prints the URL
    node scripts/agent-showcase/capture.mjs showcase-screenshots --base http://localhost:PORT

Every date is relative to today. The "next year's budget" story reads best from October to
December. To refresh them later, stop the web server and run
`scripts/agent-showcase/setup.sh --reset`. `seed.mjs` refuses to run twice: the audit log
is append-only, so its old entries would point at records that were replaced.

Sign in at `http://localhost:PORT/dev/agent-login?email=<login>@agent.local`.
Owners, tenants and board members land on the mobile home; on a desktop, go on to `/dashboard?communityId=<id>`.

| Community | Login | Who |
|---|---|---|
| Marlowe Key Condominium (§718, 72 units, Sarasota) | `dana.whitfield` | Manager (root) |
| | `marcus.ellery` | Owner, board president |
| | `priya.raman` | Owner, board member (treasurer) |
| | `elena.vasquez` | Owner, unit 804 |
| | `jordan.blake` | Tenant, unit 307 |
| Larkmoor Preserve (§720, 118 homes, Lakeland) | `renee.castellano` | Manager (root) |
| | `thomas.okafor` | Owner, board president |
| | `helen.brandt` | Owner, board member (ARC chair) |
| | `grace.lindqvist` | Owner, 118 Heron Loop |
| | `andre.whitlock` | Tenant, 623 Cypress Bend |

The four legally gated features (online payments, fines, SMS, elections) are left off.

`capture.mjs` changes three things for presentation: it hides the Next.js badge,
shows `<name>.getpropertypro.com` in place of the sandbox address, and closes the
setup reminders.
