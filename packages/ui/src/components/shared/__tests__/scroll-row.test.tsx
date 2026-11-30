import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QuickFilterTabs } from '../quick-filter-tabs';
import { ScrollRow } from '../scroll-row';

// jsdom has no layout: a 300px row holding 100px choices, positions following scrollLeft.
const WIDTH = 300;
const ITEM = 100;
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(WIDTH);
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.children.length * ITEM;
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const row = this.closest<HTMLElement>('[data-fade]');
    if (!row || row === this) return new DOMRect(0, 0, WIDTH, 44);
    const i = Array.from(row.children).indexOf(this);
    return new DOMRect(i * ITEM - row.scrollLeft, 0, ITEM, 44);
  });
});
afterEach(() => vi.restoreAllMocks());

const tabs = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `T${i}`, value: `t${i}` }));
const row = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-fade]')!;

describe('ScrollRow', () => {
  it('stays on one line below md and wraps from md', () => {
    const { container } = render(<ScrollRow><button>a</button></ScrollRow>);
    expect(row(container)).toHaveClass('flex-nowrap', 'overflow-x-auto', 'md:flex-wrap', 'md:overflow-visible');
  });

  it('draws no fade when everything fits', () => {
    const { container } = render(<QuickFilterTabs tabs={tabs(3)} active="t0" onChange={() => {}} />);
    expect(row(container)).toHaveAttribute('data-fade', 'none');
    expect(row(container).className).not.toContain('mask-image');
  });

  it('fades the edge that has more, and both in the middle', () => {
    const { container } = render(<QuickFilterTabs tabs={tabs(8)} active="t0" onChange={() => {}} />);
    const el = row(container);
    const at = (left: number) => {
      el.scrollLeft = left;
      fireEvent.scroll(el);
      return el.getAttribute('data-fade');
    };
    expect(el).toHaveAttribute('data-fade', 'end');
    expect(el.className).toContain('transparent)]');
    expect(at(250)).toBe('both');
    expect(at(500)).toBe('start');
    expect(at(0)).toBe('end');
  });

  it('scrolls the selected choice into the row, and follows a new selection', () => {
    const list = tabs(8);
    const { container, rerender } = render(<QuickFilterTabs tabs={list} active="t6" onChange={() => {}} />);
    expect(row(container).scrollLeft).toBe(400);
    rerender(<QuickFilterTabs tabs={list} active="t0" onChange={() => {}} />);
    expect(row(container).scrollLeft).toBe(0);
  });

  it('leaves a person where they scrolled to when nothing new is selected', () => {
    const list = tabs(8);
    const { container, rerender } = render(<QuickFilterTabs tabs={list} active="t0" onChange={() => {}} />);
    row(container).scrollLeft = 300;
    rerender(<QuickFilterTabs tabs={list} active="t0" onChange={() => {}} />);
    expect(row(container).scrollLeft).toBe(300);
  });

  it('brings a half-hidden choice clear of the edge on keyboard focus, not on a mouse press', () => {
    const { container } = render(<QuickFilterTabs tabs={tabs(8)} active="t0" onChange={() => {}} />);
    const el = row(container);
    el.scrollLeft = 50; // T3 spans 250 to 350 in a 300px row
    const button = screen.getByRole('button', { name: 'T3' });
    const matches = vi.spyOn(button, 'matches').mockReturnValue(false);
    fireEvent.focus(button);
    expect(el.scrollLeft).toBe(50);
    matches.mockReturnValue(true);
    fireEvent.focus(button);
    expect(matches).toHaveBeenCalledWith(':focus-visible');
    expect(el.scrollLeft).toBe(100);
  });

  it('every choice is its own tab stop, and the row adds none', () => {
    const { container } = render(<QuickFilterTabs tabs={tabs(8)} active="t0" onChange={() => {}} />);
    expect(row(container)).not.toHaveAttribute('tabindex');
    for (const button of screen.getAllByRole('button')) {
      expect(button.tabIndex).toBe(0);
      expect(button).toHaveClass('shrink-0', 'focus-visible:ring-inset');
    }
  });

  it('a selected coral tab has a ring that is not coral on coral', () => {
    render(<QuickFilterTabs tabs={tabs(2)} active="t0" onChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'T0' })).toHaveClass('focus-visible:ring-white');
    expect(screen.getByRole('button', { name: 'T0' })).not.toHaveClass('focus-visible:ring-focus');
  });
});
