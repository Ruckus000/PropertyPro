// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import type { AttentionItem } from '@/lib/dashboard/attention-queue';
import type { AgendaDay } from '@/lib/dashboard/week-agenda';
import { AttentionQueueList } from '@/components/dashboard/overview/attention-queue-list';
import { WeekAgendaList } from '@/components/dashboard/overview/week-agenda-list';
import { QuickActions } from '@/components/dashboard/overview/quick-actions';

const COMMUNITY_ID = 42;
const NOW = new Date('2026-11-02T12:00:00Z');
const CLOCK = { now: NOW, timeZone: 'America/New_York' };

function item(n: number, tier: AttentionItem['tier'] = 'urgent'): AttentionItem {
  return {
    id: `compliance:${n}`,
    kind: 'compliance',
    tier,
    title: `Post item ${n}`,
    detail: `Due Fri Nov ${n}`,
    dueAt: '2026-11-06T17:00:00.000Z',
    action: { label: 'Upload', href: `/communities/${COMMUNITY_ID}/compliance` },
    clock: null,
    basis: 'statute',
  };
}

const DAYS: AgendaDay[] = Array.from({ length: 7 }, (_, i) => ({
  dateKey: `2026-11-0${i + 2}`,
  weekdayLabel: `Day ${i + 2}`,
  isToday: i === 0,
  entries: i === 1 ? [{ id: 'm1', label: 'Board meeting', kind: 'event', at: '2026-11-03T23:00:00.000Z' }] : [],
}));

describe('AttentionQueueList', () => {
  it('queue caps at 6 with a View all link to /communities/{id}/compliance', () => {
    const items = Array.from({ length: 9 }, (_, i) => item(i + 1));
    render(<AttentionQueueList items={items} communityId={COMMUNITY_ID} error={false} {...CLOCK} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(6);
    const link = screen.getByRole('link', { name: 'View all in Compliance' });
    expect(link).toHaveAttribute('href', `/communities/${COMMUNITY_ID}/compliance`);
  });

  it('shows no View all link at 6 or fewer', () => {
    render(<AttentionQueueList items={[item(1)]} communityId={COMMUNITY_ID} error={false} {...CLOCK} />);
    expect(screen.queryByRole('link', { name: /View all/ })).toBeNull();
  });

  it('zero tiers have no chip', () => {
    render(<AttentionQueueList items={[item(1, 'urgent'), item(2, 'urgent')]} communityId={COMMUNITY_ID} error={false} {...CLOCK} />);
    expect(screen.getByText('2 due this week')).toBeInTheDocument();
    expect(screen.queryByText(/overdue/i)).toBeNull();
    expect(screen.queryByText(/coming up/i)).toBeNull();
  });

  it('row status has visible text', () => {
    render(<AttentionQueueList items={[item(1, 'critical')]} communityId={COMMUNITY_ID} error={false} {...CLOCK} />);
    const row = screen.getByRole('listitem');
    expect(within(row).getByText('Overdue')).toBeVisible();
    expect(within(row).getByText('Post item 1')).toBeInTheDocument();
    expect(within(row).getByRole('link', { name: 'Upload' })).toHaveAttribute('href', `/communities/${COMMUNITY_ID}/compliance`);
  });

  it('tier marks are status glyphs with words, and never draw in the brand (coral) colour', () => {
    const { container } = render(
      <AttentionQueueList items={[item(1, 'critical'), item(2, 'aware')]} communityId={COMMUNITY_ID} error={false} {...CLOCK} />,
    );
    expect(screen.getByText('1 coming up')).toBeInTheDocument();
    expect(screen.getByText('1 overdue')).toBeInTheDocument();
    expect(within(screen.getAllByRole('listitem')[1]!).getByText('Coming up')).toBeInTheDocument();
    expect(container.innerHTML).not.toContain('status-brand');
    expect(container.innerHTML).not.toContain('text-interactive');
  });

  it('a row with a clock shows the time-left chip in place of the tier word and the date line', () => {
    const clock = { state: 'open' as const, deadline: '2026-11-05T17:00:00.000Z', postedAt: null };
    render(
      <AttentionQueueList
        items={[{ ...item(1, 'urgent'), detail: '14 days before the meeting', clock, basis: 'governing-docs' }]}
        communityId={COMMUNITY_ID}
        error={false}
        {...CLOCK}
      />,
    );
    const row = screen.getByRole('listitem');
    expect(row.querySelector('[data-basis="governing-docs"]')).not.toBeNull();
    expect(within(row).getByText('3 days left')).toBeInTheDocument();
    expect(within(row).queryByText('Due this week')).toBeNull();
    expect(within(row).getByText('14 days before the meeting')).toBeInTheDocument();
  });

  it('a row with no clock keeps its tier word and its detail words', () => {
    render(<AttentionQueueList items={[item(1, 'urgent')]} communityId={COMMUNITY_ID} error={false} {...CLOCK} />);
    const row = screen.getByRole('listitem');
    expect(row.querySelector('[data-basis]')).toBeNull();
    expect(within(row).getByText('Due this week')).toBeInTheDocument();
    expect(within(row).getByText('Due Fri Nov 1')).toBeInTheDocument();
  });

  it('shows the status sentence body under the title when one is given', () => {
    render(
      <AttentionQueueList items={[item(1)]} communityId={COMMUNITY_ID} error={false} description="8 of 10 checklist documents are posted." {...CLOCK} />,
    );
    expect(screen.getByText('8 of 10 checklist documents are posted.')).toBeInTheDocument();
  });

  it('row action and View all link meet the touch-target minimums (44px mobile, 32px md+ for the row action, 36px md+ for View all)', () => {
    const items = Array.from({ length: 7 }, (_, i) => item(i + 1));
    render(<AttentionQueueList items={items} communityId={COMMUNITY_ID} error={false} {...CLOCK} />);
    const action = within(screen.getAllByRole('listitem')[0]!).getByRole('link', { name: 'Upload' });
    expect(action.className).toContain('h-11');
    expect(action.className).toContain('md:h-8');
    const viewAll = screen.getByRole('link', { name: 'View all in Compliance' });
    expect(viewAll.className).toContain('min-h-11');
    expect(viewAll.className).toContain('md:min-h-9');
    expect(viewAll.className).toContain('inline-flex');
  });

  it('empty queue shows the all-set preset', () => {
    render(<AttentionQueueList items={[]} communityId={COMMUNITY_ID} error={false} {...CLOCK} />);
    expect(screen.getByText("You're all set!")).toBeInTheDocument();
  });

  it('error keeps the rows that loaded, under the banner', () => {
    render(<AttentionQueueList items={[item(1)]} communityId={COMMUNITY_ID} error {...CLOCK} />);
    expect(screen.getByText(/couldn't load your to-do list/i)).toBeInTheDocument();
    expect(screen.getByText('Post item 1')).toBeInTheDocument();
  });

  it('error with no rows never shows the all-clear empty state', () => {
    render(<AttentionQueueList items={[]} communityId={COMMUNITY_ID} error {...CLOCK} />);
    expect(screen.getByText(/couldn't load your to-do list/i)).toBeInTheDocument();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.queryByText(/all set|require your attention/i)).toBeNull();
  });

  it('error shows the danger banner', () => {
    render(<AttentionQueueList items={null} communityId={COMMUNITY_ID} error {...CLOCK} />);
    expect(screen.getByText("We couldn't load your to-do list. Please refresh the page.")).toBeInTheDocument();
  });

  it('null queue renders nothing', () => {
    const { container } = render(<AttentionQueueList items={null} communityId={COMMUNITY_ID} error={false} {...CLOCK} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('WeekAgendaList', () => {
  it('agenda marks today with aria-current=date', () => {
    render(<WeekAgendaList days={DAYS} />);
    expect(screen.getAllByRole('listitem').filter((li) => li.getAttribute('aria-current') === 'date')).toHaveLength(1);
    expect(screen.getByText('Board meeting')).toBeInTheDocument();
    expect(screen.getAllByText('Nothing scheduled')).toHaveLength(6);
    expect(screen.queryByText(/couldn't load/i)).toBeNull();
  });

  it('entry labels and weekday labels are 16px (text-base); only metadata stays small', () => {
    render(<WeekAgendaList days={DAYS} />);
    expect(screen.getByText('Board meeting').className).toContain('text-base');
    const today = screen.getAllByRole('listitem').find((li) => li.getAttribute('aria-current') === 'date')!;
    const weekday = today.firstElementChild as HTMLElement;
    expect(weekday.className).toContain('text-base');
    expect(within(today).getByText('Today').className).toContain('text-xs');
  });

  it('error shows the danger banner above days that still render', () => {
    render(<WeekAgendaList days={DAYS} error />);
    expect(screen.getByText("We couldn't load this week's schedule. Please refresh the page.")).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').filter((li) => li.getAttribute('aria-current') === 'date')).toHaveLength(1);
    expect(screen.getByText('Board meeting')).toBeInTheDocument();
  });
});

describe('QuickActions', () => {
  it('renders each action as a link', () => {
    render(<QuickActions actions={[{ id: 'a', label: 'New announcement', href: '/announcements/new', icon: 'megaphone' }]} />);
    expect(screen.getByRole('link', { name: 'New announcement' })).toHaveAttribute('href', '/announcements/new');
  });
});

describe('overview components — axe', () => {
  it('queue + agenda have no violations', async () => {
    const items = [item(1, 'critical'), item(2, 'urgent'), item(3, 'aware')];
    const { container } = render(
      <div>
        <AttentionQueueList items={items} communityId={COMMUNITY_ID} error={false} {...CLOCK} />
        <WeekAgendaList days={DAYS} />
      </div>,
    );
    expect(screen.getAllByRole('listitem').length).toBeGreaterThan(3);
    expect(await axe(container)).toHaveNoViolations();
  });
});
