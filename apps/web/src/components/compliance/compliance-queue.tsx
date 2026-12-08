'use client';

import React, { useMemo, useState } from 'react';
import { Badge } from '@propertypro/ui';
import type { BoardDesignation } from '@propertypro/shared';
import {
  isOwedOverdue,
  isPostedLateRecord,
  needsAttention,
  SEVEN_DAYS_MS,
  sortByPriority,
} from '@/lib/utils/compliance-calculator';
import { resolveComplianceCta } from '@/lib/utils/compliance-cta';
import { TimeLeft } from '@/components/shared/time-left';
import { deadlineLevel, timeLeftShows } from '@/lib/meetings/meeting-status';
import type { ChecklistItemData } from './compliance-checklist-item';
import { getTemplateDefaultVisibility } from './compliance-visibility';
import { VISIBILITY_LABEL, statusLabel, itemStatusVariant, matchesFilter } from './compliance-pill-mapping';
import type { FilterKey } from './compliance-pill-mapping';
export type { FilterKey } from './compliance-pill-mapping';
type SortKey = 'status' | 'deadline' | 'statute';
type SortDir = 'asc' | 'desc';

export interface ComplianceQueueProps {
  items: ChecklistItemData[];
  canWrite: boolean;
  designation?: BoardDesignation | null;
  selectedId: number | null;
  onSelect: (id: number) => void;
  onUpload: (item: ChecklistItemData) => void;
  onLink: (item: ChecklistItemData) => void;
  onView: (item: ChecklistItemData) => void;
  onMarkApplicable: (item: ChecklistItemData) => void;
  filter: FilterKey;
  onFilterChange: (filter: FilterKey) => void;
  /** The community's IANA time zone, for the deadline stamps. */
  timeZone: string;
}

/**
 * The Deadline cell. A date comes only from the record's clock, in the community's
 * zone, never from `item.status`: a record posted late keeps `overdue` status for a
 * year while its clock says `met_late`. When the clock has nothing to show (absent,
 * or a state the chip draws nothing for) the cell is a dash.
 */
function deadlineCell(item: ChecklistItemData, now: Date, timeZone: string): React.ReactNode {
  if (item.status === 'satisfied') return 'Posted';
  const clock = item.clock;
  if (clock && timeLeftShows(clock)) {
    return (
      <TimeLeft
        short
        clock={clock}
        level={deadlineLevel(clock, now)}
        basis={clock.basis}
        now={now}
        timeZone={timeZone}
      />
    );
  }
  if (item.rollingWindow && !item.deadline) return `Rolling ${item.rollingWindow.months} mo`;
  return '—';
}

function SortableHeader({
  lead, label, columnKey, sortKey, sortDir, onClick, align = 'left', className = '',
}: {
  /** The column's own name, when the button sorts by a detail printed under it. */
  lead?: string;
  label: string;
  columnKey: SortKey;
  sortKey: SortKey;
  sortDir: SortDir;
  onClick: () => void;
  align?: 'left' | 'right';
  className?: string;
}) {
  const active = sortKey === columnKey;
  const ariaSort: 'ascending' | 'descending' | 'none' =
    active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none';
  return (
    <th scope="col" aria-sort={ariaSort} className={`px-3 py-3 ${align === 'right' ? 'text-right' : 'text-left'} ${className}`}>
      {lead ? <span className="mr-3">{lead}</span> : null}
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-content-tertiary hover:text-content"
      >
        {label}
        <span aria-hidden="true" className="text-[0.6rem]">
          {active ? (sortDir === 'asc' ? '▲' : '▼') : ''}
        </span>
      </button>
    </th>
  );
}

function FilterChip({
  active, onClick, children,
}: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-full border px-3 py-1.5 text-sm min-h-[36px] ${
        active
          ? 'border-edge-strong bg-surface-muted text-content font-medium'
          : 'border-[var(--border-default)] text-content hover:bg-surface-muted'
      }`}
    >
      {children}
    </button>
  );
}

export function ComplianceQueue({
  items, canWrite, designation, selectedId, onSelect,
  onUpload, onLink, onView, onMarkApplicable,
  filter, onFilterChange, timeZone,
}: ComplianceQueueProps) {
  const now = new Date();
  const [sortKey, setSortKey] = useState<SortKey>('status');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    } else {
      setSortKey(key);
      setSortDir(key === 'status' ? 'desc' : 'asc');
    }
  }

  const sorted = useMemo(() => sortByPriority(items), [items]);

  const ordered = useMemo(() => {
    if (sortKey === 'status') return sortDir === 'desc' ? sorted : sorted.slice().reverse();
    if (sortKey === 'deadline') {
      return sorted.slice().sort((a, b) => {
        const da = a.deadline ? new Date(a.deadline).getTime() : Number.POSITIVE_INFINITY;
        const db = b.deadline ? new Date(b.deadline).getTime() : Number.POSITIVE_INFINITY;
        return sortDir === 'asc' ? da - db : db - da;
      });
    }
    return sorted.slice().sort((a, b) =>
      sortDir === 'asc'
        ? (a.statuteReference ?? '').localeCompare(b.statuteReference ?? '')
        : (b.statuteReference ?? '').localeCompare(a.statuteReference ?? ''),
    );
  }, [sorted, sortKey, sortDir]);

  const filtered = useMemo(() => ordered.filter((i) => matchesFilter(i, filter)), [ordered, filter]);

  const counts = useMemo(() => ({
    all: items.length,
    action_needed: items.filter((i) => needsAttention(i)).length,
    overdue: items.filter(isOwedOverdue).length,
    posted_late: items.filter(isPostedLateRecord).length,
    due_soon: items.filter(
      (i) => i.status === 'unsatisfied' && !!i.deadline &&
        (new Date(i.deadline).getTime() - Date.now()) <= SEVEN_DAYS_MS,
    ).length,
    satisfied: items.filter((i) => i.status === 'satisfied').length,
  }), [items]);

  function dispatch(cta: NonNullable<ReturnType<typeof resolveComplianceCta>>, item: ChecklistItemData) {
    onSelect(item.id);
    if (cta.handler === 'upload') onUpload(item);
    else if (cta.handler === 'link') onLink(item);
    else if (cta.handler === 'view') onView(item);
    else if (cta.handler === 'mark_applicable') onMarkApplicable(item);
  }

  return (
    <section aria-labelledby="queue-heading" className="cq min-w-0 rounded-[var(--radius-md)] border border-edge-subtle bg-surface-card">
      <header className="flex items-start justify-between gap-4 px-6 py-4">
        <div>
          <h2 id="queue-heading" className="text-lg font-semibold">Required records queue</h2>
          <p className="text-sm text-content-secondary">
            Showing {filtered.length} of {items.length} records
            {filter !== 'all' && (
              <>
                {' · '}
                <button
                  type="button"
                  onClick={() => onFilterChange('all')}
                  className="text-[var(--interactive-primary)] hover:underline"
                >
                  × Clear filters
                </button>
              </>
            )}
          </p>
        </div>
      </header>

      <div role="group" aria-label="Filter records" className="flex flex-wrap gap-2 px-6 pb-3">
        <FilterChip active={filter === 'action_needed'} onClick={() => onFilterChange('action_needed')}>
          {`Action needed ${counts.action_needed}`}
        </FilterChip>
        <FilterChip active={filter === 'all'} onClick={() => onFilterChange('all')}>
          {`All ${counts.all}`}
        </FilterChip>
        <FilterChip active={filter === 'overdue'} onClick={() => onFilterChange('overdue')}>
          {`Overdue ${counts.overdue}`}
        </FilterChip>
        <FilterChip active={filter === 'due_soon'} onClick={() => onFilterChange('due_soon')}>
          {`Due ≤ 7 days ${counts.due_soon}`}
        </FilterChip>
        {/* Only when there is one to find: a record posted late is the exception. */}
        {(counts.posted_late > 0 || filter === 'posted_late') && (
          <FilterChip active={filter === 'posted_late'} onClick={() => onFilterChange('posted_late')}>
            {`Posted late ${counts.posted_late}`}
          </FilterChip>
        )}
        <FilterChip active={filter === 'satisfied'} onClick={() => onFilterChange('satisfied')}>
          {`Satisfied ${counts.satisfied}`}
        </FilterChip>
        {filter !== 'all' && (
          <FilterChip active={false} onClick={() => onFilterChange('all')}>
            × Clear filters
          </FilterChip>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="px-6 py-10 text-center text-sm text-content-secondary">
          No records match these filters.
          <button
            type="button"
            onClick={() => onFilterChange('all')}
            className="ml-2 text-[var(--interactive-primary)] hover:underline"
          >
            Clear filters
          </button>
        </div>
      ) : (
        /*
          Owned scroller, not the shadcn `Table`'s: that one nests an `overflow-auto`
          div with no `tabIndex`, a scrollable region a keyboard-only user cannot
          reach (WCAG 2.1.1). Same wrapper as `esign/requests-view.tsx`.

          Four columns, because six never fitted. A statute cite runs to 71
          characters ("§718.111(12)(g)(2)(o), §553.899, §718.301(4)(p)"); on one
          line in its own column it took 365-424px and left the record's name about
          seven characters, with the action cut off, at every width from 1280 to 1920.
          So who can see it and the statute go under the name, where they wrap.

          Never hide the control that owns a feature: the statute sort lives in the
          Record header for that reason. Record takes whatever the other three leave
          (`w-full`), and its floor is on the inner div because table cells ignore
          `min-width`. An action stays on one line once the queue itself is 720px wide.
        */
        <div
          role="region"
          aria-label="Required records"
          tabIndex={0}
          className="w-full overflow-x-auto focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-focus"
        >
          <table className="w-full">
            <thead>
              <tr className="border-y border-edge-subtle bg-surface-muted text-left text-xs font-semibold uppercase tracking-wider text-content-tertiary">
                <SortableHeader lead="Record" label="Statute" className="w-full" columnKey="statute" sortKey={sortKey} sortDir={sortDir} onClick={() => toggleSort('statute')} />
                <SortableHeader label="Status" columnKey="status" sortKey={sortKey} sortDir={sortDir} onClick={() => toggleSort('status')} />
                <SortableHeader label="Deadline" columnKey="deadline" sortKey={sortKey} sortDir={sortDir} onClick={() => toggleSort('deadline')} align="right" />
                <th scope="col" className="px-3 py-3 text-right"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => {
                const cta = resolveComplianceCta(item, canWrite, designation);
                const vis = getTemplateDefaultVisibility(item.templateKey);
                return (
                  <tr
                    key={item.id}
                    data-row-id={item.id}
                    aria-current={selectedId === item.id ? 'true' : undefined}
                    className={
                      selectedId === item.id
                        ? 'bg-surface-muted'
                        : 'hover:bg-surface-muted'
                    }
                  >
                    <td className="px-3 py-4">
                      <div className="min-w-40 break-words font-medium">{item.title}</div>
                      <div className="mt-1 break-words text-sm text-content-secondary">
                        {[VISIBILITY_LABEL[vis], item.statuteReference].filter(Boolean).join(' · ')}
                      </div>
                    </td>
                    <td className="px-3 py-4">
                      <Badge variant={itemStatusVariant(item)}>{statusLabel(item)}</Badge>
                    </td>
                    <td className="whitespace-nowrap px-3 py-4 text-right text-sm">{deadlineCell(item, now, timeZone)}</td>
                    <td className="px-3 py-4 text-right">
                      {cta ? (
                        <button
                          type="button"
                          onClick={() => dispatch(cta, item)}
                          className="rounded-[var(--radius-sm)] border border-[var(--border-default)] px-3 py-1.5 text-sm hover:bg-surface-muted cq-md:whitespace-nowrap"
                        >
                          {cta.label}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
