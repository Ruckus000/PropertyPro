'use client';

/**
 * The rail's tooltip, hand-made: one fixed-position element per sidebar, no
 * library. In the rail a row shows only its icon, so the name has to be
 * available on hover and on keyboard focus, and, because it appears on hover,
 * it must be dismissable, hoverable and persistent (WCAG 1.4.13).
 *
 * - Shown on a mouse or pen pointer over a row, and on a keyboard focus
 *   (`:focus-visible`), and only when the row's label is visually hidden. That
 *   is read from the element (`[data-nav-label]` is positioned absolutely by
 *   `nav-rail:sr-only`), never from the window's width, so it follows the CSS
 *   that decides the form.
 * - Stays while the pointer is over the tooltip (a short grace lets the
 *   pointer cross the gap), and goes on leave, blur, Escape (focus stays put),
 *   a click, a scroll of the list and unmount.
 * - `aria-hidden`: the row's own name is what assistive technology reads.
 * - Portaled to `document.body`, so no overflow or stacking context clips it.
 */
import { useCallback, useEffect, useRef, useState, type FocusEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';

interface Tip {
  label: string;
  top: number;
  left: number;
}

const GAP_PX = 8;
/** The pointer's trip from the row to the tooltip. */
const GRACE_MS = 120;

const rowOf = (target: EventTarget | null): HTMLElement | null =>
  target instanceof Element ? target.closest<HTMLElement>('[data-nav-row]') : null;

function labelOf(row: HTMLElement): HTMLElement | null {
  const label = row.querySelector<HTMLElement>('[data-nav-label]');
  return label && getComputedStyle(label).position === 'absolute' ? label : null;
}

function focusVisible(el: Element): boolean {
  try {
    // A row is always a link or a button; the typed selector is also what
    // jsdom's selector engine matches (a bare `:focus-visible` is false there).
    return el.matches('a:focus-visible, button:focus-visible');
  } catch {
    return true;
  }
}

export function useRailTooltip() {
  const [tip, setTip] = useState<Tip | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const shownFor = useRef<HTMLElement | null>(null);

  const hide = useCallback(() => {
    window.clearTimeout(timer.current);
    shownFor.current = null;
    setTip(null);
  }, []);
  const hideSoon = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(hide, GRACE_MS);
  }, [hide]);
  const keep = useCallback(() => window.clearTimeout(timer.current), []);

  const show = useCallback(
    (row: HTMLElement) => {
      keep();
      if (row === shownFor.current) return;
      const label = labelOf(row);
      if (!label) return hide();
      const box = row.getBoundingClientRect();
      shownFor.current = row;
      setTip({ label: label.textContent ?? '', top: box.top + box.height / 2, left: box.right + GAP_PX });
    },
    [hide, keep],
  );

  const visible = tip !== null;
  useEffect(() => {
    if (!visible) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hide();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [visible, hide]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  return {
    /** Spread on the list element: one set of handlers for every row. */
    handlers: {
      onPointerOver: (event: PointerEvent) => {
        if (event.pointerType === 'touch') return;
        const row = rowOf(event.target);
        if (row) show(row);
        else hideSoon();
      },
      onPointerLeave: hideSoon,
      onFocus: (event: FocusEvent) => {
        const row = rowOf(event.target);
        if (row && focusVisible(event.target as Element)) show(row);
      },
      onBlur: hide,
      onClick: hide,
      onScroll: hide,
    },
    tooltip: tip
      ? createPortal(
          <div
            data-rail-tooltip=""
            aria-hidden="true"
            style={{ top: tip.top, left: tip.left }}
            onPointerEnter={keep}
            onPointerLeave={hideSoon}
            className="fixed z-50 -translate-y-1/2 whitespace-nowrap rounded-sm bg-surface-inverse px-2.5 py-1 text-xs text-content-inverse"
          >
            {tip.label}
          </div>,
          document.body,
        )
      : null,
  };
}
