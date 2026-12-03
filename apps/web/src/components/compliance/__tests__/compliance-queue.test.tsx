import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { ComplianceQueue } from '../compliance-queue';
import type { FilterKey } from '../compliance-queue';
import React, { useState } from 'react';

const ITEMS = [
  { id: 1, templateKey: '718_declaration', title: 'Declaration', category: 'governing_documents', status: 'satisfied' as const, documentId: 1, documentPostedAt: '2026-05-01T00:00:00.000Z', deadline: null, rollingWindow: null, isApplicable: true },
  { id: 2, templateKey: '718_insurance', title: 'Insurance', category: 'insurance', status: 'overdue' as const, documentId: null, documentPostedAt: null, deadline: '2026-05-01T00:00:00.000Z', rollingWindow: null, isApplicable: true },
];

/**
 * Wraps ComplianceQueue with local filter state so tests can simulate the
 * lifted-state contract without needing the full ComplianceCommandCenter.
 */
function QueueWithState({
  initialFilter = 'all' as FilterKey,
  onFilterChange,
  ...props
}: Omit<React.ComponentProps<typeof ComplianceQueue>, 'filter' | 'onFilterChange'> & {
  initialFilter?: FilterKey;
  onFilterChange?: (f: FilterKey) => void;
}) {
  const [filter, setFilter] = useState<FilterKey>(initialFilter);
  function handleFilterChange(f: FilterKey) {
    setFilter(f);
    onFilterChange?.(f);
  }
  return <ComplianceQueue {...props} filter={filter} onFilterChange={handleFilterChange} />;
}

describe('ComplianceQueue', () => {
  it('renders one row per item with a Status pill', () => {
    render(
      <QueueWithState
        timeZone="America/New_York"
        items={ITEMS}
        canWrite
        onUpload={vi.fn()}
        onLink={vi.fn()}
        onView={vi.fn()}
        onMarkApplicable={vi.fn()}
        selectedId={null}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByText('Declaration')).toBeInTheDocument();
    expect(screen.getByText('Insurance')).toBeInTheDocument();
    expect(screen.getByText('Satisfied')).toBeInTheDocument();
    expect(screen.getByText('Overdue')).toBeInTheDocument();
  });

  it('shows filter chips with counts', () => {
    render(
      <QueueWithState timeZone="America/New_York" items={ITEMS} canWrite onUpload={vi.fn()} onLink={vi.fn()} onView={vi.fn()} onMarkApplicable={vi.fn()} selectedId={null} onSelect={vi.fn()} />,
    );
    expect(screen.getByRole('button', { name: /Action needed/i })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /All/i })).toHaveAttribute('aria-pressed', 'true');
  });

  it('hides items that do not match the active filter', () => {
    render(
      <QueueWithState timeZone="America/New_York" items={ITEMS} canWrite onUpload={vi.fn()} onLink={vi.fn()} onView={vi.fn()} onMarkApplicable={vi.fn()} selectedId={null} onSelect={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Satisfied/i }));
    expect(screen.getByText('Declaration')).toBeInTheDocument();
    expect(screen.queryByText('Insurance')).not.toBeInTheDocument();
  });

  it('shows "Showing X of Y" and Clear filters affordance when filter is active', () => {
    render(
      <QueueWithState timeZone="America/New_York" items={ITEMS} canWrite onUpload={vi.fn()} onLink={vi.fn()} onView={vi.fn()} onMarkApplicable={vi.fn()} selectedId={null} onSelect={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Satisfied/i }));
    expect(screen.getByText(/Showing 1 of 2/)).toBeInTheDocument();
    // Both the chip-row chip and the summary-line button are intentional per spec.
    // Use within() to target the chip-row affordance via its filter-group container.
    const filterGroup = screen.getByRole('group', { name: /filter records/i });
    expect(within(filterGroup).getByRole('button', { name: /Clear filters/i })).toBeInTheDocument();
    // Summary-line affordance is also a <button> (keyboard-accessible for both Enter and Space).
    const allClearButtons = screen.getAllByRole('button', { name: /Clear filters/i });
    expect(allClearButtons.length).toBeGreaterThanOrEqual(2);
  });

  it('calls onSelect with the item id when row primary action is clicked', () => {
    const onSelect = vi.fn();
    const onView = vi.fn();
    render(
      <QueueWithState timeZone="America/New_York" items={ITEMS} canWrite onUpload={vi.fn()} onLink={vi.fn()} onView={onView} onMarkApplicable={vi.fn()} selectedId={null} onSelect={onSelect} />,
    );
    const viewBtns = screen.getAllByRole('button', { name: /View document/i });
    fireEvent.click(viewBtns[0] as HTMLElement);
    expect(onSelect).toHaveBeenCalledWith(1);
    expect(onView).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
  });
});

describe('ComplianceQueue — sortable headers', () => {
  it('marks Status column as the default sort with aria-sort="descending"', () => {
    render(
      <QueueWithState timeZone="America/New_York" items={ITEMS} canWrite onUpload={vi.fn()} onLink={vi.fn()} onView={vi.fn()} onMarkApplicable={vi.fn()} selectedId={null} onSelect={vi.fn()} />,
    );
    const statusHeader = screen.getByRole('columnheader', { name: /status/i });
    expect(statusHeader).toHaveAttribute('aria-sort', 'descending');
  });

  it('changes aria-sort when Deadline header is clicked', () => {
    render(
      <QueueWithState timeZone="America/New_York" items={ITEMS} canWrite onUpload={vi.fn()} onLink={vi.fn()} onView={vi.fn()} onMarkApplicable={vi.fn()} selectedId={null} onSelect={vi.fn()} />,
    );
    const deadline = screen.getByRole('columnheader', { name: /deadline/i });
    // querySelector may return null; SortableHeader always renders a <button> so this is safe
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const sortBtn = deadline.querySelector('button');
    if (sortBtn) fireEvent.click(sortBtn);
    expect(deadline).toHaveAttribute('aria-sort', 'ascending');
  });
});

describe('ComplianceQueue — a long statute cite leaves the record name readable', () => {
  const long = [
    { ...ITEMS[0]!, statuteReference: '§720.303(4)(b)(1)(l)-(m), §720.303(2)' },
    { ...ITEMS[1]!, title: 'Structural / Milestone Inspection Reports', templateKey: '718_declaration', statuteReference: '§718.111(12)(g)(2)(o), §553.899, §718.301(4)(p)' },
  ];
  const queue = (
    <QueueWithState timeZone="America/New_York" items={long} canWrite onUpload={vi.fn()} onLink={vi.fn()} onView={vi.fn()} onMarkApplicable={vi.fn()} selectedId={null} onSelect={vi.fn()} />
  );

  // jsdom has no layout, so this pins the cause: a statute in a column of its own
  // took the width. The geometry itself is measured in a real browser.
  it('prints visibility and statute under the name, in the same cell, and cuts neither', () => {
    render(queue);
    const cell = screen.getByText('Structural / Milestone Inspection Reports').closest('td') as HTMLElement;
    expect(within(cell).getByText('Owner portal · §718.111(12)(g)(2)(o), §553.899, §718.301(4)(p)')).toBeInTheDocument();
    expect(cell.innerHTML).not.toMatch(/truncate|whitespace-nowrap/);
    expect(cell.className).not.toMatch(/max-w-0/);
  });

  it('keeps the statute sort, in the Record header', () => {
    render(queue);
    const header = screen.getByRole('columnheader', { name: /record.*statute/i });
    const titles = () => screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0]!.firstElementChild!.textContent);
    fireEvent.click(within(header).getByRole('button', { name: /statute/i }));
    expect(header).toHaveAttribute('aria-sort', 'ascending');
    expect(titles()).toEqual(['Structural / Milestone Inspection Reports', 'Declaration']);
    fireEvent.click(within(header).getByRole('button', { name: /statute/i }));
    expect(titles()).toEqual(['Declaration', 'Structural / Milestone Inspection Reports']);
  });
});

describe('ComplianceQueue — the Deadline cell reads the record clock in the community time zone', () => {
  type Item = React.ComponentProps<typeof ComplianceQueue>['items'][number];
  const base = ITEMS[1]! as Item;
  const clock = (over: Record<string, unknown>) => ({
    state: 'open', deadline: null, postedAt: null, basis: 'statute', ...over,
  }) as Item['clock'];
  const renderQueue = (items: Item[], timeZone = "America/New_York") =>
    render(
      <QueueWithState items={items} timeZone={timeZone} canWrite onUpload={vi.fn()} onLink={vi.fn()} onView={vi.fn()} onMarkApplicable={vi.fn()} selectedId={null} onSelect={vi.fn()} />,
    );
  const deadlineCellOf = (title: string) =>
    (screen.getByText(title).closest('tr') as HTMLElement).querySelectorAll('td')[2] as HTMLElement;

  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-03T12:00:00Z')); });
  afterEach(() => { vi.useRealTimers(); });

  it('a record posted late says how late, though its status is still overdue', () => {
    renderQueue([{ ...base, title: 'Late one', status: 'overdue', deadline: '2026-12-01T00:00:00.000Z',
      clock: clock({ state: 'met_late', deadline: '2026-12-01T00:00:00.000Z', postedAt: '2026-12-04T00:00:00.000Z' }) }]);
    const cell = deadlineCellOf('Late one');
    expect(cell).toHaveTextContent('Posted 3 days late');
    expect(cell).not.toHaveTextContent(/overdue|over\b/i);
  });

  it('reads the same later, because the clock and not the instant decides', () => {
    const late = { ...base, title: 'Late one', status: 'overdue' as const, deadline: '2026-12-01T00:00:00.000Z',
      clock: clock({ state: 'met_late', deadline: '2026-12-01T00:00:00.000Z', postedAt: '2026-12-04T00:00:00.000Z' }) };
    const { unmount } = renderQueue([late]);
    expect(deadlineCellOf('Late one')).toHaveTextContent('Posted 3 days late');
    unmount();
    vi.setSystemTime(new Date('2027-01-02T12:00:00Z'));
    renderQueue([late]);
    expect(deadlineCellOf('Late one')).toHaveTextContent('Posted 3 days late');
  });

  // 06:00Z is Dec 4 in both UTC and New York, so only a zone west of both tells
  // the community's day from the machine's. Los Angeles: Dec 3, 10:00 PM.
  it('prints the deadline day in the community zone, not the viewer or UTC', () => {
    renderQueue([{ ...base, title: 'Open one', status: 'unsatisfied', deadline: '2026-12-04T06:00:00.000Z',
      clock: clock({ state: 'open', deadline: '2026-12-04T06:00:00.000Z' }) }], 'America/Los_Angeles');
    expect(deadlineCellOf('Open one')).toHaveTextContent('Dec 3');
    expect(deadlineCellOf('Open one')).toHaveTextContent('10:00 PM');
    expect(deadlineCellOf('Open one')).not.toHaveTextContent('Dec 4');
  });

  it('marks an HOA record as a product default', () => {
    renderQueue([{ ...base, title: 'Hoa one', status: 'unsatisfied', deadline: '2026-12-10T06:00:00.000Z',
      clock: clock({ state: 'open', deadline: '2026-12-10T06:00:00.000Z', basis: 'product_default' }) }], 'America/New_York');
    const chip = deadlineCellOf('Hoa one').querySelector('[data-basis="product_default"]');
    expect(chip).not.toBeNull();
    // The title cell may show a statute cite; the chip must not claim one.
    expect(chip).not.toHaveTextContent(/statute|§/i);
  });

  it('keeps Posted for a satisfied record and a dash when there is no clock', () => {
    renderQueue([
      { ...base, id: 7, title: 'Done one', status: 'satisfied', deadline: null, clock: undefined },
      { ...base, id: 8, title: 'No clock', status: 'unsatisfied', deadline: '2026-12-10T06:00:00.000Z', clock: undefined },
    ]);
    expect(deadlineCellOf('Done one')).toHaveTextContent('Posted');
    expect(deadlineCellOf('No clock')).toHaveTextContent('—');
  });

  it('an aged-out record reads "Owed now", even a rolling one with no deadline', () => {
    renderQueue([
      { ...base, id: 11, title: 'Aged out', status: 'unsatisfied', deadline: null, clock: clock({ state: 'out_of_window' }) },
      { ...base, id: 12, title: 'Aged rolling', status: 'overdue', deadline: null, rollingWindow: { months: 12 },
        clock: clock({ state: 'out_of_window' }) },
    ]);
    expect(deadlineCellOf('Aged out')).toHaveTextContent('Owed now');
    expect(deadlineCellOf('Aged rolling')).toHaveTextContent('Owed now');
    expect(deadlineCellOf('Aged rolling')).not.toHaveTextContent('Rolling');
  });

  it('a rolling record whose clock is met still reads "Rolling 12 mo"', () => {
    renderQueue([{ ...base, id: 13, title: 'Rolling met', status: 'unsatisfied', deadline: null, rollingWindow: { months: 12 },
      clock: clock({ state: 'met', postedAt: '2026-11-01T00:00:00.000Z' }) }]);
    expect(deadlineCellOf('Rolling met')).toHaveTextContent('Rolling 12 mo');
  });

  it('draws the selected filter chip and row in ink, not coral', () => {
    renderQueue([{ ...base, title: 'Sel one', status: 'unsatisfied', deadline: null, clock: undefined }]);
    const chip = screen.getByRole('button', { name: /^All/ });
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(chip.className).not.toMatch(/interactive/);
    expect(chip.className).toMatch(/bg-surface-muted/);
  });
});
