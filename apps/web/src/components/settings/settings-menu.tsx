'use client';

import * as React from 'react';
import Link from 'next/link';
import { ScrollRow } from '@propertypro/ui/components/shared/scroll-row';
import { cn } from '@/lib/utils';
import type { SettingsMenuGroup, SettingsMenuId } from '@/lib/settings/settings-menu';

/**
 * The Settings menu, one for every Settings page. From `cq-lg` of the page's own
 * box (the step at which `PageLayout`'s settings frame puts the menu in a column)
 * it is a vertical list with group labels; below that it is one row that scrolls
 * sideways.
 *
 * On `/settings` (`inPage`) the section items are `#id` anchors: smooth scroll,
 * focus to the section heading, and the highlight follows whichever section is
 * nearest the top of the scroll area. Elsewhere every item is a link and
 * `current` is highlighted. The current item carries an ink place mark, never
 * coral. The sticky wrapper lives on the frame's menu cell, not here.
 */
export function SettingsMenu({
  groups,
  current,
  inPage,
}: {
  groups: SettingsMenuGroup[];
  current?: SettingsMenuId;
  inPage?: boolean;
}) {
  const ids = React.useMemo(
    () => (inPage ? groups.flatMap((g) => g.items.filter((i) => i.section).map((i) => i.id)) : []),
    [groups, inPage],
  );
  const [activeId, setActiveId] = React.useState<string | null>(ids[0] ?? null);
  const navRef = React.useRef<HTMLElement>(null);

  // Set by a menu click; scroll updates are ignored until the jump it starts
  // has finished, so a section the page cannot scroll to the top (one near
  // the bottom) stays highlighted after you pick it.
  const pinnedRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!inPage) return;
    const first = ids[0] ? document.getElementById(ids[0]) : null;
    // The app shell scrolls <main>, not the window.
    const scroller: HTMLElement | null = first?.closest('main') ?? null;
    const target: HTMLElement | Window = scroller ?? window;

    let frame = 0;
    const update = () => {
      frame = 0;
      if (pinnedRef.current) return;
      const top = scroller ? scroller.getBoundingClientRect().top : 0;
      const height = scroller ? scroller.clientHeight : window.innerHeight;
      // A page too short to scroll is not "at the bottom": it would otherwise
      // highlight the last section on first paint and never move.
      const atBottom = scroller
        ? scroller.scrollHeight > scroller.clientHeight
          && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2
        : document.documentElement.scrollHeight > window.innerHeight
          && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      // Current = the last section whose top has passed a line a little below
      // the top of the scroll area. At the very bottom, the last section that
      // is on screen at all, since it may never reach that line.
      const line = atBottom ? top + height : top + 120;
      let next = ids[0] ?? null;
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= line) next = id;
      }
      setActiveId(next);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    const onScrollEnd = () => {
      pinnedRef.current = null;
    };

    update();
    target.addEventListener('scroll', onScroll, { passive: true });
    target.addEventListener('scrollend', onScrollEnd);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      target.removeEventListener('scroll', onScroll);
      target.removeEventListener('scrollend', onScrollEnd);
    };
  }, [ids, inPage]);

  const currentId: string | null | undefined = inPage ? activeId : current;

  // ScrollRow reveals [aria-pressed|aria-checked] only, so bring the current
  // item into the sideways row ourselves (in the row, not the page).
  React.useEffect(() => {
    const item = navRef.current?.querySelector<HTMLElement>('[aria-current]');
    const row = item?.closest<HTMLElement>('[data-fade]');
    if (!item || !row || row.scrollWidth <= row.clientWidth) return;
    row.scrollLeft = item.offsetLeft - (row.clientWidth - item.offsetWidth) / 2;
  }, [currentId]);

  function handleClick(event: React.MouseEvent<HTMLAnchorElement>, id: string) {
    // Leave Cmd/Ctrl/Shift/middle clicks to the browser (new tab, new window).
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = document.getElementById(id);
    if (!target) return;
    event.preventDefault();
    setActiveId(id);
    pinnedRef.current = id;
    // Fallback for a click that scrolls nothing (no `scrollend` fires) and for
    // browsers without `scrollend`.
    window.setTimeout(() => {
      if (pinnedRef.current === id) pinnedRef.current = null;
    }, 1000);
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    // Keep the hash for sharing without the browser's own jump.
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${id}`);
    // Move focus to the section heading so keyboard and screen-reader users land there too.
    const heading = target.querySelector<HTMLElement>('h2');
    if (heading) {
      heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    }
  }

  return (
    <nav ref={navRef} aria-label="Settings" className="min-w-0">
      {/* Navigation, not a filter row: it stays one scrolling row up to `cq-lg` (batch-8 spec 5.1), so ScrollRow's wrap-from-md is overridden. */}
      <ScrollRow className="relative gap-1 md:flex-nowrap md:overflow-x-auto cq-lg:flex-col cq-lg:flex-nowrap cq-lg:items-stretch cq-lg:gap-6 cq-lg:overflow-visible">
        {groups.map((group) => (
          <div key={group.label} className="flex shrink-0 items-center gap-1 cq-lg:flex-col cq-lg:items-stretch">
            <p className="hidden px-3 pb-1 text-xs font-medium uppercase tracking-wide text-content-tertiary cq-lg:block">
              {group.label}
            </p>
            {group.items.map((item) => {
              const active = item.id === currentId;
              const className = cn(
                // Ink place mark: an underline in the row, a bar at the left in the column.
                'relative min-h-11 shrink-0 whitespace-nowrap rounded-md px-3 py-2 text-sm transition-colors duration-quick md:min-h-0',
                'before:absolute before:bottom-0 before:left-3 before:right-3 before:h-0.5 before:rounded-full',
                'cq-lg:before:bottom-2 cq-lg:before:left-0 cq-lg:before:right-auto cq-lg:before:top-2 cq-lg:before:h-auto cq-lg:before:w-0.5',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus',
                active
                  ? 'font-semibold text-content before:bg-surface-inverse'
                  : 'text-content-secondary hover:bg-surface-hover hover:text-content',
              );
              if (inPage && item.section) {
                return (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    onClick={(e) => handleClick(e, item.id)}
                    aria-current={active ? 'location' : undefined}
                    className={className}
                  >
                    {item.label}
                  </a>
                );
              }
              return (
                <Link
                  key={item.id}
                  href={item.href}
                  aria-current={!inPage && active ? 'page' : undefined}
                  className={className}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        ))}
      </ScrollRow>
    </nav>
  );
}
