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

const SITE_PREFIX = '{site}';

/**
 * The URL a shot opens. A route that starts with `{site}/` is a page of the
 * community's public website, which the app serves only on the community's
 * own host (`<slug>.<root domain>`), never as a path. Those need `siteHost`
 * (HELP_CAPTURE_SITE_HOST, e.g. `localtest.me:31008`) and a server started
 * with NEXT_PUBLIC_ROOT_DOMAIN set to the same value.
 */
export function captureUrl(
  baseUrl: string,
  route: string,
  communitySlug: string,
  siteHost: string | undefined,
): string {
  if (!route.startsWith(`${SITE_PREFIX}/`)) return `${baseUrl}${route}`;
  if (!siteHost) {
    throw new Error(
      `"${route}" is a public-site page: set HELP_CAPTURE_SITE_HOST (e.g. localtest.me:31008) and start the server with NEXT_PUBLIC_ROOT_DOMAIN set to it`,
    );
  }
  const { protocol } = new URL(baseUrl);
  return `${protocol}//${communitySlug}.${siteHost}${route.slice(SITE_PREFIX.length)}`;
}

/**
 * A clip's opening `waitFor` actions wait for the page's content to arrive.
 * They run before the lead-in is cut, so a clip (and its poster, the first
 * frame) starts on the loaded page, never on loading skeletons.
 */
export function splitLeadingWaits<A extends { type: string }>(actions: readonly A[]): { ready: A[]; rest: A[] } {
  const firstMove = actions.findIndex((action) => action.type !== 'waitFor');
  const at = firstMove === -1 ? actions.length : firstMove;
  return { ready: actions.slice(0, at), rest: actions.slice(at) };
}

/**
 * True once no loading skeleton (the shared Skeleton's `animate-pulse`) is on
 * screen. A string, not a function, for the same reason as
 * hideDevChromeInitScript: tsx would wrap a function in a helper the page lacks.
 */
export const NO_VISIBLE_SKELETON =
  "!Array.from(document.querySelectorAll('.animate-pulse')).some((el) => el.getClientRects().length > 0)";

/**
 * The lead-in cut is found in the video, not on the clock. A recording's
 * frames are stamped when they arrive, which lags the page by seconds while
 * the machine is busy, so a cut computed from Date.now() can leave seconds of
 * loading skeletons at the start of a clip. At the cut, capture.ts shows this
 * square for a moment; the clip starts on the first frame after it.
 */
export const CUT_MARKER_ID = 'help-capture-cut-marker';
export const CUT_MARKER_SHOW = `(() => {
  const el = document.createElement('div');
  el.id = ${JSON.stringify(CUT_MARKER_ID)};
  el.setAttribute('style', 'position:fixed;left:0;top:0;width:24px;height:24px;background:#ff00ff;z-index:2147483647;pointer-events:none');
  document.documentElement.appendChild(el);
})()`;
export const CUT_MARKER_HIDE = `document.getElementById(${JSON.stringify(CUT_MARKER_ID)})?.remove()`;

/**
 * Given one averaged RGB sample per frame (from the marker's corner) and each
 * frame's time, the time of the first frame after the marker's first showing,
 * or null when it never shows.
 */
export function cutAfterMarker(rgb: Uint8Array, times: readonly number[]): number | null {
  const frames = Math.min(Math.floor(rgb.length / 3), times.length);
  const isMarker = (i: number) => rgb[i * 3]! > 200 && rgb[i * 3 + 1]! < 80 && rgb[i * 3 + 2]! > 200;
  let i = 0;
  while (i < frames && !isMarker(i)) i++;
  if (i === frames) return null;
  while (i < frames && isMarker(i)) i++;
  return i < frames ? times[i]! : null;
}

/** Frame times from ffmpeg's showinfo filter output, in order. */
export function showinfoTimes(stderr: string): number[] {
  return [...stderr.matchAll(/\bpts_time:\s*(-?[\d.]+)/g)].map((match) => Number(match[1]));
}
