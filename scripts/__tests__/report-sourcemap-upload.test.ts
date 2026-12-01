import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

  it('follows each build with a report that cannot block the deploy', () => {
    const reports = steps.filter((s) => s.includes('scripts/report-sourcemap-upload.ts'));
    expect(reports).toHaveLength(2);
    for (const step of reports) expect(step).toMatch(/^ {8}continue-on-error: true$/m);
    builds.forEach((b) => expect(steps[steps.indexOf(b) + 1]).toContain('report-sourcemap-upload'));
  });
});
