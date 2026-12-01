import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { reportSourcemapUpload } from '../report-sourcemap-upload';

const ok = (runtime: string) =>
  `[@sentry/nextjs - ${runtime}] Info: Successfully uploaded source maps to Sentry`;
const ALL_OK = ['Node.js', 'Edge', 'Client'].map(ok);

let dir: string;
let log: string;

const output = () =>
  [...vi.mocked(console.log).mock.calls].map((c) => String(c[0])).join('\n');
const run = (lines: string[]) => {
  writeFileSync(log, lines.join('\n'));
  return reportSourcemapUpload(log);
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sourcemap-upload-'));
  log = join(dir, 'build.log');
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe('reportSourcemapUpload', () => {
  it('passes (0) when all three runtimes uploaded, with or without a Turbo prefix and colours', () => {
    expect(run(ALL_OK)).toBe(0);
    expect(run(ALL_OK.map((l) => `\u001b[34m@propertypro/web:build: \u001b[0m${l}`))).toBe(0);
    expect(output()).not.toContain('::warning');
  });

  it('warns (1) and names the runtime that did not upload', () => {
    expect(run([ok('Node.js'), ok('Edge')])).toBe(1);
    expect(output()).toMatch(/^::warning .*Client/m);
    expect(output()).not.toMatch(/Edge/);
  });

  it('says the upload was rejected when the plugin logged an error', () => {
    expect(
      run(["[@sentry/nextjs - Client] Error: An error occurred. Couldn't finish all operations: Error", 'error: API request failed']),
    ).toBe(1);
    expect(output()).toContain('rejected');
  });

  it('says the upload was skipped when the plugin logged nothing at all', () => {
    expect(run(['Creating an optimized production build ...'])).toBe(1);
    expect(output()).toContain('skipped');
  });

  it('does not repeat log text into the annotation', () => {
    run(["[@sentry/nextjs - Client] Error: Couldn't finish all operations: token=abc123"]);
    expect(output()).not.toContain('abc123');
  });

  it('REFUSES (2) when the build log is missing or empty', () => {
    expect(reportSourcemapUpload(log)).toBe(2);
    expect(run([''])).toBe(2);
  });
});

/**
 * The log the report reads is written by piping `vercel build` into tee. GitHub's
 * default shell has no pipefail, so without `shell: bash` a FAILED build would exit
 * 0 through tee and the job would go on to deploy whatever was on disk.
 */
describe('deploy.yml build steps', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const workflow = readFileSync(join(here, '../../.github/workflows/deploy.yml'), 'utf8');
  const steps = workflow.split(/^ {6}- name: /m).slice(1);
  const builds = steps.filter((s) => /run:.*vercel build /.test(s));

  it('finds both production builds', () => {
    expect(builds).toHaveLength(2);
  });

  it('keeps a failed build failing: every piped build step sets shell: bash', () => {
    for (const step of builds) {
      expect(step).toMatch(/vercel build .*2>&1 \| tee "\$RUNNER_TEMP\/vercel-build\.log"/);
      expect(step).toMatch(/^ {8}shell: bash$/m);
    }
  });

  it('follows each build with the leak check, then a report that cannot block the deploy', () => {
    for (const b of builds) {
      const [leak, report] = steps.slice(steps.indexOf(b) + 1);
      expect(leak).toMatch(/^Refuse to deploy browser source maps/);
      expect(leak).not.toContain('continue-on-error');
      expect(report).toContain('scripts/report-sourcemap-upload.ts');
      expect(report).toMatch(/^ {8}continue-on-error: true$/m);
    }
  });

  it('forces every task to run, because a Turbo cache hit replays an old upload message', () => {
    for (const step of builds) expect(step).toMatch(/^ {10}TURBO_FORCE: 'true'$/m);
  });

  it('masks the Sentry token, which reaches the log through vercel pull rather than secrets.*', () => {
    const pulls = steps.filter((s) => /run:.*vercel pull /.test(s));
    expect(pulls).toHaveLength(2);
    for (const p of pulls) {
      expect(steps[steps.indexOf(p) + 1]).toMatch(/add-mask.*\.vercel\/\.env\.production\.local/s);
    }
  });
});

/** Runs the shell the workflow runs, so the two blocking steps are tested and not just matched. */
describe('deploy.yml shell steps, executed', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const workflow = readFileSync(join(here, '../../.github/workflows/deploy.yml'), 'utf8');
  const scriptOf = (name: string): string => {
    const step = workflow.split(/^ {6}- name: /m).find((s) => s.startsWith(name));
    const body = step?.split(/^ {8}run: \|\n/m)[1];
    if (!body) throw new Error(`no run block for "${name}"`);
    return body.split('\n').filter((l) => l.startsWith('          ')).map((l) => l.slice(10)).join('\n');
  };
  const sh = (name: string) =>
    spawnSync('bash', ['-e', '-c', scriptOf(name)], { cwd: dir, encoding: 'utf8' });

  const LEAK = 'Refuse to deploy browser source maps';
  const MASK = 'Mask the Sentry token';
  const chunk = (file: string) => {
    mkdirSync(join(dir, '.vercel/output/static/_next/static/chunks'), { recursive: true });
    writeFileSync(join(dir, '.vercel/output/static/_next/static/chunks', file), 'x');
  };

  it('lets a build with no browser maps through', () => {
    chunk('a.js');
    expect(sh(LEAK).status).toBe(0);
  });

  it('refuses a build that still holds a browser map', () => {
    chunk('a.js');
    chunk('a.js.map');
    const r = sh(LEAK);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('::error');
  });

  it('refuses when there is nothing to check', () => {
    expect(sh(LEAK).status).not.toBe(0);
    mkdirSync(join(dir, '.vercel/output/static/_next'), { recursive: true });
    expect(sh(LEAK).status).not.toBe(0);
  });

  it('masks the pulled token and nothing else, and copes with it being absent', () => {
    mkdirSync(join(dir, '.vercel'), { recursive: true });
    const env = join(dir, '.vercel/.env.production.local');
    writeFileSync(env, 'SENTRY_ORG="acme"\nSENTRY_AUTH_TOKEN="sntrys_abc=="\n');
    expect(sh(MASK).stdout).toBe('::add-mask::sntrys_abc==\n');
    writeFileSync(env, 'SENTRY_AUTH_TOKEN=""\n');
    expect(sh(MASK)).toMatchObject({ status: 0, stdout: '' });
  });
});
