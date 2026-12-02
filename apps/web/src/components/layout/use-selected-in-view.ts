'use client';

/**
 * Keeps the selected row of the sidebar's list in view.
 *
 * When the row is outside the list's visible area, the LIST scrolls (never the
 * page: no `scrollIntoView`) so the row fits with one row of margin. A row that
 * is already in view leaves the scroll position alone, so it is kept between
 * pages. No smooth scrolling. It runs after mount, on a new selection, on any
 * change in `deps` (a fold) and when the list is resized (the rail and the
 * full sidebar differ in height only by their rows, but a window resize or a
 * drawer opening changes the visible area).
 */
import { useEffect, useLayoutEffect, type RefObject } from 'react';

// A layout effect warns on the server in React 18 and earlier and does nothing
// there in any version; the plain effect is the same on the server.
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function useSelectedInView(
  listRef: RefObject<HTMLElement | null>,
  activeId: string | null,
  deps: readonly unknown[],
): void {
  useIsomorphicLayoutEffect(() => {
    const list = listRef.current;
    if (!list || activeId === null) return;

    const reveal = () => {
      const row = Array.from(list.querySelectorAll<HTMLElement>('[data-nav-row]')).find(
        (el) => el.dataset['navRow'] === activeId,
      );
      if (!row) return;
      const area = list.getBoundingClientRect();
      const box = row.getBoundingClientRect();
      // Hidden (display: none) lists and rows have no size: nothing to reveal.
      if (area.height === 0 || box.height === 0) return;
      if (box.bottom > area.bottom) {
        list.scrollTop += box.bottom + box.height - area.bottom;
      } else if (box.top < area.top) {
        list.scrollTop = Math.max(0, list.scrollTop - (area.top - (box.top - box.height)));
      }
    };

    reveal();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    return () => observer.disconnect();
  }, [listRef, activeId, ...deps]);
}
