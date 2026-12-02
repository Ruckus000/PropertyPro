import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor, act } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

import { makeQueryClient } from '@/components/providers/query-provider';
import { useNextDeadline, useNextDeadlineFreshness } from '../use-next-deadline';
import { COMPLIANCE_QUERY_KEY } from '../use-compliance-checklist';

const payload = { applies: true, state: 'nothing_due', more: 0, item: null };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { qc, wrapper };
}

beforeEach(() => {
  fetchMock.mockReset();
});
afterAll(() => vi.unstubAllGlobals());

describe('useNextDeadline', () => {
  it('reads the route with the community id, under the compliance prefix key', async () => {
    fetchMock.mockImplementation(async () => json({ data: payload }));
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => useNextDeadline(7), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/v1/compliance/next-deadline?communityId=7');
    expect(result.current.data).toEqual(payload);
    expect(qc.getQueryState([COMPLIANCE_QUERY_KEY, 7, 'next-deadline'])?.status).toBe('success');
    // the key carries the community: another community has its own entry
    expect(qc.getQueryState([COMPLIANCE_QUERY_KEY, 8, 'next-deadline'])).toBeUndefined();
  });

  it('is fresh for five minutes, does not refetch on focus, keeps no previous data', () => {
    const { qc, wrapper } = setup();
    fetchMock.mockImplementation(async () => json({ data: payload }));
    renderHook(() => useNextDeadline(7), { wrapper });
    const q = qc.getQueryCache().find({ queryKey: [COMPLIANCE_QUERY_KEY, 7, 'next-deadline'] })!;
    expect(q.observers[0]!.options.staleTime).toBe(5 * 60 * 1000);
    expect(q.observers[0]!.options.refetchOnWindowFocus).toBe(false);
    expect(q.observers[0]!.options.placeholderData).toBeUndefined();
  });

  it('another community starts empty: no data carried over', async () => {
    fetchMock.mockImplementation(async () => json({ data: payload }));
    const { wrapper } = setup();
    const { result, rerender } = renderHook(({ id }) => useNextDeadline(id), {
      wrapper,
      initialProps: { id: 7 },
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    fetchMock.mockImplementation(() => new Promise(() => {}));
    rerender({ id: 8 });
    expect(result.current.data).toBeUndefined();
    expect(result.current.isPending).toBe(true);
  });
});

describe('useNextDeadline: retry', () => {
  it('a 403 is not retried; a 500 is retried once', async () => {
    fetchMock.mockImplementation(async () => json({ error: { code: 'FORBIDDEN', message: 'no' } }, 403));
    const { wrapper } = setup();
    const r1 = renderHook(() => useNextDeadline(7), { wrapper });
    await waitFor(() => expect(r1.result.current.isError).toBe(true), { timeout: 4000 });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => json({ error: { code: 'X', message: 'x' } }, 500));
    const { wrapper: w2 } = setup();
    const r2 = renderHook(() => useNextDeadline(7), { wrapper: w2 });
    await waitFor(() => expect(r2.result.current.isError).toBe(true), { timeout: 4000 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

// The shell holds two observers of the key, and a fetch takes its `retry` from
// whichever of them set the query's options last.
describe('two observers of the key', () => {
  it('a failing navigation costs two requests: one retry, not the client default of three', async () => {
    fetchMock.mockImplementation(async () => json({ error: { code: 'X', message: 'x' } }, 500));
    // The app's own client, so a missing `retry` means what it means in production.
    const qc = makeQueryClient();
    qc.setDefaultOptions({ queries: { ...qc.getDefaultOptions().queries, retryDelay: 1 } });
    const wrapper = ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { rerender } = renderHook(
      ({ path }) => {
        useNextDeadline(7);
        useNextDeadlineFreshness(7, path);
      },
      { wrapper, initialProps: { path: '/dashboard' } },
    );
    await waitFor(() => expect(qc.isFetching()).toBe(0));

    fetchMock.mockClear();
    rerender({ path: '/documents' });
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('useNextDeadlineFreshness: refetch when it may have changed', () => {
  const FIVE_MIN_PLUS = 5 * 60 * 1000 + 1000;
  const dueItem = (dueAt: string) => ({
    applies: true,
    state: 'item',
    more: 0,
    item: { kind: 'record', id: 1, title: 'Budget', state: 'due', dueAt, href: '/x' },
  });

  function mount(pathname = '/dashboard') {
    const { qc, wrapper } = setup();
    const view = renderHook(
      ({ path }) => {
        const q = useNextDeadline(7);
        useNextDeadlineFreshness(7, path);
        return q;
      },
      { wrapper, initialProps: { path: pathname } },
    );
    return { qc, ...view };
  }
  const setVisibility = (v: 'visible' | 'hidden') => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
    document.dispatchEvent(new Event('visibilitychange'));
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    fetchMock.mockImplementation(async () => json({ data: payload }));
  });
  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  });

  it('a navigation refetches when the answer is stale, and does not when it is fresh', async () => {
    const { result, rerender } = mount('/dashboard');
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    rerender({ path: '/documents' });
    await new Promise((r) => setTimeout(r, 30));
    expect(fetchMock).toHaveBeenCalledTimes(1); // fresh
    vi.setSystemTime(Date.now() + FIVE_MIN_PLUS);
    rerender({ path: '/meetings' });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it('the first render is not a navigation', async () => {
    const { result } = mount('/dashboard');
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    await new Promise((r) => setTimeout(r, 30));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('the tab becoming visible refetches when stale, and does not when fresh or when hidden', async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    act(() => setVisibility('visible'));
    await new Promise((r) => setTimeout(r, 30));
    expect(fetchMock).toHaveBeenCalledTimes(1); // fresh
    vi.setSystemTime(Date.now() + FIVE_MIN_PLUS);
    act(() => setVisibility('hidden'));
    await new Promise((r) => setTimeout(r, 30));
    expect(fetchMock).toHaveBeenCalledTimes(1); // hiding is not returning
    act(() => setVisibility('visible'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it('a due item refetches once when its time passes, and nothing is left after unmount', async () => {
    vi.useRealTimers();
    const soon = new Date(Date.now() + 150).toISOString();
    fetchMock.mockImplementation(async () => json({ data: dueItem(soon) }));
    const { result, unmount } = mount();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockImplementation(async () => json({ data: payload }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2), { timeout: 2000 });
    await new Promise((r) => setTimeout(r, 300));
    expect(fetchMock).toHaveBeenCalledTimes(2); // once

    // cleared on unmount: nothing invalidates after the shell is gone
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => json({ data: dueItem(new Date(Date.now() + 200).toISOString()) }));
    const second = mount();
    const invalidate = vi.spyOn(second.qc, 'invalidateQueries');
    await waitFor(() => expect(second.result.current.isSuccess).toBe(true));
    second.unmount();
    unmount();
    await new Promise((r) => setTimeout(r, 400));
    expect(invalidate).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('the timeout is capped at 24 hours', async () => {
    vi.useRealTimers();
    const spy = vi.spyOn(globalThis, 'setTimeout');
    fetchMock.mockImplementation(async () => json({ data: dueItem(new Date(Date.now() + 5 * 86_400_000).toISOString()) }));
    const { result, unmount } = mount();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    await waitFor(() => expect(spy.mock.calls.some((c) => c[1] === 86_400_000)).toBe(true));
    unmount();
    spy.mockRestore();
  });

  it('a due item already past sets no timeout, so it cannot loop', async () => {
    vi.useRealTimers();
    fetchMock.mockImplementation(async () => json({ data: dueItem(new Date(Date.now() - 1000).toISOString()) }));
    const { result, unmount } = mount();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    await new Promise((r) => setTimeout(r, 200));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    unmount();
  });
});
