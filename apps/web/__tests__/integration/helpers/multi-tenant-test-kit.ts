/**
 * Shared multi-tenant integration test kit.
 *
 * Provides DB lifecycle management, actor switching, request builders,
 * response parsing helpers, and seed/teardown utilities that are reused
 * across all multi-tenant integration test files.
 *
 * Cleanup is derived dynamically from seeded data maps — not hardcoded.
 */
import { randomUUID } from 'node:crypto';
import { inArray, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { NextRequest } from 'next/server';
import postgres from 'postgres';
import { describe } from 'vitest';
import type {
  MultiTenantCommunityFixture,
  MultiTenantCommunityKey,
} from '../../fixtures/multi-tenant-communities';
import type { MultiTenantUserFixture, MultiTenantUserKey } from '../../fixtures/multi-tenant-users';
import {
  clearTestAuthState,
  registerTestAuthState,
  runWithTestAuthUserId,
} from '../providers/test-auth-provider';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type DbModule = typeof import('@propertypro/db');

export interface SeededCommunity {
  id: number;
  fixture: MultiTenantCommunityFixture;
}

export interface SeededUser {
  id: string;
  fixture: MultiTenantUserFixture;
  communityId: number;
}

export interface TestKitState {
  dbModule: DbModule;
  db: ReturnType<typeof drizzle>;
  sqlClient: ReturnType<typeof postgres>;
  runSuffix: string;
  communities: Map<MultiTenantCommunityKey, SeededCommunity>;
  users: Map<MultiTenantUserKey, SeededUser>;
  runtimeCleanupUserIds: Set<string>;
  /** Community ids seeded outside `state.communities` (e.g. direct inserts). */
  runtimeCleanupCommunityIds: Set<number>;
  currentActorUserId: string | null;
  /** See `TestAuthState.signedOut`; set via `setSignedOut`, cleared by `setActor*`. */
  signedOut?: boolean;
}

// `compliance_audit_log_append_only_guard` is a database-wide trigger, so test
// cleanup must serialize the brief privileged override across parallel Vitest
// workers. This namespace is reserved for audit-log maintenance only.
//
// A test that locks a table every teardown cascades into (`user_roles`) must
// hold this lock too. Otherwise a teardown in another worker can disable the
// audit trigger, which locks `compliance_audit_log`, then wait on the locked
// table, and the test's own audit inserts wait on that teardown until the lock
// is released.
export const AUDIT_LOG_MAINTENANCE_LOCK_NAMESPACE = 817;
export const AUDIT_LOG_MAINTENANCE_LOCK_KEY = 1;

// ---------------------------------------------------------------------------
// Lifecycle: init / teardown
// ---------------------------------------------------------------------------

/**
 * Initializes the database connection and imports the DB module.
 * Does NOT seed any data — call `seedCommunities` and `seedUsers` for that.
 */
export async function initTestKit(): Promise<TestKitState> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required for integration tests');
  }

  const dbModule = await import('@propertypro/db');
  const sqlClient = postgres(databaseUrl, { prepare: false });
  const db = drizzle(sqlClient);

  const state: TestKitState = {
    dbModule,
    db,
    sqlClient,
    runSuffix: randomUUID().slice(0, 8),
    communities: new Map(),
    users: new Map(),
    runtimeCleanupUserIds: new Set(),
    runtimeCleanupCommunityIds: new Set(),
    currentActorUserId: null,
  };

  registerTestAuthState(state);
  return state;
}

/**
 * Seeds communities from an array of fixtures into the database.
 * Populates `state.communities` for later reference.
 */
export async function seedCommunities(
  state: TestKitState,
  fixtures: readonly MultiTenantCommunityFixture[],
): Promise<void> {
  for (const fixture of fixtures) {
    const [inserted] = await state.db
      .insert(state.dbModule.communities)
      .values({
        name: `${fixture.name} ${state.runSuffix}`,
        slug: `${fixture.slugBase}-${state.runSuffix}`,
        communityType: fixture.communityType,
        timezone: fixture.timezone,
      })
      .returning({ id: state.dbModule.communities.id });

    if (!inserted) {
      throw new Error(`Failed to seed community "${fixture.key}"`);
    }

    state.communities.set(fixture.key, { id: inserted.id, fixture });
  }
}

/**
 * Seeds users and their role assignments from an array of fixtures.
 * Requires communities to already be seeded. Populates `state.users`.
 */
export async function seedUsers(
  state: TestKitState,
  fixtures: readonly MultiTenantUserFixture[],
  unitIds?: Map<MultiTenantUserKey, number>,
): Promise<void> {
  for (const fixture of fixtures) {
    const community = state.communities.get(fixture.communityKey);
    if (!community) {
      throw new Error(
        `Community "${fixture.communityKey}" not seeded before user "${fixture.key}"`,
      );
    }

    const userId = randomUUID();
    state.users.set(fixture.key, {
      id: userId,
      fixture,
      communityId: community.id,
    });

    await state.db.insert(state.dbModule.users).values({
      id: userId,
      email: `${fixture.emailPrefix}+${state.runSuffix}@example.com`,
      fullName: `${fixture.fullName} ${state.runSuffix}`,
      phone: null,
    });

    const scoped = state.dbModule.createScopedClient(community.id);
    await scoped.insert(state.dbModule.userRoles, {
      userId,
      role: fixture.role,
      isUnitOwner: fixture.isUnitOwner,
      displayTitle: fixture.displayTitle,
      designation: fixture.designation ?? null,
      unitId: unitIds?.get(fixture.key) ?? null,
    });
  }
}

/**
 * Tears down all seeded data. Community cascading deletes handle most
 * child rows. Users are in a global table and must be deleted explicitly.
 *
 * The community delete set is the UNION of:
 *  - tracked seeded communities (`state.communities`),
 *  - communities explicitly tracked via `trackCommunityForCleanup`, and
 *  - a run-suffix safety-net sweep of any community whose slug OR name still
 *    carries this run's `runSuffix` — this catches communities seeded by direct
 *    inserts that were never registered in `state.communities` (which would
 *    otherwise leak on every run). The suffix scopes the sweep strictly to THIS
 *    run, so it can never touch another run's or real data.
 *
 * NOTE: this only helps when `afterAll` actually runs. Leaks from a killed worker
 * (timeout/crash) are swept by the `globalSetup` reaper on the next run
 * (`scripts/reap-test-communities.ts`).
 */
export async function teardownTestKit(state: TestKitState): Promise<void> {
  const trackedCommunityIds = [
    ...[...state.communities.values()].map((c) => c.id),
    ...state.runtimeCleanupCommunityIds,
  ];
  const seededUserIds = [...state.users.values()].map((u) => u.id);
  const runtimeUserIds = [...state.runtimeCleanupUserIds];
  const userIds = [...new Set([...seededUserIds, ...runtimeUserIds])];

  const suffixMatch = `%${state.runSuffix}`;

  try {
    // Audited mutations write append-only rows with RESTRICT FKs to their
    // communities. The trigger override is transactional (Postgres rolls it
    // back on failure) and advisory-locked so parallel test teardowns cannot
    // re-enable it between another worker's DISABLE and DELETE statements.
    await state.db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(${AUDIT_LOG_MAINTENANCE_LOCK_NAMESPACE}, ${AUDIT_LOG_MAINTENANCE_LOCK_KEY})`,
      );
      await tx.execute(
        sql`ALTER TABLE compliance_audit_log DISABLE TRIGGER compliance_audit_log_append_only_guard`,
      );

      // Safety-net: sweep any community still tagged with this run's suffix.
      const swept = await tx
        .select({ id: state.dbModule.communities.id })
        .from(state.dbModule.communities)
        .where(
          sql`${state.dbModule.communities.slug} LIKE ${suffixMatch} OR ${state.dbModule.communities.name} LIKE ${suffixMatch}`,
        );

      const communityIds = [
        ...new Set<number>([...trackedCommunityIds, ...swept.map((row) => row.id)]),
      ];

      if (communityIds.length > 0) {
        // Remove the RESTRICT / NO-ACTION children that block the community delete.
        await tx
          .delete(state.dbModule.complianceAuditLog)
          .where(inArray(state.dbModule.complianceAuditLog.communityId, communityIds));
        await tx
          .delete(state.dbModule.provisioningJobs)
          .where(inArray(state.dbModule.provisioningJobs.communityId, communityIds));
        await tx
          .delete(state.dbModule.conversionEvents)
          .where(inArray(state.dbModule.conversionEvents.communityId, communityIds));
        // The e-sign history refuses deletes except a demo community's (0109), and a
        // cascade from the community runs after its row is gone. Mark these demo and
        // remove their requests first: no table lock, so no deadlock with a test
        // in another worker that is writing e-sign rows.
        await tx
          .update(state.dbModule.communities)
          .set({ isDemo: true })
          .where(inArray(state.dbModule.communities.id, communityIds));
        await tx
          .delete(state.dbModule.esignSubmissions)
          .where(inArray(state.dbModule.esignSubmissions.communityId, communityIds));
        // Remaining children cascade on community delete.
        await tx
          .delete(state.dbModule.communities)
          .where(inArray(state.dbModule.communities.id, communityIds));
      }

      await tx.execute(
        sql`ALTER TABLE compliance_audit_log ENABLE TRIGGER compliance_audit_log_append_only_guard`,
      );
    });

    if (userIds.length > 0) {
      try {
        await state.db
          .delete(state.dbModule.users)
          .where(inArray(state.dbModule.users.id, userIds));
      } catch {
        // Best-effort cleanup only; users referenced by append-only audit rows cannot be deleted.
      }
    }
  } finally {
    clearTestAuthState();
    await state.sqlClient.end();
  }
}

export function trackUserForCleanup(state: TestKitState, userId: string): void {
  state.runtimeCleanupUserIds.add(userId);
}

/**
 * Registers a community that was inserted outside `seedCommunities` (e.g. a raw
 * `state.db.insert(communities)` in a test) so `teardownTestKit` deletes it.
 * Prefer this over relying solely on the run-suffix sweep.
 */
export function trackCommunityForCleanup(state: TestKitState, communityId: number): void {
  state.runtimeCleanupCommunityIds.add(communityId);
}

// ---------------------------------------------------------------------------
// Accessor helpers
// ---------------------------------------------------------------------------

export function requireCommunity(state: TestKitState, key: MultiTenantCommunityKey): SeededCommunity {
  const community = state.communities.get(key);
  if (!community) {
    throw new Error(`Community "${key}" has not been seeded`);
  }
  return community;
}

export function requireUser(state: TestKitState, key: MultiTenantUserKey): SeededUser {
  const user = state.users.get(key);
  if (!user) {
    throw new Error(`User "${key}" has not been seeded`);
  }
  return user;
}

// ---------------------------------------------------------------------------
// Actor management
// ---------------------------------------------------------------------------

export function setActor(state: TestKitState, userKey: MultiTenantUserKey): void {
  const user = requireUser(state, userKey);
  state.currentActorUserId = user.id;
  state.signedOut = false;
}

export function setActorById(state: TestKitState, userId: string): void {
  state.currentActorUserId = userId;
  state.signedOut = false;
}

/**
 * Makes the next requests arrive with no session: the shared auth double throws
 * `UnauthorizedError`, as the real `requireAuthenticatedUserId` does. The next
 * `setActor*` call signs back in.
 */
export function setSignedOut(state: TestKitState): void {
  state.currentActorUserId = null;
  state.signedOut = true;
}

export function requireCurrentActor(state: TestKitState): string {
  if (!state.currentActorUserId) {
    throw new Error('Current test actor user ID is not set');
  }
  return state.currentActorUserId;
}

export function runAsActor<T>(
  state: TestKitState,
  userKey: MultiTenantUserKey,
  callback: () => T,
): T {
  const user = requireUser(state, userKey);
  return runWithTestAuthUserId(user.id, callback);
}

// ---------------------------------------------------------------------------
// Request builders
// ---------------------------------------------------------------------------

export function apiUrl(pathname: string): string {
  return `http://localhost:3000${pathname}`;
}

// `body` is optional because callers also build bodyless GET requests through
// this helper; `JSON.stringify(undefined)` yields `undefined`, so NextRequest
// receives no body — identical to what those calls already did at runtime.
export function jsonRequest(
  url: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  body?: Record<string, unknown>,
  headers?: Record<string, string>,
): NextRequest {
  return new NextRequest(url, {
    method,
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

// ---------------------------------------------------------------------------
// Response parsing
// ---------------------------------------------------------------------------

export async function parseJson<T>(response: Response): Promise<T> {
  return response.json() as Promise<T>;
}

// ---------------------------------------------------------------------------
// Row utilities
// ---------------------------------------------------------------------------

export function requireInsertedRow(
  row: Record<string, unknown> | undefined,
  label: string,
): Record<string, unknown> {
  if (!row) {
    throw new Error(`Missing inserted row for ${label}`);
  }
  return row;
}

export function readNumberField(row: Record<string, unknown>, field: string): number {
  const value = row[field];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Expected numeric field "${field}" but received ${String(value)}`);
  }
  return value;
}

export function mapValueOrThrow<K extends string, V>(map: Map<K, V>, key: K, label: string): V {
  const value = map.get(key);
  if (value === undefined) {
    throw new Error(`Missing ${label} for key "${key}"`);
  }
  return value;
}

// ---------------------------------------------------------------------------
// Environment helpers
// ---------------------------------------------------------------------------

/**
 * Asserts that DATABASE_URL is set when running in CI.
 * Call at module scope in each integration test file so the suite
 * fails fast rather than silently skipping in CI.
 */
export function requireDatabaseUrlInCI(suiteName: string): void {
  if (process.env.CI && !process.env.DATABASE_URL) {
    throw new Error(`${suiteName} requires DATABASE_URL in CI`);
  }
}

/**
 * Returns `describe` when DATABASE_URL is set, `describe.skip` otherwise.
 * Centralises the skip-when-no-DB pattern used by every integration suite.
 */
// Return type is `typeof describe.skip` (vitest's ChainableSuiteAPI) rather than
// `typeof describe` (SuiteAPI): SuiteAPI adds `skipIf`/`runIf`, which the `.skip`
// branch does not carry. Both branches satisfy the chainable shape.
export function getDescribeDb(): typeof describe.skip {
  return process.env.DATABASE_URL ? describe : describe.skip;
}
