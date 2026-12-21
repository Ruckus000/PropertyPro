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

/** Below this width the app is in its phone layout (the `md` breakpoint). */
const PHONE_MAX_WIDTH = 767;

/**
 * Browser-context options for a capture at `viewport`. Always 2x, for the
 * @2x asset. A phone-width viewport also reports a touch phone, so the page
 * takes its phone layout the way a real phone would get it.
 */
export function captureContextOptions(viewport: { width: number; height: number }): {
  viewport: { width: number; height: number };
  deviceScaleFactor: 2;
  isMobile?: true;
  hasTouch?: true;
} {
  return viewport.width <= PHONE_MAX_WIDTH
    ? { viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
    : { viewport, deviceScaleFactor: 2 };
}

/**
 * Seconds to cut from the start of a clip's recording: the time the page spent
 * loading before its actions began, so the clip and its poster open on the
 * page and never on a blank or half-loaded one.
 */
export function clipLeadInSeconds(pageOpenedAt: number, readyAt: number): string {
  return (Math.max(0, readyAt - pageOpenedAt) / 1000).toFixed(3);
}

/**
 * Browser source that hides every element matching `selector` from the start
 * of each document. It is a string, not a function: tsx compiles named inner
 * functions with an `__name` helper that does not exist in the browser, and
 * an init script that throws fails without a word.
 */
export function hideDevChromeInitScript(selector: string): string {
  return `(() => {
  const selector = ${JSON.stringify(selector)};
  const hide = () => {
    for (const el of document.querySelectorAll(selector)) {
      if (el.style.getPropertyPriority('display') !== 'important') {
        el.style.setProperty('display', 'none', 'important');
      }
    }
  };
  new MutationObserver(hide).observe(document, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['style'],
  });
})();`;
}
