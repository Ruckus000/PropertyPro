/**
 * The click-to-page mapping, with no DOM. The component test next to it proves
 * the rect handed to this function is the page's own box.
 */
import { describe, expect, it } from 'vitest';
import { clientPointToPagePercent, pixelDeltaToPagePercent } from '@/lib/esign/placement';

describe('clientPointToPagePercent', () => {
  const rect = { left: 50, top: 100, width: 200, height: 400 };

  it('measures from the page corner, not the window', () => {
    expect(clientPointToPagePercent({ clientX: 50, clientY: 100 }, rect)).toEqual({ x: 0, y: 0 });
    expect(clientPointToPagePercent({ clientX: 150, clientY: 300 }, rect)).toEqual({ x: 50, y: 50 });
    expect(clientPointToPagePercent({ clientX: 250, clientY: 500 }, rect)).toEqual({ x: 100, y: 100 });
  });

  it('works on a page shown smaller than its intrinsic size', () => {
    // 612-wide page fitted into 341px: the percentage is of what is on screen.
    const fitted = { left: 17, top: 0, width: 341, height: 441 };
    const point = clientPointToPagePercent({ clientX: 17 + 341 * 0.29, clientY: 441 * 0.25 }, fitted)!;
    expect(point.x).toBeCloseTo(29, 5);
    expect(point.y).toBeCloseTo(25, 5);
  });

  it('keeps a point just outside the page on the page', () => {
    expect(clientPointToPagePercent({ clientX: 0, clientY: 9999 }, rect)).toEqual({ x: 0, y: 100 });
  });

  it('refuses a page with no size rather than dividing by zero', () => {
    expect(clientPointToPagePercent({ clientX: 1, clientY: 1 }, { left: 0, top: 0, width: 0, height: 0 })).toBeNull();
  });
});

describe('pixelDeltaToPagePercent', () => {
  it('divides by the displayed size', () => {
    expect(pixelDeltaToPagePercent({ x: 34, y: 44 }, { width: 340, height: 440 })).toEqual({ dx: 10, dy: 10 });
  });

  it('refuses an unmeasured page', () => {
    expect(pixelDeltaToPagePercent({ x: 1, y: 1 }, { width: 0, height: 0 })).toBeNull();
  });
});
