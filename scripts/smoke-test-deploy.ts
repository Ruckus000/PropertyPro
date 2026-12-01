/**
 * Proves that the deployment deploy.yml just made is live on its public domain.
 *
 *   tsx scripts/smoke-test-deploy.ts <origin> <app> <built _next dir> [page path...]
 *
 * Three questions, all asked of the domain people use, and no redirect is followed:
 *   1. Does it serve THIS build? `_next/static/<build id>/_buildManifest.js` exists
 *      only in this deployment, because `next build` picks a random id each time. A
 *      domain still on an older deployment answers 404, however healthy it is.
 *   2. Does /api/health answer 200 and name the right app?
 *   3. Does each page answer 200?
 *
 * Until 2026-12-01 the smoke test followed redirects on the generated deployment
 * URL. That URL redirects visitors to a login page, which answers 200 for every
 * path, so the test could not fail.
 *
 * The deployment is already live when this runs, so a failure blocks nothing; it
 * marks the run red. All three checks are retried until the deadline, because a
 * deployment can be healthy and still take a while to answer.
 *
 * Exit codes: 0 live · 1 not live · 2 could not check.
 *
 * ponytail: a second Deploy run that goes live first makes this one fail, since the
 * domain then serves the newer build. Trigger: that happens to a run that mattered.
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isMainModule } from './lib/is-main-module';

export interface SmokeTest {
  origin: string;
  app: string;
  nextDir: string;
  pages: string[];
  deadlineMs?: number;
  delayMs?: number;
  requestTimeoutMs?: number;
}

/** The only directory under static/ that holds a build manifest, or null. */
export function readBuildId(nextDir: string): string | null {
  const dir = join(nextDir, 'static');
  if (!existsSync(dir)) return null;
  const ids = readdirSync(dir).filter((id) => existsSync(join(dir, id, '_buildManifest.js')));
  return ids.length === 1 ? ids[0]! : null;
}

function namesApp(body: string, app: string): boolean {
  try {
    return JSON.parse(body)?.app === app;
  } catch {
    return false;
  }
}

export async function smokeTestDeploy({
  origin,
  app,
  nextDir,
  pages,
  deadlineMs = 5 * 60_000,
  delayMs = 10_000,
  requestTimeoutMs = 30_000,
}: SmokeTest): Promise<0 | 1 | 2> {
  const cannotCheck = (why: string) => {
    console.log(`::error title=Smoke test::Could not check the deployment: ${why}.`);
    return 2 as const;
  };
  if (!URL.canParse(origin)) return cannotCheck('no valid origin was given');
  if (!app) return cannotCheck('no app name was given');
  const buildId = readBuildId(nextDir);
  if (!buildId) return cannotCheck(`${nextDir} does not hold exactly one build`);

  const manifest = `/_next/static/${buildId}/_buildManifest.js`;
  const started = Date.now();

  /** Body of a 200, or the reason there is none. */
  async function get(path: string, attempt: number): Promise<{ body: string } | { problem: string }> {
    // A new query each attempt: the CDN caches a 404, and it must not outlive its cause.
    const url = new URL(`${path}?smoke=${started}-${attempt}`, origin);
    try {
      const res = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
      const body = await res.text();
      const location = res.headers.get('location');
      if (location) {
        // Origin only: a login redirect carries a nonce, and these logs are public.
        const to = URL.canParse(location, origin) ? new URL(location, origin).origin : 'an invalid URL';
        return { problem: `${path} redirected to ${to}` };
      }
      return res.status === 200 ? { body } : { problem: `${path} answered ${res.status}` };
    } catch {
      return { problem: `${path} did not answer` };
    }
  }

  async function firstProblem(attempt: number): Promise<string | null> {
    const build = await get(manifest, attempt);
    if ('problem' in build) {
      return build.problem.endsWith('answered 404')
        ? `${build.problem}: the domain serves an older or a newer deployment than this run's`
        : build.problem;
    }

    const health = await get('/api/health', attempt);
    if ('problem' in health) return health.problem;
    if (!namesApp(health.body, app)) return `/api/health is not the ${app} app`;

    for (const path of pages) {
      const page = await get(path, attempt);
      if ('problem' in page) return page.problem;
    }
    return null;
  }

  for (let attempt = 1; ; attempt++) {
    const problem = await firstProblem(attempt);
    if (problem === null) {
      const checked = [manifest, '/api/health', ...pages].join(', ');
      console.log(`Smoke test passed on ${origin} (attempt ${attempt}): ${checked}`);
      return 0;
    }
    if (Date.now() - started + delayMs > deadlineMs) {
      console.log(`::error title=Smoke test::${origin} failed after ${attempt} attempt(s): ${problem}.`);
      return 1;
    }
    console.log(`Attempt ${attempt}: ${problem}. Retrying in ${delayMs / 1000}s...`);
    await new Promise((done) => setTimeout(done, delayMs));
  }
}

if (isMainModule(import.meta.url)) {
  const [origin = '', app = '', nextDir = '', ...pages] = process.argv.slice(2);
  void smokeTestDeploy({ origin, app, nextDir, pages }).then((code) => process.exit(code));
}
