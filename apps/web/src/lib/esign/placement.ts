/**
 * Where a click on the rendered page lands, as a percentage of that page.
 *
 * The rect must be the page's own box (the layer inside the PDF viewer), not a
 * scroll container around it: the container adds padding and free width beside
 * the page, which shifts every placement by a different amount at every window
 * size.
 */
export interface PageRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function clientPointToPagePercent(
  point: { clientX: number; clientY: number },
  rect: PageRect,
): { x: number; y: number } | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const clamp = (n: number) => Math.max(0, Math.min(100, n));
  return {
    x: clamp(((point.clientX - rect.left) / rect.width) * 100),
    y: clamp(((point.clientY - rect.top) / rect.height) * 100),
  };
}

/** A drag distance in pixels, as a percentage of the page as displayed. */
export function pixelDeltaToPagePercent(
  delta: { x: number; y: number },
  rect: Pick<PageRect, 'width' | 'height'>,
): { dx: number; dy: number } | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  return { dx: (delta.x / rect.width) * 100, dy: (delta.y / rect.height) * 100 };
}
