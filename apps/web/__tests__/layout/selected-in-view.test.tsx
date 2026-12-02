/**
 * useSelectedInView: when the selected row is outside the list's visible area
 * the LIST scrolls (never the page) so the row, plus one row of margin, fits.
 * jsdom has no layout, so the rects are stubbed.
 */
import React, { useRef } from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSelectedInView } from '@/components/layout/use-selected-in-view';

const ROW = 32;
let resize: (() => void) | null = null;

beforeEach(() => {
  resize = null;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        resize = cb;
      }
      observe() {}
      disconnect() {}
    },
  );
  // The list is 200px tall at the top of the viewport; a row's `data-top` is
  // where it sits relative to the list's own top (scrollTop already applied).
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.dataset['list'] !== undefined) return rect(0, 200);
    const top = Number(this.dataset['top']) - (this.parentElement?.scrollTop ?? 0);
    return rect(top, top + ROW);
  });
  (Element.prototype as unknown as { scrollIntoView: () => void }).scrollIntoView = vi.fn();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function rect(top: number, bottom: number): DOMRect {
  return { top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON() {} } as DOMRect;
}

function Harness({ activeId, deps = [] }: { activeId: string | null; deps?: unknown[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useSelectedInView(ref, activeId, deps);
  return (
    <div ref={ref} data-list data-testid="list">
      <div data-nav-row="a" data-top="0" />
      <div data-nav-row="b" data-top="100" />
      <div data-nav-row="c" data-top="260" />
      <div data-nav-row="d" data-top="600" />
    </div>
  );
}
const list = (c: ParentNode) => c.querySelector<HTMLElement>('[data-list]')!;

describe('useSelectedInView', () => {
  it('scrolls the list so a row below the area, plus one row of margin, fits', () => {
    const { container } = render(<Harness activeId="c" />);
    // Row c spans 260-292; with a row (32) of margin its bottom must reach 324: 124 below the 200 edge.
    expect(list(container).scrollTop).toBe(260 + ROW + ROW - 200);
  });

  it('scrolls up to a row above the area, with a row of margin', () => {
    const { container, rerender } = render(<Harness activeId="d" />);
    expect(list(container).scrollTop).toBe(600 + ROW + ROW - 200);
    rerender(<Harness activeId="a" />);
    // Row a is now 464px above the area: the list goes back to its top (never below 0).
    expect(list(container).scrollTop).toBe(0);
  });

  it('leaves a visible row alone', () => {
    const { container } = render(<Harness activeId="b" />);
    expect(list(container).scrollTop).toBe(0);
  });

  it('scrolls nothing for null or an unknown id', () => {
    const { container, rerender } = render(<Harness activeId={null} />);
    rerender(<Harness activeId="zzz" />);
    expect(list(container).scrollTop).toBe(0);
  });

  it('never scrolls the page', () => {
    const page = document.documentElement;
    render(<Harness activeId="d" />);
    expect(page.scrollTop).toBe(0);
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  it('runs again when the selection, a dependency or the list size changes', () => {
    const { container, rerender } = render(<Harness activeId="a" deps={[1]} />);
    expect(list(container).scrollTop).toBe(0);
    rerender(<Harness activeId="c" deps={[1]} />);
    const afterSelect = list(container).scrollTop;
    expect(afterSelect).toBe(260 + ROW + ROW - 200);
    // A dependency changing (a fold) re-checks: put the scroll back by hand, then change it.
    list(container).scrollTop = 0;
    rerender(<Harness activeId="c" deps={[2]} />);
    expect(list(container).scrollTop).toBe(afterSelect);
    // So does the list resizing.
    list(container).scrollTop = 0;
    act(() => resize?.());
    expect(list(container).scrollTop).toBe(afterSelect);
  });
});
