/**
 * Pure helpers for capture.ts, kept apart from Playwright so they can be
 * unit-tested (scripts/__tests__/help-capture-helpers.test.ts).
 */

const DAY_MS = 24 * 60 * 60 * 1000;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * A fill value relative to the capture day, so a date-sensitive shot (a
 * notice-window warning, a hearing inside the 14-day window) stays true
 * whenever it is re-captured:
 *
 *   {date+7}      → YYYY-MM-DD seven days from now (an <input type="date">)
 *   {datetime+3}  → YYYY-MM-DDT12:00 three days from now, at noon
 *                   (an <input type="datetime-local">)
 *
 * The offset may be negative. Dates are the capture machine's local day.
 * Any other text is returned unchanged.
 */
export function expandFillValue(value: string, now: Date = new Date()): string {
  return value.replace(/\{(date|datetime)([+-]\d+)\}/g, (_match, kind: string, offset: string) => {
    const day = new Date(now.getTime() + Number(offset) * DAY_MS);
    const date = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
    return kind === 'date' ? date : `${date}T12:00`;
  });
}

/**
 * Whether an API response during a shot means the page is showing an error
 * or a half-loaded state ("Couldn't load…", a skeleton, "Deadlines
 * unavailable"). Such a shot must fail rather than ship as a help image.
 * Only the app's own API is checked; `allow` lists statuses a shot expects.
 */
export function isCaptureBreakingResponse(
  url: string,
  status: number,
  allow: readonly number[] = [],
): boolean {
  let pathname: string;
  try {
    pathname = new URL(url).pathname;
  } catch {
    return false;
  }
  return pathname.startsWith('/api/') && status >= 400 && !allow.includes(status);
}

/** One line naming the failed requests, with a hint for the usual cause. */
export function describeApiFailures(failures: readonly { status: number; path: string }[]): string {
  const listed = failures
    .slice(0, 3)
    .map((f) => `${f.status} ${f.path}`)
    .join(', ');
  const more = failures.length > 3 ? ` (+${failures.length - 3} more)` : '';
  const hint = failures.some((f) => f.status === 429)
    ? ' — rate limited: start the web server with PLAYWRIGHT_TENANT_E2E=1 (see FIRST-RUN.md)'
    : '';
  return `API error during capture: ${listed}${more}${hint}`;
}
