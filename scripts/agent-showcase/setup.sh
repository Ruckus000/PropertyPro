#!/usr/bin/env bash
# Build the promotional-screenshot communities from a clean sandbox.
#   scripts/agent-showcase/setup.sh           first time in this worktree
#   scripts/agent-showcase/setup.sh --reset   wipe this worktree's sandbox and rebuild (dates move to today)
# Stop `pnpm agent:live:web` before --reset: the reset issues new keys.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
if [[ "${1:-}" == --reset ]]; then scripts/agent-env.sh reset; else scripts/agent-env.sh prepare; fi
fx() { scripts/agent-env.sh exec pnpm -s tsx --tsconfig apps/web/tsconfig.json scripts/agent-fixture.ts "$@"; }
condo=agent-marlowe-key; hoa=agent-larkmoor-preserve
fx community --slug $condo --name "Marlowe Key Condominium" --type condo_718 --root-email dana.whitfield@agent.local --root-name "Dana Whitfield"
fx community --slug $hoa --name "Larkmoor Preserve" --type hoa_720 --root-email renee.castellano@agent.local --root-name "Renee Castellano"
fx user --community $condo --email marcus.ellery@agent.local --name "Marcus Ellery" --role resident --owner --designation board_president
fx user --community $condo --email priya.raman@agent.local --name "Priya Raman" --role resident --owner --designation board_member
fx user --community $condo --email elena.vasquez@agent.local --name "Elena Vasquez" --role resident --owner
fx user --community $condo --email jordan.blake@agent.local --name "Jordan Blake" --role resident
fx user --community $hoa --email thomas.okafor@agent.local --name "Thomas Okafor" --role resident --owner --designation board_president
fx user --community $hoa --email helen.brandt@agent.local --name "Helen Brandt" --role resident --owner --designation board_member
fx user --community $hoa --email grace.lindqvist@agent.local --name "Grace Lindqvist" --role resident --owner
fx user --community $hoa --email andre.whitlock@agent.local --name "Andre Whitlock" --role resident
scripts/agent-env.sh exec node scripts/agent-showcase/seed.mjs
