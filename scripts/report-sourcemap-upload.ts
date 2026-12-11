/**
 * Says whether the production build uploaded its source maps to Sentry, and whether
 * they cover the browser code that is about to be deployed.
 *
 * The Sentry plugin never fails a build: a rejected token is a log line, and a
 * missing token is no line at all. Production therefore deployed with no source
 * maps, unnoticed, until 2026-12-01. "Successfully uploaded" is not enough either:
 * it is also printed for a PARTIAL upload. #1585 uploaded page files only, and 242
 * shared files (6.1 of 9.6 MB of browser code) had no map. So every browser file
 * that holds code must carry the debug ID the plugin injects into the files it uploads.
 *
 * @sentry/nextjs 11 (#1608, 2026-12-06) runs Sentry's CLI in-process and no longer
 * prints one `(sourcemap at ..., debug id ...)` line per file. Matching the log for
 * them reported "0 of N" on every deploy from then on, with the maps in Sentry. The
 * log can no longer say which files had a map, so a file that is tagged but whose map
 * the plugin could not find goes unseen here.
 *
 * deploy.yml runs this on each build, with `continue-on-error`, so a gap is an
 * annotation on the run and never blocks a deploy. Annotations carry fixed text and
 * counts only: nothing from the log or the build is repeated.
 *
 * Exit codes: 0 all uploaded · 1 not uploaded, or only some · 2 could not check.
 *
 * ponytail: matches the plugin's log wording, the debug-ID tag and webpack's chunk
 * format. Trigger: this warns on a run whose log does show a full upload (reworded
 * by a @sentry/nextjs bump, or a move to Turbopack), or Sentry shows a tagged
 * production file with no map.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMainModule } from './lib/is-main-module';

const RUNTIMES = ['Node.js', 'Edge', 'Client'];
const TAG = /sentry-dbid-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/;

/** Next's own runtime files, directly in static/chunks, which the plugin never uploads. */
const NEVER_UPLOADED = /^(?:framework|webpack|polyfills)[-.]/;

const PUSH = '.push([[';
const EMPTY_MODULES = /[^\]]*\],\{(?:[\w"'-]+:\(\)=>\{\},?)*\}/y;

/**
 * One module list, and every module in it is `id:()=>{}`: nothing in the file can
 * throw, and webpack writes no map for it. Anything else counts as code.
 */
function isStub(src: string): boolean {
  const at = src.indexOf(PUSH);
  if (at === -1 || src.includes(PUSH, at + 1)) return false;
  EMPTY_MODULES.lastIndex = at + PUSH.length;
  return EMPTY_MODULES.test(src);
}

const warn = (message: string) => console.log(`::warning title=Sentry source maps::${message}`);

/** How many browser files hold code, and how many of those the plugin tagged with a debug ID. */
function countBrowserFiles(nextDir: string): { code: number; mapped: number } {
  const chunks = join(nextDir, 'static', 'chunks');

  let code = 0;
  let mapped = 0;
  for (const name of readdirSync(chunks, { recursive: true, encoding: 'utf-8' })) {
    if (!name.endsWith('.js') || NEVER_UPLOADED.test(name)) continue;
    const src = readFileSync(join(chunks, name), 'utf-8');
    if (isStub(src)) continue;
    code++;
    if (TAG.test(src)) mapped++;
  }
  return { code, mapped };
}

export function reportSourcemapUpload(logPath: string, nextDir: string): 0 | 1 | 2 {
  let log = '';
  try {
    log = readFileSync(logPath, 'utf-8');
  } catch {
    // Reported below: a missing log and an empty one both mean nothing was checked.
  }
  if (log.trim() === '') {
    warn('Could not check the upload: the build log is missing or empty.');
    return 2;
  }

  const missing = RUNTIMES.filter(
    (r) => !log.includes(`[@sentry/nextjs - ${r}] Info: Successfully uploaded source maps to Sentry`),
  );
  if (missing.length > 0) {
    const rejected = /\[@sentry\/nextjs - [^\]]+\] Error:/.test(log);
    warn(
      `Not uploaded for ${missing.join(', ')}: ` +
        (rejected
          ? 'Sentry rejected the upload. Check SENTRY_AUTH_TOKEN, SENTRY_ORG and the project name in Vercel.'
          : 'the upload was skipped. Check that SENTRY_AUTH_TOKEN is set in Vercel and declared in turbo.json.'),
    );
    return 1;
  }

  let files = { code: 0, mapped: 0 };
  try {
    files = countBrowserFiles(nextDir);
  } catch {
    // Reported below: an unreadable build and one with no code both mean nothing was compared.
  }
  if (files.code === 0) {
    warn('Could not check the upload: the build output has no browser files with code.');
    return 2;
  }

  const summary = `${files.mapped} of ${files.code} browser files with code carry a Sentry debug ID`;
  if (files.mapped < files.code) {
    warn(`${summary}. Check widenClientFileUpload in next.config.ts.`);
    return 1;
  }
  console.log(`Source maps uploaded to Sentry for ${RUNTIMES.join(', ')}: ${summary}.`);
  return 0;
}

if (isMainModule(import.meta.url)) {
  process.exit(reportSourcemapUpload(process.argv[2] ?? '', process.argv[3] ?? ''));
}
