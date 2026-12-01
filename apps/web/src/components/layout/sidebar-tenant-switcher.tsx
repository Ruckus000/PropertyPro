'use client';

/**
 * SidebarTenantSwitcher — the sidebar's header: a 2rem outlined tile with the
 * community's first letter, then its name in the display face (two lines at
 * most, the whole name in `title`).
 *
 * - With two or more communities the whole header is one button with an
 *   up-down icon, named "Switch community, current: <name>", and opens a flat
 *   list of the user's communities (+ an overview link; a search box appears
 *   only past SEARCH_THRESHOLD).
 * - With one community, or while `useUserCommunities` is loading or has
 *   failed, it is plain text in the SAME box with the icon's space reserved, so
 *   the icon appearing moves nothing.
 * - `mode` 'none' (no community in scope) reads "PropertyPro" and never
 *   switches; 'portfolio' reads "All communities" with a building icon and is
 *   the switcher when there are communities to switch between.
 * - In the rail only the tile shows; the name stays for assistive technology.
 *
 * The popover is portaled, so it styles with global semantic tokens. The
 * header's own box (height, rule) belongs to AppSidebar.
 */

import { useState } from 'react';
import dynamic from 'next/dynamic';
import { Building2, ChevronsUpDown } from 'lucide-react';
import { useUserCommunities } from '@/hooks/use-user-communities';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { SidebarModel } from './sidebar-model';

// The list (search, rows, avatars) loads when the popover first opens. The
// switcher ships with every authenticated page and the web app's total-JS
// ceiling (scripts/perf-check.ts) had under 1 KiB of headroom when community
// avatars were added, so only the trigger is first-load.
const SwitcherList = dynamic(
  () => import('./sidebar-tenant-switcher-list').then((m) => m.SwitcherList),
  { loading: () => null },
);

/**
 * Show the search box only once the list is long enough to warrant it.
 * Shared with CommunityPickerDialog so both community lists behave the same.
 */
export const SEARCH_THRESHOLD = 7;

interface SidebarTenantSwitcherProps {
  communityId: number | null;
  communityName: string | null;
  mode: SidebarModel['mode'];
}

const boxClass =
  'flex h-full w-full min-w-0 items-center gap-2.5 pl-3.5 pr-2 text-left nav-rail:justify-center nav-rail:gap-0 nav-rail:px-0';

export function SidebarTenantSwitcher({ communityId, communityName, mode }: SidebarTenantSwitcherProps) {
  const [open, setOpen] = useState(false);
  const { data } = useUserCommunities();
  const communities = data ?? [];
  const canSwitch = mode !== 'none' && communities.length >= 2;
  const showSearch = communities.length > SEARCH_THRESHOLD;

  const name = mode === 'portfolio' ? 'All communities' : mode === 'none' ? 'PropertyPro' : communityName || 'PropertyPro';

  const inner = (
    <>
      <span
        aria-hidden="true"
        className="grid size-8 shrink-0 place-items-center rounded-sm border border-edge-strong bg-surface-card font-display text-base font-semibold text-content"
      >
        {mode === 'portfolio' ? <Building2 className="size-[1.125rem]" /> : name.charAt(0).toUpperCase()}
      </span>
      <span className="line-clamp-2 min-w-0 flex-1 break-words font-display text-[1.0625rem] font-semibold leading-tight tracking-tight text-content nav-rail:sr-only">
        {name}
      </span>
      <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center text-content-secondary nav-rail:hidden">
        {canSwitch && <ChevronsUpDown className="size-4" />}
      </span>
    </>
  );

  if (!canSwitch) {
    return (
      <div title={name} className={boxClass}>
        {inner}
      </div>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={name}
          aria-label={`Switch community, current: ${name}`}
          className={`${boxClass} hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus`}
        >
          {inner}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-0">
        <SwitcherList
          communities={communities}
          communityId={mode === 'portfolio' ? null : communityId}
          showSearch={showSearch}
        />
      </PopoverContent>
    </Popover>
  );
}
