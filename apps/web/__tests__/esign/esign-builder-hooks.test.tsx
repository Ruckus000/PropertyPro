/**
 * The two requests the builder's new actions make: finishing a stuck request and
 * restoring an archived template. What matters is the URL and body, because a
 * wrong one fails only on the server.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const { requestJsonMock } = vi.hoisted(() => ({ requestJsonMock: vi.fn() }));
vi.mock('@/lib/api/request-json', () => ({ requestJson: requestJsonMock }));

import { useFinalizeEsignSubmission } from '@/hooks/use-esign-submissions';
import { useRestoreEsignTemplate } from '@/hooks/use-esign-templates';

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.clearAllMocks();
  requestJsonMock.mockResolvedValue({ status: 'completed' });
});

describe('useFinalizeEsignSubmission', () => {
  it('posts the community to the request\'s finalize route', async () => {
    const { result } = renderHook(() => useFinalizeEsignSubmission(3), { wrapper });
    result.current.mutate(9);

    await waitFor(() => expect(requestJsonMock).toHaveBeenCalled());
    const [url, init] = requestJsonMock.mock.calls[0]!;
    expect(url).toBe('/api/v1/esign/submissions/9/finalize');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ communityId: 3 });
  });
});

describe('useRestoreEsignTemplate', () => {
  it('patches the template back to active', async () => {
    const { result } = renderHook(() => useRestoreEsignTemplate(3), { wrapper });
    result.current.mutate(5);

    await waitFor(() => expect(requestJsonMock).toHaveBeenCalled());
    const [url, init] = requestJsonMock.mock.calls[0]!;
    expect(url).toBe('/api/v1/esign/templates/5');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body)).toEqual({ communityId: 3, status: 'active' });
  });
});
