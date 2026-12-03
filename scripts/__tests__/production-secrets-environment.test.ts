/**
 * Production secrets are `Production` environment secrets, and only `main` may use
 * that environment. A job sees an environment secret only if it names the
 * environment: one that does not gets an empty string, with no error. These tests
 * fail when a workflow job reads a production secret without naming it.
 *
 * The list of production secrets is docs/DEPLOYMENT.md §3's table, so the doc and
 * the check cannot drift apart.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const workflowsDir = join(root, '.github', 'workflows');

/** The backticked names in the first column of §3's "Production environment secrets" table. */
function productionSecretsFromDoc(doc: string): string[] {
  const section = doc.split(/^### Production environment secrets\s*$/m)[1]?.split(/^#{2,3} /m)[0];
  if (section === undefined) throw new Error('docs/DEPLOYMENT.md has no "Production environment secrets" table');
  return [...section.matchAll(/^\| `([A-Z][A-Z0-9_]*)` \|/gm)].map((m) => m[1]!);
}

interface Job {
  file: string;
  name: string;
  text: string;
}

/** Top-level jobs of a workflow, each with the text of its block. */
function parseJobs(file: string, text: string): Job[] {
  const at = text.search(/^jobs:\s*$/m);
  if (at === -1) return [];
  const jobs: Job[] = [];
  for (const line of text.slice(at).split('\n').slice(1)) {
    if (/^\s*#/.test(line)) continue; // a comment, even at column 0, ends nothing
    if (/^\S/.test(line)) break; // the next top-level key ends `jobs:`
    const header = /^ {2}([A-Za-z_][A-Za-z0-9_-]*):\s*$/.exec(line);
    if (header) {
      jobs.push({ file, name: header[1]!, text: '' });
      continue;
    }
    const job = jobs.at(-1);
    if (job) job.text += `${line}\n`;
  }
  return jobs;
}

/** The environment a job names, from `environment: x` or an `environment:` block's `name: x`. */
function environmentOf(jobText: string): string | null {
  const inline = /^ {4}environment:[ \t]*([^\s#][^\n#]*?)\s*(?:#.*)?$/m.exec(jobText);
  if (inline) return inline[1]!;
  const block = /^ {4}environment:\s*\n((?: {6,}.*\n?)*)/m.exec(jobText);
  return block ? (/^ {6}name:[ \t]*(\S+)/m.exec(block[1]!)?.[1] ?? null) : null;
}

const readsSecret = (jobText: string, name: string) =>
  new RegExp(`\\bsecrets\\.${name}\\b`).test(jobText);

const production = productionSecretsFromDoc(readFileSync(join(root, 'docs', 'DEPLOYMENT.md'), 'utf8'));
const jobs = readdirSync(workflowsDir)
  .filter((f) => /\.ya?ml$/.test(f))
  .flatMap((f) => parseJobs(f, readFileSync(join(workflowsDir, f), 'utf8')));
const readers = jobs
  .map((job) => ({ job, secrets: production.filter((s) => readsSecret(job.text, s)) }))
  .filter((r) => r.secrets.length > 0);

describe('production secrets are read only by jobs in the production environment', () => {
  it('reads the six names from the doc (an empty list would pass vacuously)', () => {
    expect(production).toEqual([
      'VERCEL_TOKEN',
      'SCHEMA_CHECK_DATABASE_URL',
      'READINESS_CHECK_SECRET',
      'DATABASE_URL',
      'SUPABASE_SERVICE_ROLE_KEY',
      'DEMO_DEFAULT_PASSWORD',
    ]);
  });

  it('finds the jobs that read them', () => {
    expect(readers.map((r) => `${r.job.file}:${r.job.name}`).sort()).toEqual([
      'deploy.yml:deploy-admin',
      'deploy.yml:deploy-production',
      'deploy.yml:schema',
      'production-health.yml:probe',
      'reset-demo.yml:reset-demo',
    ]);
  });

  it.each(readers.map((r) => [`${r.job.file}:${r.job.name}`, r] as const))(
    '%s names the production environment',
    (_id, { job, secrets }) => {
      expect(environmentOf(job.text), `${job.file}:${job.name} reads ${secrets.join(', ')}`).toMatch(
        /^production$/i,
      );
    },
  );

  it('no workflow reads secrets by a computed name, which this check cannot see', () => {
    for (const f of readdirSync(workflowsDir)) {
      const text = readFileSync(join(workflowsDir, f), 'utf8');
      expect(text, f).not.toMatch(/toJSON\(\s*secrets\s*\)|secrets\[|secrets:\s*inherit/);
    }
  });
});

describe('the parsers', () => {
  it('reads an inline environment and a block one, and nothing else', () => {
    expect(environmentOf('    runs-on: x\n    environment: production\n')).toBe('production');
    expect(environmentOf('    environment: production # why\n')).toBe('production');
    expect(environmentOf('    environment:\n      name: production\n      deployment: false\n')).toBe('production');
    expect(environmentOf('    environment:\n      deployment: false\n      name: production\n')).toBe('production');
    expect(environmentOf('    runs-on: x\n    steps:\n      - name: environment\n')).toBeNull();
    // A step's `environment:`-looking key is deeper than job level.
    expect(environmentOf('    steps:\n      - run: x\n        environment: production\n')).toBeNull();
  });

  it('splits jobs and stops at the next top-level key', () => {
    const jobs = parseJobs('w.yml', 'on: push\njobs:\n  a:\n    x: 1\n# note\n  b-c:\n    y: 2\nnext:\n  z: 3\n');
    expect(jobs.map((j) => j.name)).toEqual(['a', 'b-c']);
    expect(jobs[1]!.text).not.toContain('z: 3');
  });

  it('matches a secret name whole, not as a prefix', () => {
    expect(readsSecret('${{ secrets.DATABASE_URL }}', 'DATABASE_URL')).toBe(true);
    expect(readsSecret('${{ secrets.SCHEMA_CHECK_DATABASE_URL }}', 'DATABASE_URL')).toBe(false);
    expect(readsSecret('${{ secrets.DATABASE_URL_X }}', 'DATABASE_URL')).toBe(false);
  });
});
