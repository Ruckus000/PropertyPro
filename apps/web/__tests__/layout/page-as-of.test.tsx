/**
 * The running head's "As of" stamp: how the instant is worded (formatAsOf),
 * and how a page hands it to the strip (PageAsOf -> provider -> usePageAsOf).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { StrictMode, useState, type ReactNode } from 'react';

import {
  PageAsOf,
  PageAsOfProvider,
  formatAsOf,
  usePageAsOf,
  usePageAsOfClaims,
  useReadAt,
} from '../../src/components/layout/page-as-of';

afterEach(cleanup);

const NY = 'America/New_York';
const LA = 'America/Los_Angeles';
// Nov 30 2026, 14:41 UTC = 9:41 AM EST.
const AT = new Date('2026-11-30T14:41:00Z');
const SAME_DAY = new Date('2026-11-30T20:00:00Z');
const NEXT_DAY = new Date('2026-12-01T20:00:00Z');

describe('formatAsOf', () => {
  it('words the instant in the community zone', () => {
    expect(formatAsOf(AT, NEXT_DAY, NY, NY).full).toBe('As of Nov 30, 9:41 AM');
  });

  it('appends the community zone name when the viewer offset differs', () => {
    expect(formatAsOf(AT, NEXT_DAY, NY, LA).full).toBe('As of Nov 30, 9:41 AM EST');
  });

  it('adds no zone name when the offsets are equal, even for different zone ids', () => {
    // New York and Toronto share an offset in November.
    expect(formatAsOf(AT, NEXT_DAY, NY, 'America/Toronto').full).toBe('As of Nov 30, 9:41 AM');
  });

  it('compares offsets at that instant, not today', () => {
    // July: New York is EDT (-4), Phoenix stays -7; Los Angeles is PDT (-7).
    const summer = new Date('2026-07-15T14:41:00Z');
    expect(formatAsOf(summer, summer, NY, 'America/Phoenix').full).toBe('As of Jul 15, 10:41 AM EDT');
  });

  it('drops the date from the short form only when the instant is today there', () => {
    expect(formatAsOf(AT, SAME_DAY, NY, NY).short).toBe('As of 9:41 AM');
    expect(formatAsOf(AT, NEXT_DAY, NY, NY).short).toBe('As of Nov 30, 9:41 AM');
  });

  it('decides "today" in the community zone, not the viewer or UTC', () => {
    // 03:00 UTC Dec 1 is still Nov 30 in New York.
    const lateNow = new Date('2026-12-01T03:00:00Z');
    expect(formatAsOf(AT, lateNow, NY, NY).short).toBe('As of 9:41 AM');
  });

  it('keeps the zone name on the short form too', () => {
    expect(formatAsOf(AT, SAME_DAY, NY, LA).short).toBe('As of 9:41 AM EST');
  });
});

function Strip() {
  const at = usePageAsOf();
  return <p data-testid="strip">{at ? at.toISOString() : 'none'}</p>;
}

function Harness({ children }: { children: ReactNode }) {
  return (
    <PageAsOfProvider>
      <Strip />
      {children}
    </PageAsOfProvider>
  );
}

describe('PageAsOf', () => {
  it('publishes a Date, a number and an ISO string alike', () => {
    for (const at of [AT, AT.getTime(), AT.toISOString()]) {
      const { unmount } = render(<Harness><PageAsOf at={at} /></Harness>);
      expect(screen.getByTestId('strip')).toHaveTextContent(AT.toISOString());
      unmount();
    }
  });

  it.each([[0], [null], [undefined], [Number.NaN], ['not a date']])('publishes nothing for %s', (at) => {
    render(<Harness><PageAsOf at={at as never} /></Harness>);
    expect(screen.getByTestId('strip')).toHaveTextContent('none');
  });

  it('clears on unmount', () => {
    const { rerender } = render(<Harness><PageAsOf at={AT} /></Harness>);
    expect(screen.getByTestId('strip')).toHaveTextContent(AT.toISOString());
    rerender(<Harness>{null}</Harness>);
    expect(screen.getByTestId('strip')).toHaveTextContent('none');
  });

  it('keeps the old time until a new one arrives, and drops it when the value goes bad', () => {
    const { rerender } = render(<Harness><PageAsOf at={AT} /></Harness>);
    const later = new Date('2026-11-30T15:00:00Z');
    rerender(<Harness><PageAsOf at={later} /></Harness>);
    expect(screen.getByTestId('strip')).toHaveTextContent(later.toISOString());
    rerender(<Harness><PageAsOf at={undefined} /></Harness>);
    expect(screen.getByTestId('strip')).toHaveTextContent('none');
  });

  it('shows B after mount A, mount B, unmount A', () => {
    const b = new Date('2026-11-30T16:00:00Z');
    let setShowA: (v: boolean) => void = () => {};
    function Pair() {
      const [showA, set] = useState(true);
      setShowA = set;
      return (
        <>
          {showA ? <PageAsOf at={AT} /> : null}
          <PageAsOf at={b} />
        </>
      );
    }
    render(<Harness><Pair /></Harness>);
    expect(screen.getByTestId('strip')).toHaveTextContent(b.toISOString());
    act(() => setShowA(false));
    expect(screen.getByTestId('strip')).toHaveTextContent(b.toISOString());
  });

  it('shows none after mount A, unmount A', () => {
    const { rerender } = render(<Harness><PageAsOf at={AT} /></Harness>);
    rerender(<Harness>{null}</Harness>);
    expect(screen.getByTestId('strip')).toHaveTextContent('none');
  });

  it('does not re-render a reader of the setter context when the stamp changes', () => {
    // A merged context would re-render every PageAsOf when the value it wrote comes back.
    let renders = 0;
    function SetterReader() {
      usePageAsOfClaims();
      renders += 1;
      return null;
    }
    const { rerender } = render(<Harness><SetterReader /><PageAsOf at={AT} /></Harness>);
    expect(screen.getByTestId('strip')).toHaveTextContent(AT.toISOString());
    rerender(<Harness><SetterReader /><PageAsOf at={new Date('2026-11-30T16:00:00Z')} /></Harness>);
    expect(screen.getByTestId('strip')).toHaveTextContent('2026-11-30T16:00:00.000Z');
    // Mount, plus one for the explicit rerender (the Harness re-renders its children); never for a stamp change.
    expect(renders).toBe(2);
  });

  it('ends with the stamp claimed under strict-mode double effects', () => {
    render(<StrictMode><Harness><PageAsOf at={AT} /></Harness></StrictMode>);
    expect(screen.getByTestId('strip')).toHaveTextContent(AT.toISOString());
  });

  it('shows none after mount A, mount B, unmount B (accepted: A does not reclaim)', () => {
    let setShowB: (v: boolean) => void = () => {};
    function Pair() {
      const [showB, set] = useState(true);
      setShowB = set;
      return (
        <>
          <PageAsOf at={AT} />
          {showB ? <PageAsOf at={new Date('2026-11-30T16:00:00Z')} /> : null}
        </>
      );
    }
    render(<Harness><Pair /></Harness>);
    act(() => setShowB(false));
    expect(screen.getByTestId('strip')).toHaveTextContent('none');
  });

  it('usePageAsOf is null outside a provider', () => {
    const { result } = renderHook(() => usePageAsOf());
    expect(result.current).toBeNull();
  });
});

describe('useReadAt', () => {
  type Q = { data: unknown; dataUpdatedAt: number; isError?: boolean; pageCount?: number; hold?: boolean };
  const hook = (q: Q) => renderHook(({ q }) => useReadAt({ isError: false, ...q }), { initialProps: { q } });

  it('returns the query time once there is data', () => {
    expect(hook({ data: [1], dataUpdatedAt: 1000 }).result.current).toBe(1000);
  });

  it('keeps the old time while placeholder rows show with dataUpdatedAt 0', () => {
    const { result, rerender } = hook({ data: [1], dataUpdatedAt: 1000 });
    rerender({ q: { data: [1], dataUpdatedAt: 0 } });
    expect(result.current).toBe(1000);
    rerender({ q: { data: [2], dataUpdatedAt: 2000 } });
    expect(result.current).toBe(2000);
  });

  it('never shows an empty frame between two real values', () => {
    const seen: Array<number | undefined> = [];
    function Probe({ q }: { q: Q }) {
      seen.push(useReadAt({ isError: false, ...q }));
      return null;
    }
    const { rerender } = render(<Probe q={{ data: [1], dataUpdatedAt: 1000 }} />);
    rerender(<Probe q={{ data: [1], dataUpdatedAt: 0 }} />);
    rerender(<Probe q={{ data: [2], dataUpdatedAt: 2000 }} />);
    expect(seen.every((v) => v !== undefined)).toBe(true);
  });

  it('is undefined with no data, as after a failed first load', () => {
    expect(hook({ data: undefined, dataUpdatedAt: 0 }).result.current).toBeUndefined();
  });

  it('is undefined while the query is in error even with cached data, and returns when it clears', () => {
    const { result, rerender } = hook({ data: [1], dataUpdatedAt: 1000 });
    rerender({ q: { data: [1], dataUpdatedAt: 1000, isError: true } });
    expect(result.current).toBeUndefined();
    rerender({ q: { data: [1], dataUpdatedAt: 1000, isError: false } });
    expect(result.current).toBe(1000);
  });

  it('ignores a time that arrives with more pages, but not a refetch of the same pages', () => {
    const { result, rerender } = hook({ data: [1], dataUpdatedAt: 1000, pageCount: 1 });
    rerender({ q: { data: [1], dataUpdatedAt: 2000, pageCount: 2 } });
    expect(result.current).toBe(1000);
    rerender({ q: { data: [1], dataUpdatedAt: 3000, pageCount: 2 } });
    expect(result.current).toBe(3000);
  });

  it('takes the first read of a new key although its page count rose from none', () => {
    const { result, rerender } = hook({ data: [1], dataUpdatedAt: 1000, pageCount: 3 });
    rerender({ q: { data: undefined, dataUpdatedAt: 0, pageCount: 0 } });
    rerender({ q: { data: [2], dataUpdatedAt: 5000, pageCount: 1 } });
    expect(result.current).toBe(5000);
  });

  it('holds the stamp while `hold` is set, and takes the first page again when it clears', () => {
    const { result, rerender } = hook({ data: [1], dataUpdatedAt: 1000, hold: false });
    rerender({ q: { data: [1], dataUpdatedAt: 0, hold: true } });
    rerender({ q: { data: [2], dataUpdatedAt: 2000, hold: true } });
    expect(result.current).toBe(1000);
    rerender({ q: { data: [1], dataUpdatedAt: 1000, hold: false } });
    expect(result.current).toBe(1000);
  });
});
