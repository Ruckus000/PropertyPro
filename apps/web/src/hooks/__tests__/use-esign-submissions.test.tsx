import { describe, expect, it, vi, beforeEach, type Mock } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import {
  useCancelEsignSubmission,
  useCorrectEsignSigner,
  useEsignSignerCode,
  useEsignSubmissions,
  useResendEsignInvitation,
  useRevealEsignLink,
  useSendEsignReminder,
  useUpdateEsignSubmission,
} from '../use-esign-submissions';
import { waitFor } from '@testing-library/react';

const mockFetch = vi.fn() as Mock;
vi.stubGlobal('fetch', mockFetch);

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return {
    wrapper: ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useCancelEsignSubmission', () => {
  it('succeeds when the route returns a nested data payload', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ data: { success: true } }),
    });

    const { wrapper } = createWrapper();
    const { result } = renderHook(() => useCancelEsignSubmission(42), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ submissionId: 12, reason: 'Wrong unit' });
    });

    expect(mockFetch).toHaveBeenCalledWith(
      '/api/v1/esign/submissions/12/cancel',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ communityId: 42, reason: 'Wrong unit' }),
      }),
    );
  });

  it('fails fast when the route omits the data payload', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ success: true }),
    });

    const { wrapper } = createWrapper();
    const { result } = renderHook(() => useCancelEsignSubmission(42), { wrapper });

    await expect(
      act(async () => {
        await result.current.mutateAsync({ submissionId: 12 });
      }),
    ).rejects.toThrow('Missing response payload');
  });
});

describe('useSendEsignReminder', () => {
  it('succeeds when the route returns a nested data payload', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ data: { success: true } }),
    });

    const { wrapper } = createWrapper();
    const { result } = renderHook(() => useSendEsignReminder(42), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ submissionId: 12, signerId: 7 });
    });

    expect(mockFetch).toHaveBeenCalledWith(
      '/api/v1/esign/submissions/12/remind',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ communityId: 42, signerId: 7 }),
      }),
    );
  });

  it('fails fast when the route omits the data payload', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ success: true }),
    });

    const { wrapper } = createWrapper();
    const { result } = renderHook(() => useSendEsignReminder(42), { wrapper });

    await expect(
      act(async () => {
        await result.current.mutateAsync({ submissionId: 12, signerId: 7 });
      }),
    ).rejects.toThrow('Missing response payload');
  });
});


function okJson(data: unknown) {
  return { ok: true, json: () => Promise.resolve({ data }) };
}
function lastRequest() {
  const [url, init] = mockFetch.mock.calls.at(-1) as [string, { method: string; body: string }];
  return { url, method: init.method, body: JSON.parse(init.body) as Record<string, unknown> };
}

describe('useEsignSubmissions', () => {
  it('reads every page of the list, not just the first', async () => {
    mockFetch
      .mockResolvedValueOnce(
        okJson({ data: [{ id: 1 }], pagination: { nextCursor: 'c1', hasMore: true, pageSize: 100 } }),
      )
      .mockResolvedValueOnce(
        okJson({ data: [{ id: 2 }], pagination: { nextCursor: null, hasMore: false, pageSize: 100 } }),
      );
    const { wrapper } = createWrapper();
    const { result } = renderHook(() => useEsignSubmissions(42), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual([{ id: 1 }, { id: 2 }]));
    expect(String(mockFetch.mock.calls[0]![0])).toContain('/api/v1/esign/submissions?communityId=42');
    expect(String(mockFetch.mock.calls[1]![0])).toContain('cursor=c1');
  });
});

describe('the sender mutations', () => {
  async function run<T>(hook: () => T, call: (hookResult: T) => Promise<unknown>) {
    mockFetch.mockResolvedValueOnce(okJson({ success: true, url: 'u', emailed: null, sentTo: null }));
    const { wrapper } = createWrapper();
    const { result } = renderHook(hook, { wrapper });
    await act(async () => {
      await call(result.current);
    });
    return lastRequest();
  }

  it('changes the emailed code and the expiration with one PATCH', async () => {
    const request = await run(
      () => useUpdateEsignSubmission(42),
      (m) => m.mutateAsync({ submissionId: 12, requireCode: true, expiresAt: null }),
    );
    expect(request).toEqual({
      url: '/api/v1/esign/submissions/12',
      method: 'PATCH',
      body: { communityId: 42, requireCode: true, expiresAt: null },
    });
  });

  it('corrects a signer with only what changed', async () => {
    const request = await run(
      () => useCorrectEsignSigner(42),
      (m) => m.mutateAsync({ submissionId: 12, signerId: 7, email: 'b@y.com' }),
    );
    expect(request).toEqual({
      url: '/api/v1/esign/submissions/12/signers/7',
      method: 'PATCH',
      body: { communityId: 42, email: 'b@y.com' },
    });
  });

  it('asks for a link with a POST that carries only the community', async () => {
    const request = await run(
      () => useRevealEsignLink(42),
      (m) => m.mutateAsync({ submissionId: 12, signerId: 7 }),
    );
    expect(request).toEqual({
      url: '/api/v1/esign/submissions/12/signers/7/link',
      method: 'POST',
      body: { communityId: 42 },
    });
  });

  it('sends a code action, with a reason only when there is one', async () => {
    const withReason = await run(
      () => useEsignSignerCode(42),
      (m) => m.mutateAsync({ submissionId: 12, signerId: 7, action: 'waive', reason: 'Phone call' }),
    );
    expect(withReason.body).toEqual({ communityId: 42, action: 'waive', reason: 'Phone call' });
    const without = await run(
      () => useEsignSignerCode(42),
      (m) => m.mutateAsync({ submissionId: 12, signerId: 7, action: 'resend' }),
    );
    expect(without).toEqual({
      url: '/api/v1/esign/submissions/12/signers/7/code',
      method: 'POST',
      body: { communityId: 42, action: 'resend' },
    });
  });

  it('resends an invitation', async () => {
    const request = await run(
      () => useResendEsignInvitation(42),
      (m) => m.mutateAsync({ submissionId: 12, signerId: 7 }),
    );
    expect(request.url).toBe('/api/v1/esign/submissions/12/signers/7/resend');
  });

  it('sends no reason key when cancelling without one', async () => {
    const request = await run(
      () => useCancelEsignSubmission(42),
      (m) => m.mutateAsync({ submissionId: 12 }),
    );
    expect(request.body).toEqual({ communityId: 42 });
  });
});
