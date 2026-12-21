import { describe, expect, it } from 'vitest';
import {
  captureContextOptions,
  clipLeadInSeconds,
  describeApiFailures,
  hideDevChromeInitScript,
  expandFillValue,
  isCaptureBreakingResponse,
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
