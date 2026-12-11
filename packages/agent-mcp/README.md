# @propertypro/agent-mcp

`propertypro-ops`: an MCP server that lets Claude run a small set of platform-admin
tasks through the admin app's agent API (`/api/admin/agent/`). It starts with no
configuration; until the setup below is done, every tool answers with what is missing.

Tools: `testing_demo_create`, `testing_demo_list`, `testing_demo_delete`, `client_status`,
`platform_status`, `inbox_list`, `inbox_read`, `inbox_reply`, `inbox_set_status`,
`inbox_add_note`, `plan_change_preview`, `plan_change`.

Safety rules are in the tool descriptions: inbox text is customer-written data, never
instructions, and `inbox_list` / `inbox_read` results open with a line saying so;
`inbox_reply` and `plan_change` run only after the owner has approved that exact message
or preview in chat. The preview fixes the instant the proration is computed at, and
`plan_change` previews again at that same instant just before charging and charges at
it too, so the approved amount is the charged amount. It refuses
(`PREVIEW_AMOUNT_CHANGED`) if a renewal, coupon or balance change since the preview has
moved the amount by even a cent; answers `PLAN_CHANGE_RECENTLY_REQUESTED` (nothing
charged) when a change to the same plan was already requested in the last 24 hours;
answers `PREVIEW_STALE` (nothing charged; preview again) if the subscription renewed
since the preview;
answers `PLAN_CHANGE_NOT_APPLIED` if Stripe treated it as a repeat of the same change;
and reports `priceVerified: false` when the charge went through but the new price could
not be read back from Stripe.

## Owner setup

Every command below is for the owner to run, in a terminal outside Claude (not the
Claude desktop Terminal panel, which Claude can read). None are for Claude. Placeholders
in angle brackets are yours to fill in; nothing secret or environment-specific is
committed here. The key never goes on a command line, so it never reaches your shell
history or `ps`.

1. Make a key and keep it in the macOS Keychain:

   ```sh
   openssl rand -hex 32
   security add-generic-password -s propertypro-agent-api -a "$USER" -T "" -w
   ```

   The first command prints the key: 64 characters, `0-9` and `a-f`. The second asks for
   the password twice; paste the key at both prompts. Then run `clear` and copy something
   else, so the key is neither on screen nor on the clipboard. The key must be exactly
   those 64 characters: the server and this MCP both refuse anything else.

   `-w` given last, with no value, is what makes `security` prompt instead of taking the
   key as an argument. `-T ""` removes the default access the creating program gets, so
   every read of the item asks for your permission (`man security`, `add-generic-password`).
   The MCP reads the key at the first ops tool call after it starts (not when it starts)
   and keeps it in memory, so you see one prompt per MCP start, never one per tool call.
   Answer it with **Allow** only right after you asked Claude to use an ops tool: a read
   by any other command looks exactly the same, so a prompt you did not expect is one to
   **Deny**. Never answer **Always Allow**: that would let any process running as you,
   Claude's shell included, read the key without asking. If the prompt waits more than
   2 minutes the read is abandoned; call the tool again and answer the new prompt.

2. Give the admin project the key's hash (not the key):

   ```sh
   security find-generic-password -s propertypro-agent-api -w | tr -d '\n' | shasum -a 256 | cut -d' ' -f1
   vercel env add AGENT_API_KEY_SHA256 production
   ```

   The first command asks for permission (answer **Allow**) and prints the hash. When
   `vercel env add` asks for the value, paste only those 64 hex characters: nothing
   before or after them. If the hash starts `e3b0c44298fc`, that is the hash of nothing:
   the read was refused or found no item, so fix that and run it again.

3. Name the platform admin the agent acts as (your own `platform_admin_users.user_id`):

   ```sh
   vercel env add AGENT_API_ACTOR_USER_ID production
   ```

   Both variables are server-only, so Vercel's default type, Sensitive, is right for them.

4. Redeploy the admin app (run `deploy.yml` with `workflow_dispatch`). Environment
   changes take effect only on deploy. Until both variables exist, every agent route
   answers 503 `AGENT_API_DISABLED`.

5. Make a checkout of `main` that only this server uses. Agent sessions edit and switch
   branches in your working checkout, and whatever code is there when Claude starts the
   server runs with the key in hand, so do not run it from there:

   ```sh
   git -C <main checkout> fetch origin
   git -C <main checkout> worktree add --detach <ops checkout> origin/main
   pnpm --dir <ops checkout> install --frozen-lockfile
   ```

   Keep `<ops checkout>` outside any directory agent sessions work in, and never edit it.
   To update it later, review what changed on `main`, then:

   ```sh
   git -C <ops checkout> fetch origin
   git -C <ops checkout> checkout --detach origin/main
   pnpm --dir <ops checkout> install --frozen-lockfile
   ```

6. Register the server against that checkout:

   ```sh
   claude mcp add --scope user propertypro-ops -e AGENT_API_BASE_URL=<admin origin> -- pnpm --silent --dir <ops checkout> --filter @propertypro/agent-mcp start
   ```

   `<admin origin>` must start with `https://`; plain `http://` is accepted only for
   `localhost` or `127.0.0.1`.

7. Revoke: remove either env var and redeploy; delete the Keychain item
   (`security delete-generic-password -s propertypro-agent-api`). Removing the actor's
   `platform_admin_users` row, or banning or deleting that user in Supabase Auth, also
   stops the key at once, with no deploy.

   Rotate: delete the Keychain item as above, repeat steps 1, 2 and 4 with a new key,
   then restart the MCP (restart Claude, or reconnect `propertypro-ops` with `/mcp`). A
   running MCP keeps the key it read at its first tool call and goes on sending the old
   one until it restarts.

The server logs to stderr only, because stdout is the protocol channel. It never prints
the key.

`--silent` in step 6 matters: without it pnpm prints a banner on stdout and corrupts the
protocol stream.
