'use client';

/**
 * The sidebar's list, drawn from `SidebarModel` (sidebar-model.ts decides who
 * sees what; this file only draws it). One component serves the full sidebar,
 * the rail and the drawer, and the form is CSS alone: the `nav-full:` and
 * `nav-rail:` variants (tailwind.config.ts) read `data-form` / `data-expanded`
 * on the sidebar's root, so the server's HTML is already right.
 *
 * - Rail: labels are `sr-only` (names survive), group headings become
 *   hairlines, EVERY row shows even in a folded group (the rail has no heading
 *   to unfold it with), counts become a dot, the Pro pill is hidden.
 * - Full and drawer: a folded group shows only the selected row. The folded
 *   rows are hidden with `nav-full:hidden` so the rail is unaffected, and
 *   `display: none` takes them out of the tab order too.
 * - A row's accessible name is `row.accessibleName`, exactly once: the visible
 *   count and the Pro pill are `aria-hidden`.
 */
import { useId, useRef, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { PlanBadge } from '@propertypro/ui';
import { cn } from '@/lib/utils';
import type { SidebarModel, SidebarRow } from './sidebar-model';
import { useRailTooltip } from './rail-tooltip';
import { useSelectedInView } from './use-selected-in-view';

/** `auto`: the rail from 768 to 1279, the saved choice from 1280. */
export type SidebarForm = 'auto' | 'rail' | 'drawer';

interface SidebarListProps {
  model: SidebarModel;
  form: SidebarForm;
  isGroupClosed: (label: string) => boolean;
  onToggleGroup: (label: string) => void;
  /** A row that opens a dialog (upgrade, community picker) instead of navigating. */
  /** `opener` is the row's own button, so the dialog it opens can hand focus back. */
  onAction: (row: SidebarRow, opener: HTMLElement) => void;
  /** A link was followed. Never called for a dialog row: that would close the drawer under its own dialog. */
  onNavigate?: () => void;
  onPrefetch?: (href: string) => void;
}

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus';

/** Visible rows in document order; a folded row is `display: none` on its `li`. */
function visibleRows(list: HTMLElement): HTMLElement[] {
  return Array.from(list.querySelectorAll<HTMLElement>('[data-nav-row]')).filter(
    (row) => getComputedStyle(row.parentElement ?? row).display !== 'none',
  );
}

export function SidebarList({
  model,
  form,
  isGroupClosed,
  onToggleGroup,
  onAction,
  onNavigate,
  onPrefetch,
}: SidebarListProps) {
  const listRef = useRef<HTMLElement>(null);
  const baseId = useId();
  const { handlers, tooltip } = useRailTooltip();
  const closedKey = model.groups.map((g) => (g.label !== null && isGroupClosed(g.label) ? g.label : '')).join('|');
  useSelectedInView(listRef, model.activeId, [closedKey]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const rows = visibleRows(event.currentTarget);
    const at = rows.indexOf(event.target as HTMLElement);
    if (at < 0) return;
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    rows[(at + step + rows.length) % rows.length]?.focus();
  };

  const rowHeight = form === 'drawer' ? 'h-11' : 'h-8';

  const renderRow = (row: SidebarRow, folded: boolean) => {
    const selected = row.id === model.activeId;
    const className = cn(
      'relative flex w-full items-center gap-2.5 rounded-sm pl-1 pr-2 text-left text-sm whitespace-nowrap hover:bg-surface-hover nav-rail:justify-center nav-rail:px-0',
      focusRing,
      rowHeight,
      selected ? 'font-semibold text-content' : 'font-normal text-content-secondary',
    );
    const content = (
      <>
        <span
          className={cn(
            'grid size-[1.625rem] shrink-0 place-items-center rounded-sm',
            selected && 'bg-surface-inverse text-content-inverse',
            row.action === 'upgrade' && 'nav-rail:text-content-disabled',
          )}
        >
          <row.icon aria-hidden="true" className="size-[1.125rem]" strokeWidth={1.75} />
        </span>
        <span data-nav-label="" className="min-w-0 flex-1 truncate nav-rail:sr-only">
          {row.label}
        </span>
        {row.count > 0 && (
          <>
            <span aria-hidden="true" className="text-xs font-medium tabular-nums text-content-secondary nav-rail:hidden">
              {row.count}
            </span>
            <span
              aria-hidden="true"
              className="absolute right-1 top-1 hidden size-[0.4375rem] rounded-full border border-surface-card bg-surface-inverse nav-rail:block"
            />
          </>
        )}
        {row.action === 'upgrade' && (
          <span aria-hidden="true" className="nav-rail:hidden">
            <PlanBadge variant="pro" />
          </span>
        )}
      </>
    );
    const common = {
      'data-nav-row': row.id,
      'aria-current': selected ? ('page' as const) : undefined,
      // The name is the visible label plus what the eyes get from the count or the lock.
      'aria-label': row.accessibleName === row.label ? undefined : row.accessibleName,
      className,
    };
    return (
      <li key={row.id} className={folded && !selected ? 'nav-full:hidden' : undefined}>
        {row.action === 'link' && row.href ? (
          <Link
            {...common}
            href={row.href}
            onClick={() => onNavigate?.()}
            onPointerEnter={() => onPrefetch?.(row.href!)}
            onFocus={() => onPrefetch?.(row.href!)}
          >
            {content}
          </Link>
        ) : (
          <button type="button" {...common} aria-haspopup="dialog" onClick={(event) => onAction(row, event.currentTarget)}>
            {content}
          </button>
        )}
      </li>
    );
  };

  return (
    <>
      <nav
        ref={listRef}
        aria-label="Main navigation"
        className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-2 nav-rail:py-1.5"
        onKeyDown={onKeyDown}
        {...handlers}
      >
        {model.groups.map((group, index) => {
          const label = group.label;
          const folded = label !== null && isGroupClosed(label);
          const listId = `${baseId}-${index}`;
          return (
            <div key={label ?? 'main'}>
              {label !== null && (
                <>
                  <button
                    type="button"
                    aria-expanded={!folded}
                    aria-controls={listId}
                    onClick={() => onToggleGroup(label)}
                    className={cn(
                      'group flex w-full items-center justify-between rounded-sm px-2 pb-1.5 pt-3 text-left text-xs font-medium leading-none text-content-secondary nav-rail:hidden',
                      focusRing,
                      form === 'drawer' && 'min-h-11',
                    )}
                  >
                    {label}
                    <ChevronDown
                      aria-hidden="true"
                      className={cn(
                        'size-3.5 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100',
                        folded && '-rotate-90 opacity-100',
                      )}
                    />
                  </button>
                  {index > 0 && <div aria-hidden="true" className="my-1.5 hidden h-px bg-edge-strong nav-rail:block" />}
                </>
              )}
              <ul id={listId} aria-label={label ?? undefined}>
                {group.rows.map((row) => renderRow(row, folded))}
              </ul>
            </div>
          );
        })}
      </nav>
      {tooltip}
    </>
  );
}
