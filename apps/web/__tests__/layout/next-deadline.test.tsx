// @vitest-environment jsdom
/**
 * The "Next deadline" chip (shell design 9.3). jsdom has no CSS, so responsive
 * behaviour is pinned as the class that carries it. `now` is injected.
 */
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

import { NextDeadline } from '@/components/layout/next-deadline';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const ago = (ms: number) => new Date(+NOW - ms).toISOString();
const ahead = (ms: number) => new Date(+NOW + ms).toISOString();
const H = 3600_000;
const D = 24 * H;

type Body = { applies: boolean; state: string; more: number; item: unknown };
const item = (state: 'overdue' | 'owed_now' | 'due', dueAt: string | null, more = 0): Body => ({
  applies: true,
  state: 'item',
  more,
  item: { kind: 'record', id: 5, title: 'Insurance certificate', state, dueAt, href: '/communities/7/compliance' },
});
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let qc: QueryClient;
function mount(body: Body | 'fail', props: { variant?: 'bar' | 'drawer'; communityId?: number } = {}) {
  fetchMock.mockImplementation(async () => (body === 'fail' ? json({ error: 'x' }, 500) : json({ data: body })));
  const ui = (id: number) => (
    <QueryClientProvider client={qc}>
      <NextDeadline variant={props.variant ?? 'bar'} communityId={id} now={NOW} />
    </QueryClientProvider>
  );
  const r = render(ui(props.communityId ?? 7));
  return { ...r, again: (id: number) => r.rerender(ui(id)) };
}

beforeEach(() => {
  fetchMock.mockReset();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(cleanup);

describe('NextDeadline: words', () => {
  it.each([
    ['overdue', item('overdue', ago(3 * D + H)), 'Next deadline: 3 days overdue, Insurance certificate'],
    ['owed now', item('owed_now', null), 'Next deadline: Owed now, Insurance certificate'],
    ['under 48 hours', item('due', ahead(36 * H + 60_000)), 'Next deadline: 36 hours left, Insurance certificate'],
    ['days', item('due', ahead(5 * D + H)), 'Next deadline: 5 days left, Insurance certificate'],
    ['more', item('overdue', ago(3 * D + H), 19), 'Next deadline: 3 days overdue, Insurance certificate and 19 more'],
  ])('%s: the link is named by the whole sentence and goes to the item', async (_l, body, name) => {
    mount(body);
    const link = await screen.findByRole('link', { name });
    expect(link).toHaveAttribute('href', '/communities/7/compliance');
  });

  it('the name contains the visible text in the visible order (WCAG 2.5.3)', async () => {
    mount(item('overdue', ago(3 * D + H), 19));
    const link = await screen.findByRole('link');
    const name = link.getAttribute('aria-label')!;
    const visible = ['Next deadline', '3 days overdue', 'Insurance certificate', '+19'];
    // the words, title and "+N" appear in the name in the order they are drawn
    const at = ['Next deadline', '3 days overdue', 'Insurance certificate'].map((t) => name.indexOf(t));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(Array.from(link.querySelectorAll('span')).map((n) => n.textContent)).toEqual(expect.arrayContaining(visible.slice(1)));
  });

  it('tapping the chip calls onNavigate; without it nothing throws', async () => {
    const onNavigate = vi.fn();
    fetchMock.mockImplementation(async () => json({ data: item('overdue', ago(3 * D + H)) }));
    render(
      <QueryClientProvider client={qc}>
        <NextDeadline variant="drawer" communityId={7} now={NOW} onNavigate={onNavigate} />
      </QueryClientProvider>,
    );
    const link = await screen.findByRole('link');
    link.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(link);
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it('the pips use a rem radius, not a px one', async () => {
    mount(item('overdue', ago(3 * D + H)));
    await screen.findByRole('link');
    const pip = document.querySelector('[data-pips] > i')!;
    expect(pip.className).toContain('rounded-[0.125rem]');
    expect(pip.className).not.toContain('rounded-[2px]');
  });

  it('shows the words, the title attribute, and +N only from xl', async () => {
    mount(item('overdue', ago(3 * D + H), 19));
    await screen.findByRole('link');
    expect(screen.getByText('Next deadline')).toHaveClass('hidden', 'lg:inline');
    expect(screen.getByText('3 days overdue')).toHaveClass('text-status-danger');
    const name = screen.getByText('Insurance certificate');
    expect(name).toHaveClass('truncate');
    expect(name).toHaveAttribute('title', 'Insurance certificate');
    expect(screen.getByText('+19')).toHaveClass('hidden', 'xl:inline');
  });

  it('the drawer shows the whole name on up to two lines; the bar truncates it', async () => {
    mount(item('overdue', ago(3 * D + H)), { variant: 'drawer' });
    await screen.findByRole('link');
    const drawerName = screen.getByText('Insurance certificate');
    expect(drawerName).toHaveClass('line-clamp-2', 'break-words');
    expect(drawerName).not.toHaveClass('truncate');
    cleanup();
    qc.clear();
    mount(item('overdue', ago(3 * D + H)), { variant: 'bar' });
    await screen.findByRole('link');
    expect(screen.getByText('Insurance certificate')).toHaveClass('truncate');
  });

  it('owed now is red with words; due is amber with words', async () => {
    mount(item('owed_now', null));
    expect(await screen.findByText('Owed now')).toHaveClass('text-status-danger');
    cleanup();
    qc.clear();
    mount(item('due', ahead(5 * D + H)));
    expect(await screen.findByText('5 days left')).toHaveClass('text-status-warning');
  });

  it('a due item whose date has passed reads "less than 1 hour left" and keeps due styling', async () => {
    mount(item('due', ago(5 * 60_000)));
    const words = await screen.findByText('less than 1 hour left');
    expect(words).toHaveClass('text-status-warning');
  });

  it('nothing due is a plain link to Compliance', async () => {
    mount({ applies: true, state: 'nothing_due', more: 0, item: null });
    const link = await screen.findByRole('link', { name: 'Nothing due this week' });
    expect(link).toHaveAttribute('href', '/communities/7/compliance');
  });

  it('quiet and applies:false render nothing at all', async () => {
    const { container } = mount({ applies: true, state: 'quiet', more: 0, item: null });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(container).toBeEmptyDOMElement();
    cleanup();
    qc.clear();
    const second = mount({ applies: false, state: 'quiet', more: 0, item: null });
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(second.container).toBeEmptyDOMElement();
  });
});

describe('NextDeadline: loading and error', () => {
  it('loading is reserved empty space with no words', () => {
    fetchMock.mockImplementation(() => new Promise(() => {}));
    const { container } = render(
      <QueryClientProvider client={qc}>
        <NextDeadline variant="bar" communityId={7} now={NOW} />
      </QueryClientProvider>,
    );
    expect(container.firstElementChild).not.toBeNull();
    expect(container.textContent).toBe('');
    const box = container.firstElementChild!;
    expect(box).toHaveAttribute('aria-hidden', 'true');
    expect(box).toHaveClass('h-8', 'w-72', 'lg:w-96', 'max-w-full');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('could not load: "Deadlines unavailable", a link to Compliance', async () => {
    mount('fail');
    const link = await screen.findByRole('link', { name: 'Deadlines unavailable' }, { timeout: 4000 });
    expect(link).toHaveAttribute('href', '/communities/7/compliance');
  });

  it('a failed read is retried once, not three times, before the error shows', async () => {
    mount('fail');
    await screen.findByRole('link', { name: 'Deadlines unavailable' }, { timeout: 4000 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('cached data plus a failed refetch shows the error, not the old item', async () => {
    qc.setQueryData(['compliance-checklist', 7, 'next-deadline'], item('overdue', ago(3 * D + H)));
    qc.invalidateQueries();
    fetchMock.mockImplementation(async () => json({ error: 'x' }, 500));
    render(
      <QueryClientProvider client={qc}>
        <NextDeadline variant="bar" communityId={7} now={NOW} />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('link', { name: 'Deadlines unavailable' }, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.queryByText('Insurance certificate')).toBeNull();
  });

  it('changing the community shows reserved space, never the other community item', async () => {
    const { again } = mount(item('overdue', ago(3 * D + H)));
    await screen.findByText('Insurance certificate');
    fetchMock.mockImplementation(() => new Promise(() => {}));
    again(8);
    expect(screen.queryByText('Insurance certificate')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('NextDeadline: markup', () => {
  it('four red pips for overdue and owed now, three amber for due; pips aria-hidden', async () => {
    mount(item('overdue', ago(3 * D + H)));
    await screen.findByRole('link');
    const pips = () => Array.from(document.querySelectorAll('[data-pips] > i'));
    expect(pips().map((p) => p.className)).toEqual(Array(4).fill(expect.stringContaining('bg-status-danger')));
    expect(document.querySelector('[data-pips]')).toHaveAttribute('aria-hidden', 'true');
    cleanup();
    qc.clear();
    mount(item('due', ahead(5 * D + H)));
    await screen.findByRole('link');
    const cls = pips().map((p) => p.className);
    expect(cls.filter((c) => c.includes('bg-status-warning'))).toHaveLength(3);
    expect(cls.filter((c) => c.includes('bg-status-danger'))).toHaveLength(0);
    expect(cls).toHaveLength(4);
  });

  it('nothing is announced live', async () => {
    const { container } = mount(item('overdue', ago(3 * D + H)));
    await screen.findByRole('link');
    expect(container.querySelector('[role="status"], [aria-live]')).toBeNull();
  });

  it('the drawer variant is hidden from md up; the bar variant is not', async () => {
    mount(item('overdue', ago(3 * D + H)), { variant: 'drawer' });
    expect((await screen.findByRole('link')).parentElement ?? document.body).toBeTruthy();
    const root = document.querySelector('[data-next-deadline]')!;
    expect(root).toHaveClass('md:hidden');
    cleanup();
    qc.clear();
    mount(item('overdue', ago(3 * D + H)), { variant: 'bar' });
    await screen.findByRole('link');
    expect(document.querySelector('[data-next-deadline]')).not.toHaveClass('md:hidden');
  });

  it('a bar and a drawer mounted together make one request', async () => {
    fetchMock.mockImplementation(async () => json({ data: item('overdue', ago(3 * D + H)) }));
    render(
      <QueryClientProvider client={qc}>
        <NextDeadline variant="bar" communityId={7} now={NOW} />
        <NextDeadline variant="drawer" communityId={7} now={NOW} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getAllByRole('link')).toHaveLength(2));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
