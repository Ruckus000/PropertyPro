/**
 * Says whether the production build uploaded its source maps to Sentry.
 *
 * The Sentry plugin never fails a build: a rejected token is a log line, and a
 * missing token is no line at all. Production therefore deployed with no source
 * maps, unnoticed, until 2026-12-01. deploy.yml runs this on each build's log, with
 * `continue-on-error`, so the gap is an annotation on the run and never blocks a
 * deploy. Annotations carry fixed text only: nothing from the log is repeated.
 *
 * Exit codes: 0 uploaded · 1 not uploaded · 2 could not check (no log).
 *
 * ponytail: matches the plugin's log wording. Trigger: this warns on a run whose
 * log does show an upload (reworded by a @sentry/nextjs bump).
 */
import { readFileSync } from 'node:fs';
import { isMainModule } from './lib/is-main-module';

const RUNTIMES = ['Node.js', 'Edge', 'Client'];

const warn = (message: string) => console.log(`::warning title=Sentry source maps::${message}`);

export function reportSourcemapUpload(logPath: string): 0 | 1 | 2 {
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
  if (missing.length === 0) {
    console.log(`Source maps uploaded to Sentry for ${RUNTIMES.join(', ')}.`);
    return 0;
  }

  const rejected = /\[@sentry\/nextjs - [^\]]+\] Error:/.test(log);
  warn(
    `Not uploaded for ${missing.join(', ')}: ` +
      (rejected
        ? 'Sentry rejected the upload. Check SENTRY_AUTH_TOKEN, SENTRY_ORG and the project name in Vercel.'
        : 'the upload was skipped. Check that SENTRY_AUTH_TOKEN is set in Vercel and declared in turbo.json.'),
  );
  return 1;
}

if (isMainModule(import.meta.url)) {
  process.exit(reportSourcemapUpload(process.argv[2] ?? ''));
}
