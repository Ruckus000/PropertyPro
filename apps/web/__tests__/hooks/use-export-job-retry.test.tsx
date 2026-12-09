/**
 * The export job queries must not retry a refused request (401/403, REAUTH_REQUIRED
 * included) and must keep retrying other failures. Rendered with a real QueryClient
 * so the `retry` option on the hooks themselves is what is exercised.
 */
import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { requestJsonMock } = vi.hoisted(() => ({ requestJsonMock: vi.fn() }));

vi.mock('@/lib/api/request-json', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api/request-json')>('@/lib/api/request-json');
  return { ...actual, requestJson: requestJsonMock };
});

import { ApiRequestError } from '../../src/lib/api/request-json';
import { useExportJob, useExportJobs } from '../../src/hooks/use-export-job';

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

const refused = () =>
  new ApiRequestError('Re-authentication required', { status: 403, code: 'REAUTH_REQUIRED' });
const serverError = () => new ApiRequestError('Server error', { status: 500, code: 'INTERNAL_ERROR' });

beforeEach(() => {
  requestJsonMock.mockReset();
});

const CASES: Array<[string, () => unknown]> = [
  ['useExportJobs', () => useExportJobs(7)],
  ['useExportJob', () => useExportJob(7, 1)],
];

describe.each(CASES)('%s retries', (_name, hookUnderTest) => {
  const useIt = hookUnderTest as () => { isError: boolean };
  it('asks once when the server refuses with 403 REAUTH_REQUIRED', async () => {
    requestJsonMock.mockImplementation(() => Promise.reject(refused()));
    const { result } = renderHook(useIt, { wrapper: wrapper() });
    await waitFor(() => expect(result.current.isError).toBe(true));
    // Let any (wrongly) scheduled retry fire before counting.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requestJsonMock).toHaveBeenCalledTimes(1);
  });

  it('retries a 500', async () => {
    requestJsonMock.mockImplementation(() => Promise.reject(serverError()));
    const { result } = renderHook(useIt, { wrapper: wrapper() });
    await waitFor(() => expect(requestJsonMock.mock.calls.length).toBeGreaterThan(1));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(requestJsonMock).toHaveBeenCalledTimes(4);
  });
});
