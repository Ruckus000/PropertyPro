"use client";

/**
 * ScrollRow — choices that stay on one line on a phone and scroll sideways, with a
 * faded edge on the side that has more (owner decision 2026-11-30). From `md` the
 * row wraps, so nothing scrolls on a desktop.
 *
 * It takes no tab stop of its own: every choice inside is a button, and one that takes
 * keyboard focus is scrolled clear of the fade. The browser does not do that by itself:
 * it leaves a half-hidden button where it is.
 */
import * as React from "react";
import { cn } from "../../utils/cn";

type Fade = "none" | "start" | "end" | "both";

// Complete literals so Tailwind's scanner sees them. Phones only: from `md` the row does
// not scroll, and a mask would hide choices that overflow it with no way to reach them.
const FADE: Record<Fade, string> = {
  none: "",
  start: "max-md:[mask-image:linear-gradient(to_right,transparent,black_2rem)]",
  end: "max-md:[mask-image:linear-gradient(to_right,black_calc(100%_-_2rem),transparent)]",
  both: "max-md:[mask-image:linear-gradient(to_right,transparent,black_2rem,black_calc(100%_-_2rem),transparent)]",
};

/** Scrolls `item` into the row, clear of the fade: `scroll-px-8` is the 2rem FADE covers. */
function reveal(el: HTMLElement, item: Element) {
  const row = el.getBoundingClientRect();
  const box = item.getBoundingClientRect();
  const pad = parseFloat(getComputedStyle(el).scrollPaddingLeft) || 0;
  if (box.left < row.left + pad) el.scrollLeft -= row.left + pad - box.left;
  else if (box.right > row.right - pad) el.scrollLeft += box.right - (row.right - pad);
}

const SELECTED = '[aria-pressed="true"],[aria-checked="true"]';

export function ScrollRow({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [fade, setFade] = React.useState<Fade>("none");

  const measure = React.useCallback(() => {
    const el = ref.current;
    if (!el) return;
    // A pixel of slack: scroll positions are fractional on zoomed and high-density screens.
    const start = el.scrollLeft > 1;
    const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setFade(start && end ? "both" : start ? "start" : end ? "end" : "none");
  }, []);

  // After every render, so choices and counts that arrive late are measured too.
  React.useEffect(measure);

  React.useEffect(() => {
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  // Bring the selected choice into the row when it changes, without moving the page
  // the way scrollIntoView would.
  const selected = React.useRef<Element | null>(null);
  React.useEffect(() => {
    const el = ref.current;
    const now = el?.querySelector<HTMLElement>(SELECTED) ?? null;
    if (!el || !now || now === selected.current) return;
    selected.current = now;
    reveal(el, now);
  });

  return (
    <div
      ref={ref}
      onScroll={measure}
      onFocus={(event) => {
        // Keyboard focus only. A mouse press focuses too, and scrolling then would move
        // the button out from under the pointer before it is released.
        const item = event.target;
        if (ref.current && item !== ref.current && item.matches(":focus-visible")) reveal(ref.current, item);
      }}
      data-fade={fade}
      className={cn(
        "flex min-w-0 flex-nowrap items-center gap-1 overflow-x-auto scroll-px-8 md:flex-wrap md:overflow-visible",
        FADE[fade],
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
