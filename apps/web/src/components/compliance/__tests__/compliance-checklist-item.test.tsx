import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ComplianceChecklistItem, type ChecklistItemData } from '../compliance-checklist-item';

const NOW = new Date('2026-12-01T12:00:00Z');
const H = 60 * 60 * 1000;
const D = 24 * H;

function item(over: Partial<ChecklistItemData>): ChecklistItemData {
  return {
    id: 1,
    templateKey: '718_bylaws',
    title: 'Bylaws',
    category: 'governing_documents',
    status: 'unsatisfied',
    ...over,
  };
}
const at = (ms: number) => new Date(+NOW + ms).toISOString();

describe('ComplianceChecklistItem deadline label', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it('counts down with the shared formatter, never rounding up', () => {
    render(<ComplianceChecklistItem item={item({ deadline: at(5 * D - 1) })} />);
    expect(screen.getByText('4 days left')).toBeTruthy();
  });

  it('an overdue row one hour past reads "1 hour overdue" in the danger colour', () => {
    render(<ComplianceChecklistItem item={item({ status: 'overdue', deadline: at(-H) })} />);
    const label = screen.getByText('1 hour overdue');
    expect(label.className).toContain('text-status-danger');
  });

  it('never reads "Due today"', () => {
    render(<ComplianceChecklistItem item={item({ deadline: at(3 * H) })} />);
    expect(screen.queryByText(/due today/i)).toBeNull();
    expect(screen.getByText('3 hours left')).toBeTruthy();
  });

  it('an unsatisfied row at 7 days or less is warning, beyond that tertiary', () => {
    const { unmount } = render(<ComplianceChecklistItem item={item({ deadline: at(7 * D) })} />);
    expect(screen.getByText('7 days left').className).toContain('text-status-warning');
    unmount();
    render(<ComplianceChecklistItem item={item({ deadline: at(7 * D + H) })} />);
    expect(screen.getByText('7 days left').className).toContain('text-content-tertiary');
  });

  it('satisfied, not applicable and no deadline keep their words', () => {
    const { unmount } = render(<ComplianceChecklistItem item={item({ status: 'satisfied', deadline: at(D) })} />);
    expect(screen.getByText('Satisfied')).toBeTruthy();
    unmount();
    const r2 = render(<ComplianceChecklistItem item={item({ status: 'not_applicable' })} />);
    expect(screen.getByText('N/A')).toBeTruthy();
    r2.unmount();
    render(<ComplianceChecklistItem item={item({})} />);
    expect(screen.queryByText(/left|overdue/)).toBeNull();
  });

  it('a row whose record has aged out reads "Owed now" in the danger colour, with no duration', () => {
    const clock = { state: 'out_of_window', deadline: null, postedAt: at(-400 * D), basis: 'statute' } as const;
    const { unmount } = render(<ComplianceChecklistItem item={item({ status: 'unsatisfied', deadline: at(-3 * D), clock })} />);
    const label = screen.getByText('Owed now');
    expect(label.className).toContain('text-status-danger');
    expect(screen.queryByText(/overdue|left/)).toBeNull();
    unmount();
    render(<ComplianceChecklistItem item={item({ status: 'overdue', deadline: at(-3 * D), clock })} />);
    expect(screen.getByText('Owed now').className).toContain('text-status-danger');
  });

  it('a malformed deadline renders no label instead of throwing', () => {
    expect(() => render(<ComplianceChecklistItem item={item({ deadline: 'not-a-date' })} />)).not.toThrow();
    expect(screen.queryByText(/left|overdue|Owed/)).toBeNull();
  });
});
