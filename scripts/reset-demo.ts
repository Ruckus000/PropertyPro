/* eslint-disable no-console -- CLI script; console output is intentional */

/**
 * P4-61 Demo Reset Script
 *
 * Deletes all data in demo communities and re-seeds from scratch.
 * Uses service-role access (bypasses RLS). Idempotent — safe to run repeatedly.
 *
 * Usage:
 *   pnpm reset:demo
 *   # or with env wrapper:
 *   scripts/with-env-local.sh pnpm reset:demo
 */
import { pathToFileURL } from 'node:url';
import { sql } from '@propertypro/db/filters';
// AUTHZ: CLI/seed script — runs out-of-band of tenant scoping with explicit operator authorization.
import { closeUnscopedClient, createUnscopedClient } from '@propertypro/db/unsafe';
// AUTHZ: operator reset script — service-role storage cleanup for the demo communities' seeded files; never runs in a request
import { createAdminClient } from '@propertypro/db/supabase/admin';
import { SEED_DOCUMENTS_BUCKET } from '@propertypro/db/seed/seed-community';
import { DEMO_COMMUNITIES, DEMO_USERS } from './config/demo-data';
import { resolveDemoCommunityIds, runSeedSafetyChecks } from './lib/seed-safety';
import { extractRows } from './lib/extract-rows';
import { runDemoSeed } from './seed-demo';

const db = createUnscopedClient();

/**
 * FK-safe deletion order for the demo-owned tables that the seed depends on.
 * This intentionally does not try to vacuum every tenant table in the product:
 * demo reset now preserves communities, users, and append-only audit rows, then
 * re-normalizes the mutable demo data that must be reseeded.
 *
 * IMPORTANT: Keep documents before categories, leases before units, and child
 * tables before parents so reset stays deterministic under dirty DB state.
 */
const DEMO_RESET_TABLE_DELETION_ORDER = [
  // Phase 1 — leaf tables
  'announcement_delivery_log',
  'assessment_line_items',
  'contract_bids',
  'emergency_broadcast_recipients',
  'esign_events',
  'esign_signers',
  'maintenance_comments',
  'meeting_documents',
  'notification_digest_queue',
  'violation_fines',

  // Phase 2 — parent tables
  // After violation_fines, which points at it. The balance a resident sees is
  // the sum of these rows, so a row the demo's users posted (a payment, an
  // adjustment) must not outlive the line items the seed re-creates.
  'ledger_entries',
  'emergency_broadcasts',
  'esign_consent',
  'esign_submissions',
  'leases', // self-ref FK nulled before delete
  'maintenance_requests',
  'notification_preferences',
  'user_roles',
  'invitations',
  'violations',
  'assessments',
  'esign_templates',
  'compliance_checklist_items',
  'announcements',
  'documents',
  'document_categories',
  'meetings',
  'units',
  'provisioning_jobs',
  // The website, so the seed's applyLookAtCreation (a no-op on a site with
  // published sections) puts the demo back on its suggested look every night.
  // Its publish history and schedules go too: they name the deleted pages, so
  // a pre-reset version could only be refused on restore.
  // ponytail: a drafted look loses its look fields to the look's live write,
  // but drafted custom CSS survives the reset. Trigger: a demo shows custom CSS
  // it did not reset to.
  'site_blocks',
  'site_page_redirects',
  'site_pages',
  'site_publish_snapshots',
  'site_publish_schedules',

  // Phase 3 — standalone metadata
  'demo_seed_registry',
] as const;

const APPEND_ONLY_TABLES = ['compliance_audit_log'] as const;

interface ResetStats {
  table: string;
  deleted: number;
}

interface DemoResetOptions {
  syncAuthUsers?: boolean;
}

async function resolveExistingResetTables(): Promise<string[]> {
  const expectedTables = [...DEMO_RESET_TABLE_DELETION_ORDER, ...APPEND_ONLY_TABLES];
  const rows = await db.execute(sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name IN (${sql.join(expectedTables.map((table) => sql`${table}`), sql`, `)})
    ORDER BY table_name
  `);

  const existingTables = new Set(extractRows<{ table_name: string }>(rows).map((row) => row.table_name));
  const missing = expectedTables.filter((table) => !existingTables.has(table));

  if (missing.length > 0) {
    console.warn(`[reset-demo] Skipping missing reset tables: ${missing.join(', ')}`);
  }

  return DEMO_RESET_TABLE_DELETION_ORDER.filter((table) => existingTables.has(table));
}

async function countRowsByCommunity(table: string, communityIds: number[]): Promise<number> {
  const idList = sql.join(communityIds.map((id) => sql`${id}`), sql`, `);
  const result = await db.execute<{ count: number | string }>(sql`
    SELECT COUNT(*)::int AS count
    FROM ${sql.identifier(table)}
    WHERE community_id IN (${idList})
  `);

  const rows = extractRows<{ count: number | string }>(result);
  return Number(rows[0]?.count ?? 0);
}

async function deleteTenantData(
  communityIds: number[],
  tables: string[],
): Promise<ResetStats[]> {
  if (communityIds.length === 0) {
    return [];
  }

  const stats: ResetStats[] = [];
  const idList = sql.join(communityIds.map((id) => sql`${id}`), sql`, `);

  // Null out self-referential FK on leases before deleting
  if (tables.includes('leases')) {
    await db.execute(sql`
      UPDATE leases SET previous_lease_id = NULL
      WHERE community_id IN (${idList}) AND previous_lease_id IS NOT NULL
    `);
  }

  for (const table of tables) {
    const result = await db.execute(sql`
      DELETE FROM ${sql.identifier(table)}
      WHERE community_id IN (${idList})
    `);

    // postgres-js uses .count for affected rows, not .rowCount
    const count = (result as unknown as { count: number | null }).count ?? 0;

    stats.push({ table, deleted: count });
  }

  return stats;
}

async function countAppendOnlyRows(communityIds: number[]): Promise<number> {
  if (communityIds.length === 0) {
    return 0;
  }

  const rows = await db.execute(sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = ${APPEND_ONLY_TABLES[0]}
  `);
  const tableExists = extractRows<{ table_name: string }>(rows).length > 0;
  if (!tableExists) {
    return 0;
  }

  return countRowsByCommunity(APPEND_ONLY_TABLES[0], communityIds);
}

async function collectResiduals(
  communityIds: number[],
  tables: string[],
): Promise<ResetStats[]> {
  const residuals: ResetStats[] = [];

  for (const table of tables) {
    residuals.push({
      table,
      deleted: await countRowsByCommunity(table, communityIds),
    });
  }

  return residuals.filter((entry) => entry.deleted > 0);
}

async function deleteTenantDataUntilClean(
  communityIds: number[],
  tables: string[],
): Promise<ResetStats[]> {
  const combined = new Map<string, number>();

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const stats = await deleteTenantData(communityIds, tables);
    for (const stat of stats) {
      combined.set(stat.table, (combined.get(stat.table) ?? 0) + stat.deleted);
    }

    const residuals = await collectResiduals(communityIds, tables);
    if (residuals.length === 0) {
      return tables.map((table) => ({ table, deleted: combined.get(table) ?? 0 }));
    }

    if (attempt < 2) {
      console.warn(
        `[reset-demo] Residual demo rows remain after cleanup pass ${attempt}; retrying targeted delete (${residuals
          .map((entry) => `${entry.table}=${entry.deleted}`)
          .join(', ')})`,
      );
    } else {
      throw new Error(
        `[reset-demo] Residual demo rows remain after cleanup: ${residuals
          .map((entry) => `${entry.table}=${entry.deleted}`)
          .join(', ')}`,
      );
    }
  }

  return tables.map((table) => ({ table, deleted: combined.get(table) ?? 0 }));
}

/**
 * Remove the starter-form PDFs the seed stores for each demo community
 * (`communities/{id}/esign-starters/demo-*.pdf`). Best effort: the seed
 * overwrites them at a fixed path, so a file left behind is harmless, and a
 * storage error must not stop the reset.
 */
async function removeSeededStarterFiles(communityIds: number[]): Promise<void> {
  const admin = createAdminClient();
  for (const communityId of communityIds) {
    const folder = `communities/${communityId}/esign-starters`;
    try {
      const listed = await admin.storage.from(SEED_DOCUMENTS_BUCKET).list(folder, { limit: 100, search: 'demo-' });
      if (listed.error) throw new Error(listed.error.message);
      const paths = (listed.data ?? [])
        .filter((file) => file.name.startsWith('demo-') && file.name.endsWith('.pdf'))
        .map((file) => `${folder}/${file.name}`);
      if (paths.length === 0) continue;
      const removed = await admin.storage.from(SEED_DOCUMENTS_BUCKET).remove(paths);
      if (removed.error) throw new Error(removed.error.message);
      console.log(`[reset-demo] Removed ${paths.length} seeded starter file(s) for community ${communityId}`);
    } catch (error) {
      console.warn(
        `[reset-demo] Could not remove seeded starter files for community ${communityId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}

export async function runDemoReset(options: DemoResetOptions = {}): Promise<void> {
  const startTime = Date.now();
  const syncAuthUsers = options.syncAuthUsers ?? false;
  console.log('[reset-demo] Starting demo reset...');

  const resetTables = await resolveExistingResetTables();

  const communityIds = await resolveDemoCommunityIds(
    db,
    DEMO_COMMUNITIES.map((c) => c.slug),
  );
  console.log(`[reset-demo] Found ${communityIds.length} demo communities (IDs: ${communityIds.join(', ') || 'none'})`);

  if (communityIds.length > 0) {
    const appendOnlyRows = await countAppendOnlyRows(communityIds);
    if (appendOnlyRows > 0) {
      console.log(
        `[reset-demo] Preserving ${appendOnlyRows} append-only compliance audit row(s) and keeping demo communities/users in place`,
      );
    }

    const stats = await deleteTenantDataUntilClean(communityIds, resetTables);
    const totalDeleted = stats.reduce((sum, s) => sum + s.deleted, 0);
    console.log(`[reset-demo] Deleted ${totalDeleted} rows across ${stats.length} tables`);
    for (const s of stats) {
      if (s.deleted > 0) {
        console.log(`[reset-demo]   ${s.table}: ${s.deleted} rows`);
      }
    }
    await removeSeededStarterFiles(communityIds);
  }

  console.log('[reset-demo] Re-seeding demo data...');
  await runDemoSeed({ syncAuthUsers });

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`[reset-demo] Reset complete in ${elapsed}s`);
}

async function main(): Promise<void> {
  // Resolve-only mode: by the time main() runs, every static import in the
  // seed graph (including apps/web `@/` aliases) has already been resolved. CI
  // uses this to verify the real `pnpm reset:demo` invocation loads cleanly
  // without touching the database. See .github/workflows/ci.yml.
  if (process.env.PROPERTYPRO_SEED_RESOLVE_ONLY === '1') {
    console.log('[reset-demo] resolve-only: import graph loaded OK, skipping reset');
    await closeUnscopedClient();
    return;
  }
  try {
    await runSeedSafetyChecks({
      databaseUrl: process.env.DATABASE_URL ?? '',
      db,
      demoEmails: DEMO_USERS.map((user) => user.email),
    });
    await runDemoReset({ syncAuthUsers: true });
  } finally {
    await closeUnscopedClient();
  }
}

const isEntrypoint = process.argv[1]
  ? import.meta.url === pathToFileURL(process.argv[1]).href
  : false;

if (isEntrypoint) {
  main().catch((error) => {
    console.error('[reset-demo] Reset failed:', error);
    process.exitCode = 1;
  });
}
