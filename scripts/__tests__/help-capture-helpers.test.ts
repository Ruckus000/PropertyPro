import { describe, expect, it } from 'vitest';
import {
  captureContextOptions,
  captureUrl,
  clipLeadInSeconds,
  describeApiFailures,
  hideDevChromeInitScript,
  expandFillValue,
  isCaptureBreakingResponse,
  splitLeadingWaits,
  NO_VISIBLE_SKELETON,
  CUT_MARKER_HIDE,
  CUT_MARKER_SHOW,
  cutAfterMarker,
  showinfoTimes,
} from '../help-capture/capture-helpers';

describe('expandFillValue', () => {
  // Local noon, so a day offset never crosses midnight in any time zone the test runs in.
  const now = new Date(2026, 11, 14, 12, 0);

  it('expands date and datetime tokens relative to now', () => {
    expect(expandFillValue('{date+7}', now)).toBe('2026-12-21');
    expect(expandFillValue('{datetime+1}', now)).toBe('2026-12-15T12:00');
    expect(expandFillValue('{date-14}', now)).toBe('2026-11-30');
  });

  it('crosses a year boundary', () => {
    expect(expandFillValue('{date+20}', now)).toBe('2027-01-03');
  });

  it('leaves other text alone', () => {
    expect(expandFillValue('Pool resurfacing', now)).toBe('Pool resurfacing');
    expect(expandFillValue('2026-10-08', now)).toBe('2026-10-08');
    expect(expandFillValue('{date}', now)).toBe('{date}');
  });
});

describe('isCaptureBreakingResponse', () => {
  const base = 'http://localhost:31004';

  it('breaks on an API error, including a rate limit', () => {
    expect(isCaptureBreakingResponse(`${base}/api/v1/compliance/next-deadline`, 429)).toBe(true);
    expect(isCaptureBreakingResponse(`${base}/api/v1/leases?communityId=3`, 500)).toBe(true);
    expect(isCaptureBreakingResponse(`${base}/api/v1/units`, 403)).toBe(true);
  });

  it('passes successful API responses and non-API requests', () => {
    expect(isCaptureBreakingResponse(`${base}/api/v1/units`, 200)).toBe(false);
    expect(isCaptureBreakingResponse(`${base}/api/v1/units`, 304)).toBe(false);
    expect(isCaptureBreakingResponse(`${base}/_next/static/chunk.js`, 404)).toBe(false);
    expect(isCaptureBreakingResponse(`${base}/favicon.ico`, 500)).toBe(false);
  });

  it('passes a status the shot allows', () => {
    expect(isCaptureBreakingResponse(`${base}/api/v1/site/records`, 404, [404])).toBe(false);
    expect(isCaptureBreakingResponse(`${base}/api/v1/site/records`, 500, [404])).toBe(true);
  });

  it('does not throw on an unparseable URL', () => {
    expect(isCaptureBreakingResponse('not a url', 500)).toBe(false);
  });
});

describe('describeApiFailures', () => {
  it('names the first three failures and counts the rest', () => {
    const line = describeApiFailures([
      { status: 500, path: '/api/v1/a' },
      { status: 403, path: '/api/v1/b' },
      { status: 404, path: '/api/v1/c' },
      { status: 500, path: '/api/v1/d' },
    ]);
    expect(line).toBe('API error during capture: 500 /api/v1/a, 403 /api/v1/b, 404 /api/v1/c (+1 more)');
  });

  it('points at the rate-limit flag when a request was rate limited', () => {
    expect(describeApiFailures([{ status: 429, path: '/api/v1/me/communities' }])).toContain(
      'PLAYWRIGHT_TENANT_E2E=1',
    );
  });
});

describe('captureContextOptions', () => {
  it('captures a phone-width viewport as a touch phone', () => {
    expect(captureContextOptions({ width: 375, height: 812 })).toEqual({
      viewport: { width: 375, height: 812 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
  });

  it('keeps the desktop viewport a plain 2x desktop', () => {
    expect(captureContextOptions({ width: 1440, height: 900 })).toEqual({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
    });
  });

  it('treats 768 as the first non-phone width (the md breakpoint)', () => {
    expect(captureContextOptions({ width: 767, height: 900 }).isMobile).toBe(true);
    expect(captureContextOptions({ width: 768, height: 900 }).isMobile).toBeUndefined();
  });
});

describe('clipLeadInSeconds', () => {
  it('cuts the time the page spent loading', () => {
    expect(clipLeadInSeconds(1_000, 3_250)).toBe('2.250');
  });

  it('never cuts a negative amount', () => {
    expect(clipLeadInSeconds(5_000, 4_000)).toBe('0.000');
  });
});

describe('hideDevChromeInitScript', () => {
  const selector = 'nextjs-portal,[data-next-badge-root]';

  it('is plain browser source that parses on its own', () => {
    const script = hideDevChromeInitScript(selector);
    expect(() => new Function(script)).not.toThrow();
    // A bundler helper (esbuild's __name) does not exist in the page.
    expect(script).not.toContain('__name');
  });

  it('embeds the selector as a string literal', () => {
    expect(hideDevChromeInitScript(selector)).toContain(JSON.stringify(selector));
    expect(hideDevChromeInitScript('a[title="x"]')).toContain('"a[title=\\"x\\"]"');
  });
});

describe('captureUrl', () => {
  const base = 'http://localhost:31008';

  it('opens an app route on the base URL', () => {
    expect(captureUrl(base, '/communities/1/documents', 'sunset-condos', undefined)).toBe(
      'http://localhost:31008/communities/1/documents',
    );
  });

  it('opens a {site}/ route on the community\'s own host', () => {
    expect(captureUrl(base, '{site}/transparency', 'sunset-condos', 'localtest.me:31008')).toBe(
      'http://sunset-condos.localtest.me:31008/transparency',
    );
  });

  it('refuses a {site}/ route without a site host', () => {
    expect(() => captureUrl(base, '{site}/transparency', 'sunset-condos', undefined)).toThrow(
      /HELP_CAPTURE_SITE_HOST/,
    );
  });
});

describe('splitLeadingWaits', () => {
  const wait = (selector: string) => ({ type: 'waitFor', selector });
  const click = (selector: string) => ({ type: 'click', selector });

  it('runs the opening waits before the cut and everything from the first move after it', () => {
    const actions = [wait('a'), wait('b'), click('c'), wait('d')];
    expect(splitLeadingWaits(actions)).toEqual({ ready: [wait('a'), wait('b')], rest: [click('c'), wait('d')] });
  });

  it('keeps a clip that starts by moving whole', () => {
    expect(splitLeadingWaits([click('c'), wait('d')])).toEqual({ ready: [], rest: [click('c'), wait('d')] });
  });

  it('puts a clip of only waits before the cut', () => {
    expect(splitLeadingWaits([wait('a')])).toEqual({ ready: [wait('a')], rest: [] });
  });
});

describe('NO_VISIBLE_SKELETON', () => {
  it('is one plain browser expression', () => {
    expect(() => new Function(`return (${NO_VISIBLE_SKELETON});`)).not.toThrow();
    expect(NO_VISIBLE_SKELETON).not.toContain('__name');
  });
});

describe('the cut marker', () => {
  const page = [240, 235, 225];
  const magenta = [255, 0, 255];
  const frames = (...px: number[][]) => new Uint8Array(px.flat());

  it('cuts at the first frame after the marker', () => {
    const rgb = frames(page, page, magenta, magenta, page, page);
    expect(cutAfterMarker(rgb, [0, 0.04, 0.08, 0.12, 0.16, 0.2])).toBe(0.16);
  });

  it('gives null when the marker never shows, or never goes', () => {
    expect(cutAfterMarker(frames(page, page), [0, 0.04])).toBeNull();
    expect(cutAfterMarker(frames(page, magenta), [0, 0.04])).toBeNull();
  });

  it('reads frame times from showinfo', () => {
    const log = '[Parsed_showinfo_2 @ 0x1] n:   0 pts:      0 pts_time:0       duration:1\n[Parsed_showinfo_2 @ 0x1] n:   1 pts:     40 pts_time:0.04    duration:1';
    expect(showinfoTimes(log)).toEqual([0, 0.04]);
  });

  it('is plain browser source', () => {
    expect(() => new Function(CUT_MARKER_SHOW)).not.toThrow();
    expect(() => new Function(CUT_MARKER_HIDE)).not.toThrow();
    expect(CUT_MARKER_SHOW + CUT_MARKER_HIDE).not.toContain('__name');
  });
});
