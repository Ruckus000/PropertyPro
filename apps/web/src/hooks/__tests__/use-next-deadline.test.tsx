import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

import { useNextDeadline } from '../use-next-deadline';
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
    const { result } = renderHook(() => useNextDeadline(7, { enabled: true }), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/v1/compliance/next-deadline?communityId=7');
    expect(result.current.data).toEqual(payload);
    expect(qc.getQueryState([COMPLIANCE_QUERY_KEY, 7, 'next-deadline'])?.status).toBe('success');
    // the key carries the community: another community has its own entry
    expect(qc.getQueryState([COMPLIANCE_QUERY_KEY, 8, 'next-deadline'])).toBeUndefined();
  });

  it('makes no request when disabled', async () => {
    const { wrapper } = setup();
    renderHook(() => useNextDeadline(7, { enabled: false }), { wrapper });
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is fresh for five minutes, does not refetch on focus, keeps no previous data', () => {
    const { qc, wrapper } = setup();
    fetchMock.mockImplementation(async () => json({ data: payload }));
    renderHook(() => useNextDeadline(7, { enabled: true }), { wrapper });
    const q = qc.getQueryCache().find({ queryKey: [COMPLIANCE_QUERY_KEY, 7, 'next-deadline'] })!;
    expect(q.observers[0]!.options.staleTime).toBe(5 * 60 * 1000);
    expect(q.observers[0]!.options.refetchOnWindowFocus).toBe(false);
    expect(q.observers[0]!.options.placeholderData).toBeUndefined();
  });

  it('another community starts empty: no data carried over', async () => {
    fetchMock.mockImplementation(async () => json({ data: payload }));
    const { wrapper } = setup();
    const { result, rerender } = renderHook(({ id }) => useNextDeadline(id, { enabled: true }), {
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
