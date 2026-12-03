/**
 * Every column reference in the export registry must RESOLVE.
 *
 * ── Why this is its own file ──
 *
 * `table-registry-coverage.test.ts` cannot make this assertion. It stubs every
 * drizzle table with a Proxy that returns a marker for ANY property, so
 * `userRoles.deletedAt` is defined there whether or not the column exists. Its
 * own comment warns that a bare-Symbol mock makes every reference silently
 * `undefined` — "which is how a mock stops resembling the thing it mocks" — and
 * the Proxy is that same failure inverted: every reference is silently DEFINED.
 * Adding this check there passes unconditionally. It was tried; it did.
 *
 * So this file imports the REAL tables and mocks nothing.
 *
 * ── The bug it exists to prevent ──
 *
 * `auditColumns()` referenced `table.deletedAt` unconditionally. `user_roles`
 * and `meeting_documents` have no such column, so `col()` received `undefined`,
 * the projection carried an undefined value, and the read threw
 * "Cannot convert undefined or null to object". The worker catches per-table on
 * purpose — one unreadable table must not cost an association its other twenty
 * — so the job still completed as `ready` with the failure buried in
 * `manifest.warnings`. From outside it looked like a clean export.
 *
 * `user_roles` is the one that mattered: "who held which role, and any board
 * designation", the record a §718.111(12) dispute turns on. It had never
 * appeared in an archive.
 *
 * Broader than that bug on purpose — it also catches a typo in an explicit call
 * such as `col('userId', 'User ID', userRoles.usreId)`, which fails the same
 * silent way.
 */
import { describe, expect, it } from 'vitest';

// The registry's barrel reaches drizzle.ts, which THROWS at module load when
// DATABASE_URL is unset. Nothing here connects — the client is only
// constructed — but the variable has to exist. localci sets it for every vitest
// step; this default keeps a bare `pnpm test` working too.
process.env.DATABASE_URL ??=
  'postgresql://postgres:postgres@localhost:5432/propertypro_stub';

const { EXPORT_TABLES } = await import('@/lib/services/export/table-registry');
const esignTables = await import('@propertypro/db');

describe('export table registry — column references', () => {
  it('resolves every column on every table', () => {
    const unresolved: string[] = [];
    for (const spec of EXPORT_TABLES) {
      for (const column of spec.columns) {
        if (column.column === undefined || column.column === null) {
          unresolved.push(`${spec.tableName}.${column.key}`);
        }
      }
    }

    // Every offender at once: failing on the first would hide the rest, and
    // this bug came in pairs.
    expect(unresolved, 'column references that resolve to undefined').toEqual([]);
  });

  it('examined a non-empty registry, so the check above cannot pass vacuously', () => {
    // A registry that failed to import satisfies an empty for-loop perfectly.
    expect(EXPORT_TABLES.length).toBeGreaterThan(20);
    const columnCount = EXPORT_TABLES.reduce((n, s) => n + s.columns.length, 0);
    expect(columnCount).toBeGreaterThan(100);
  });

  // A manager's choice to keep an agenda off the website is part of the
  // meeting record, so the archive carries it.
  it('exports whether each meeting agenda is on the public website', () => {
    const spec = EXPORT_TABLES.find((t) => t.tableName === 'meetings');
    expect(spec?.columns.find((c) => c.key === 'agendaPublished')).toMatchObject({ label: 'Agenda On Website' });
  });

  // Which consent wording someone agreed to is part of the consent (0109).
  it('exports the version of the wording each e-sign consent agreed to', () => {
    const spec = EXPORT_TABLES.find((t) => t.tableName === 'esign_consent');
    expect(spec?.columns.find((c) => c.key === 'consentVersion')).toMatchObject({ label: 'Consent Version' });
  });

  it('exports posted documents only — drafts are managers-only and not records yet', () => {
    const spec = EXPORT_TABLES.find((t) => t.tableName === 'documents');
    expect(spec?.rowFilter, 'documents export has no draft filter').toBeDefined();
  });

  // A signing link is `/sign/<externalId>/<slug>`, so either one with the other is a credential.
  it('exports E-Sign requests without links, codes or signed values', () => {
    const keys = (name: string) => EXPORT_TABLES.find((t) => t.tableName === name)?.columns.map((c) => c.key) ?? [];
    expect(keys('esign_submissions')).toContain('documentHash');
    expect(keys('esign_signers')).toContain('completedAt');
    const leaked = ['esign_submissions', 'esign_signers', 'esign_events', 'esign_consent', 'esign_templates']
      .flatMap((name) => keys(name).map((key) => `${name}.${key}`))
      .filter((key) => /externalId|slug|code(Hash|ExpiresAt|SentAt)|accessToken|signedValues|prefilled|sourceDocumentPath|fieldsSchema/.test(key));
    expect(leaked).toEqual([]);
  });

  it('exports e-sign event details as text, not as an object the CSV cannot print', () => {
    const spec = EXPORT_TABLES.find((t) => t.tableName === 'esign_events');
    const details = spec?.columns.find((c) => c.key === 'eventData');
    const { esignEvents } = esignTables;
    expect(details?.column).toBeDefined();
    expect(details?.column, 'the raw jsonb column prints as [object Object]').not.toBe(esignEvents.eventData);
  });
});
