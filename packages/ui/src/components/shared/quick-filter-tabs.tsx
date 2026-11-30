'use client';

import { cn } from "../../utils/cn";
import { ShadcnBadge } from "../ui/badge";
import { ScrollRow } from "./scroll-row";

interface QuickFilterTab {
  label: string;
  value: string;
  count?: number;
}

interface QuickFilterTabsProps {
  tabs: QuickFilterTab[];
  active: string;
  onChange: (value: string) => void;
  className?: string;
  /**
   * How the selected tab is marked. 'brand' (default) is the coral fill every
   * existing screen uses; 'ink' is the redesigned pages' quiet grey fill with ink text.
   */
  tone?: 'brand' | 'ink';
}

// Complete literals so Tailwind's scanner (web and admin both compile this file) sees them.
// The focus ring is drawn inside the tab, so on the coral fill it is white.
const ACTIVE_BRAND = 'bg-interactive text-content-inverse shadow-sm focus-visible:ring-white';
// A quiet fill with ink text. The first version was a solid ink fill
// (`bg-surface-inverse`), which the owner found too heavy on the pilot pages.
// The fill alone is only about 1.15:1 against a card, so the selected tab is
// also heavier (font-semibold) and darker than the others: three cues, not one.
const ACTIVE_INK = 'bg-surface-muted font-semibold text-content';

export function QuickFilterTabs({
  tabs,
  active,
  onChange,
  className,
  tone = 'brand',
}: QuickFilterTabsProps) {
  return (
    <ScrollRow className={className}>
      {tabs.map((tab) => {
        const isActive = tab.value === active;
        return (
          <button
            key={tab.value}
            type="button"
            // Which filter is on was signalled by background colour alone —
            // invisible to assistive tech, and `design.md` says status is never
            // colour alone. Five screens share this component.
            aria-pressed={isActive}
            className={cn(
              // ring-inset: on a phone the row scrolls, and a scroller clips an outer ring.
              'inline-flex h-11 md:h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors duration-quick focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus',
              isActive
                ? tone === 'ink'
                  ? ACTIVE_INK
                  : ACTIVE_BRAND
                : 'text-content-tertiary hover:bg-surface-hover hover:text-content'
            )}
            onClick={() => onChange(tab.value)}
          >
            {tab.label}
            {tab.count !== undefined && (
              <ShadcnBadge
                // 'secondary' is a surface-muted chip, which vanishes on the ink
                // tone's surface-muted fill; the outlined chip keeps its edge.
                variant={isActive && tone !== 'ink' ? 'secondary' : 'outline'}
                className="ml-0.5 h-5 min-w-[20px] justify-center px-1.5 text-xs"
              >
                {tab.count}
              </ShadcnBadge>
            )}
          </button>
        );
      })}
    </ScrollRow>
  );
}
