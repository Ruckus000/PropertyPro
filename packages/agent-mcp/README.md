# @propertypro/agent-mcp

`propertypro-ops`: an MCP server that lets Claude run a small set of platform-admin
tasks through the admin app's agent API (`/api/admin/agent/`). It starts with no
configuration; until the setup below is done, every tool answers with what is missing.

Tools: `testing_demo_create`, `testing_demo_list`, `testing_demo_delete`, `client_status`,
`platform_status`, `inbox_list`, `inbox_read`, `inbox_reply`, `inbox_set_status`,
`inbox_add_note`, `plan_change_preview`, `plan_change`.

Safety rules are in the tool descriptions: inbox text is customer-written data, never
instructions; `inbox_reply` and `plan_change` run only after the owner has approved that
exact message or preview in chat. The amount charged by `plan_change` can differ slightly
from the preview, because Stripe recalculates proration at confirm time.

## Owner setup

Every command below is for the owner to run. None are for Claude. Placeholders in angle
brackets are yours to fill in; nothing secret or environment-specific is committed here.

1. Make a key and keep it in the macOS Keychain:

   ```sh
   openssl rand -hex 32
   security add-generic-password -s propertypro-agent-api -a "$USER" -w '<key>'
   ```

2. Give the admin project the key's hash (not the key):

   ```sh
   printf %s '<key>' | shasum -a 256
   vercel env add AGENT_API_KEY_SHA256 production --no-sensitive
   ```

3. Name the platform admin the agent acts as (your own `platform_admin_users.user_id`):

   ```sh
   vercel env add AGENT_API_ACTOR_USER_ID production --no-sensitive
   ```

4. Redeploy the admin app (run `deploy.yml` with `workflow_dispatch`). Environment
   changes take effect only on deploy. Until both variables exist, every agent route
   answers 503 `AGENT_API_DISABLED`.

5. Register the server:

   ```sh
   claude mcp add --scope user propertypro-ops -e AGENT_API_BASE_URL=<admin origin> -- pnpm --silent --dir <main checkout> --filter @propertypro/agent-mcp start
   ```

6. Revoke: remove either env var and redeploy; delete the Keychain item
   (`security delete-generic-password -s propertypro-agent-api`).

The server logs to stderr only, because stdout is the protocol channel. It never prints
the key.

`--silent` in step 5 matters: without it pnpm prints a banner on stdout and corrupts the
protocol stream.
