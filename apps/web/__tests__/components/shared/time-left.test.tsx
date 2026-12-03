// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { TimeLeft, Pips } from '@/components/shared/time-left';
import type { TimeLeftClock } from '@/lib/meetings/meeting-status';

const DAY = 86_400_000;
const NOW = new Date('2026-12-01T12:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();

function chip(props: Partial<React.ComponentProps<typeof TimeLeft>> & { clock: TimeLeftClock }) {
  return render(
    <TimeLeft level="urgent" basis="statute" now={NOW} timeZone="America/New_York" {...props} />,
  );
}

describe('TimeLeft', () => {
  it('open +9d: words, four pips with three filled', () => {
    const { container } = chip({
      clock: { state: 'open', deadline: iso(NOW.getTime() + 9 * DAY + 3_600_000), postedAt: null },
    });
    expect(container.textContent).toContain('9 days left');
    const pips = container.querySelectorAll('[data-pips] i');
    expect(pips).toHaveLength(4);
    expect(container.querySelectorAll('[data-pips] i.bg-status-warning')).toHaveLength(3);
  });

  it('a stale open clock past its deadline says overdue, never left', () => {
    const { container } = chip({
      level: 'critical',
      clock: { state: 'open', deadline: iso(NOW.getTime() - 5 * 60_000), postedAt: null },
    });
    expect(container.textContent).toContain('overdue');
    expect(container.textContent).not.toContain('left');
  });

  it('met_late reads the same at any later now and shows no pips', () => {
    const d = Date.parse('2026-11-01T12:00:00Z');
    const clock: TimeLeftClock = { state: 'met_late', deadline: iso(d), postedAt: iso(d + 3 * DAY) };
    const a = chip({ clock, level: 'critical', now: new Date(d + 4 * DAY) });
    const b = chip({ clock, level: 'critical', now: new Date(d + 200 * DAY) });
    expect(a.container.textContent).toContain('Posted 3 days late');
    expect(b.container.textContent).toBe(a.container.textContent);
    expect(a.container.querySelector('[data-pips]')).toBeNull();
  });

  it('out_of_window says Owed now with critical pips', () => {
    const { container } = chip({
      level: 'critical',
      clock: { state: 'out_of_window', deadline: null, postedAt: null },
    });
    expect(container.textContent).toContain('Owed now');
    expect(container.querySelectorAll('[data-pips] i.bg-status-danger')).toHaveLength(4);
  });

  it('level null renders nothing', () => {
    const { container } = chip({
      level: null,
      clock: { state: 'open', deadline: iso(NOW.getTime() + DAY), postedAt: null },
    });
    expect(container.firstChild).toBeNull();
  });

  it('shows the community day, not the viewer day', () => {
    const clock: TimeLeftClock = { state: 'open', deadline: '2026-12-04T06:00:00Z', postedAt: null };
    const ny = chip({ clock });
    expect(ny.container.textContent).toContain('Dec 4');
    expect(ny.container.textContent).toContain('1:00 AM');
    const la = chip({ clock, timeZone: 'America/Los_Angeles' });
    expect(la.container.textContent).toContain('Dec 3');
  });

  it('short form abbreviates and labels the whole chip', () => {
    const { container } = chip({
      short: true,
      clock: { state: 'open', deadline: iso(NOW.getTime() + 9 * DAY + 3_600_000), postedAt: null },
    });
    expect(container.querySelector('.sr-only')?.textContent).toMatch(/^Due in 9 days, .*urgent$/);
    expect(container.querySelector('[aria-label]')).toBeNull();
    const visible = container.querySelector('[aria-hidden="true"]:not([data-pips])');
    expect(visible?.textContent).toBe('9d');
    expect(visible?.textContent).not.toContain('Dec');
  });

  it('short overdue and hours forms', () => {
    const over = chip({
      short: true,
      level: 'critical',
      clock: { state: 'overdue', deadline: iso(NOW.getTime() - 2 * DAY - 1000), postedAt: null },
    });
    expect(over.container.textContent).toContain('2d over');
    expect(over.container.querySelector('.sr-only')?.textContent).toMatch(
      /^2 days overdue, .*critical$/,
    );
    const hrs = chip({
      short: true,
      clock: { state: 'open', deadline: iso(NOW.getTime() + 5 * 3_600_000 + 1000), postedAt: null },
    });
    expect(hrs.container.textContent).toContain('5h');
    const soon = chip({
      short: true,
      clock: { state: 'open', deadline: iso(NOW.getTime() + 600_000), postedAt: null },
    });
    expect(soon.container.textContent).toContain('<1h');
  });

  it('renders nothing when it would have to invent words', () => {
    const d = iso(NOW.getTime() - DAY);
    expect(chip({ clock: { state: 'met_late', deadline: d, postedAt: null } }).container.firstChild).toBeNull();
    expect(
      chip({ clock: { state: 'met_late', deadline: d, postedAt: iso(NOW.getTime() - 2 * DAY) } }).container
        .firstChild,
    ).toBeNull();
    expect(chip({ clock: { state: 'open', deadline: null, postedAt: null } }).container.firstChild).toBeNull();
  });

  it('overdue long form reads overdue with four critical pips', () => {
    const { container } = chip({
      level: 'critical',
      clock: { state: 'overdue', deadline: iso(NOW.getTime() - 2 * DAY - 1000), postedAt: null },
    });
    expect(container.textContent).toContain('2 days overdue');
    expect(container.querySelectorAll('[data-pips] i.bg-status-danger')).toHaveLength(4);
  });

  it('carries data-basis', () => {
    const { container } = chip({
      basis: 'product_default',
      clock: { state: 'open', deadline: iso(NOW.getTime() + DAY), postedAt: null },
    });
    expect(container.firstElementChild?.getAttribute('data-basis')).toBe('product_default');
  });
});

describe('TimeLeft width', () => {
  // The root is capped at its container and wraps, so the stamp drops to its own line
  // rather than being cut off: a statutory deadline is never truncated.
  it('wraps the stamp instead of truncating it', () => {
    const { container } = chip({
      clock: { state: 'open', deadline: iso(NOW.getTime() + 9 * DAY), postedAt: null },
    });
    const root = container.firstElementChild as HTMLElement;
    expect(root.classList.contains('flex-wrap')).toBe(true);
    expect(root.classList.contains('max-w-full')).toBe(true);
    expect(container.querySelector('.truncate')).toBeNull();
  });
});

describe('Pips', () => {
  it.each([
    ['calm', 1],
    ['aware', 2],
    ['urgent', 3],
    ['critical', 4],
  ] as const)('%s fills %i', (level, n) => {
    const { container } = render(<Pips level={level} />);
    expect(container.querySelectorAll('[data-pips] i:not(.bg-edge-strong)')).toHaveLength(n);
  });
});
