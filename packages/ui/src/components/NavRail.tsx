'use client';

/**
 * NavRail — the admin console's sidebar navigation, expanded or collapsed.
 *
 * Keyboard navigation: ArrowUp/ArrowDown move between items.
 */

import React, { useCallback, useRef } from "react";
import type { StatusVariant } from "../tokens";

type NavRailBadgeVariant = Extract<StatusVariant, "danger" | "warning" | "neutral">;

export type NavRailItem = {
  id: string;
  label: string;
  href: string;
  icon: React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
  badge?: number | null;
  badgeVariant?: NavRailBadgeVariant;
};

export type NavRailSection = {
  /** Section header, shown when the rail is expanded. */
  label: string;
  items: NavRailItem[];
};

export interface NavRailProps {
  /** Section-based nav structure. */
  sections: NavRailSection[];
  activeView: string;
  onViewChange: (viewId: string) => void;
  expanded: boolean;
  /**
   * Renders each item's link, so the app can use its framework's link component
   * (e.g. Next.js `Link`).
   */
  renderLink: (props: {
    href: string;
    className: string;
    children: React.ReactNode;
    'aria-label': string;
    'aria-current'?: 'page';
    'data-nav-focusable'?: "true";
    'data-testid'?: string;
    onClick?: () => void;
    onKeyDown?: (event: React.KeyboardEvent) => void;
  }) => React.ReactElement;
  /** Optional header content rendered above the nav items (e.g. brand/logo). */
  header?: React.ReactNode;
  /** Optional footer content rendered below the nav items (e.g. user profile). */
  footer?: React.ReactNode;
}

function cn(...values: Array<string | null | undefined | false>): string {
  return values.filter(Boolean).join(" ");
}

/**
 * Accessible name for an item. The links carry an explicit aria-label, which
 * replaces their text content for assistive tech, so a badge count must be
 * folded in here or a screen-reader user never hears it.
 */
function navAccessibleName(item: NavRailItem): string {
  const badge = item.badge ?? null;
  if (badge === null || badge <= 0) return item.label;
  return `${item.label}, ${badge}`;
}

const badgeDotClasses: Record<NavRailBadgeVariant, string> = {
  danger: "bg-[var(--status-danger)] dark:bg-red-300",
  warning: "bg-[var(--status-warning)] dark:bg-amber-300",
  neutral: "bg-[var(--status-neutral)] dark:bg-gray-400",
};

/**
 * Expanded-state count pill, by variant. `danger` and `warning` get a solid
 * tone; `neutral` falls through to the quiet pill. `--status-warning`
 * (`--amber-700`) keeps ~5:1 contrast against `--text-inverse` (white),
 * matching the `danger` treatment (`--status-danger` / `--red-700`, ~6.5:1)
 * closely enough to reuse the same solid-bg pattern.
 */
const badgePillClasses: Partial<Record<NavRailBadgeVariant, string>> = {
  danger: "bg-[var(--status-danger)] text-[var(--text-inverse)]",
  warning: "bg-[var(--status-warning)] text-[var(--text-inverse)]",
};

export function NavRail({
  sections,
  activeView,
  onViewChange,
  expanded,
  renderLink,
  header,
  footer,
}: NavRailProps) {
  const navRef = useRef<HTMLElement | null>(null);

  const focusByIndex = useCallback((index: number) => {
    const focusableItems = navRef.current?.querySelectorAll<HTMLElement>(
      '[data-nav-focusable="true"]',
    );
    focusableItems?.[index]?.focus();
  }, []);

  const handleRovingKeyDown = useCallback(
    (event: React.KeyboardEvent, index: number) => {
      const focusableCount =
        navRef.current?.querySelectorAll('[data-nav-focusable="true"]').length ?? 0;

      if (focusableCount === 0) {
        return;
      }

      let nextIndex: number | undefined;

      if (event.key === "ArrowDown") {
        event.preventDefault();
        nextIndex = index < focusableCount - 1 ? index + 1 : 0;
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        nextIndex = index > 0 ? index - 1 : focusableCount - 1;
      }

      if (nextIndex !== undefined) {
        focusByIndex(nextIndex);
      }
    },
    [focusByIndex],
  );

  const renderItemContent = (navItem: NavRailItem, isActive: boolean) => {
    const badge = navItem.badge ?? null;
    const badgeVariant = navItem.badgeVariant ?? "neutral";
    const Icon = navItem.icon;

    return (
      <>
        {isActive && (
          <div
            aria-hidden="true"
            className="absolute left-0 top-1/2 h-7 w-[4px] -translate-y-1/2 rounded-r-[6px] bg-[var(--nav-indicator)]"
          />
        )}

        <div className="relative size-[22px]">
          <div className="flex size-full items-center justify-center" aria-hidden="true">
            <Icon
              size={22}
              color={isActive ? "var(--nav-text-active)" : "var(--nav-text-inactive)"}
              strokeWidth={isActive ? 2 : 1.75}
            />
          </div>

          {!expanded && badge !== null && badge > 0 && (
            <div
              aria-hidden="true"
              className={cn(
                "absolute -right-0.5 -top-0.5 size-2 rounded-full border-2 border-[var(--nav-badge-border)]",
                badgeDotClasses[badgeVariant],
              )}
            />
          )}
        </div>

        <div
          className={cn(
            "flex flex-1 items-center justify-between overflow-hidden whitespace-nowrap transition-opacity duration-150 ease-[cubic-bezier(0.4,0,0.2,1)]",
            expanded ? "opacity-100" : "opacity-0",
          )}
        >
          <span
            className={cn(
              "truncate text-sm leading-snug",
              isActive
                ? "font-semibold text-[var(--nav-text-active)]"
                : "font-medium text-[var(--nav-text-inactive)]",
            )}
          >
            {navItem.label}
          </span>
          {badge !== null && badge > 0 && (
            <span
              className={cn(
                "ml-2 inline-flex h-5 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-semibold",
                badgePillClasses[badgeVariant] ?? "bg-[var(--nav-badge-bg)] text-[var(--nav-text-active)]",
              )}
            >
              {badge}
            </span>
          )}
        </div>
      </>
    );
  };

  const itemClassName = (isActive: boolean) =>
    cn(
      "relative flex h-11 w-full items-center gap-3 rounded-md border border-transparent px-3 text-left transition-colors duration-150 ease-[cubic-bezier(0.4,0,0.2,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--border-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--nav-surface)]",
      isActive
        ? "bg-[var(--nav-bg-active)] text-[var(--nav-text-active)]"
        : "bg-transparent text-[var(--nav-text-inactive)] hover:bg-[var(--nav-bg-hover)] hover:text-[var(--nav-text-active)]",
    );

  return (
    <nav
      ref={navRef}
      aria-label="Main navigation"
      className={cn(
        "relative flex h-full min-h-0 flex-col overflow-hidden border-r border-[var(--nav-border-divider)] bg-[var(--nav-surface)] text-[var(--nav-text-inactive)]",
        expanded ? "w-[16.25rem] min-w-[16.25rem]" : "w-[4.5rem] min-w-[4.5rem]",
      )}
    >
      {header}

      <div
        role="list"
        className="flex-1 overflow-y-auto p-2"
      >
        <div className="flex flex-col gap-1">
          {(() => {
            let focusIndex = 0;

            return sections.map((section, sectionIndex) => (
              <React.Fragment key={`section-${sectionIndex}-${section.label}`}>
                {sectionIndex > 0 && (
                  <div className="px-3 pt-3" data-testid="section-divider">
                    <div className="border-t border-[var(--nav-divider)]" />
                  </div>
                )}
                {expanded && (
                  <div
                    className="px-3 pt-2 text-xs font-semibold uppercase tracking-[0.12em] text-[var(--nav-text-muted)]"
                    data-testid="section-label"
                  >
                    {section.label}
                  </div>
                )}
                <div id={`nav-section-${sectionIndex}`} className="contents">
                  {section.items.map((navItem) => {
                    const itemFocusIndex = focusIndex++;
                    const isActive = activeView === navItem.id;

                    return (
                      <div key={navItem.id} role="listitem" className="space-y-1">
                        {renderLink({
                          href: navItem.href,
                          className: itemClassName(isActive),
                          children: renderItemContent(navItem, isActive),
                          "aria-label": navAccessibleName(navItem),
                          ...(isActive ? { "aria-current": "page" as const } : {}),
                          "data-nav-focusable": "true",
                          "data-testid": "nav-item",
                          onClick: () => onViewChange(navItem.id),
                          onKeyDown: (event) => handleRovingKeyDown(event, itemFocusIndex),
                        })}
                      </div>
                    );
                  })}
                </div>
              </React.Fragment>
            ));
          })()}
        </div>
      </div>

      {footer}
    </nav>
  );
}

export default NavRail;
