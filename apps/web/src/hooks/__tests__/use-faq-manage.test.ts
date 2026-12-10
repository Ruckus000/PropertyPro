/**
 * Unit tests for useUpdateFaq / useCreateFaq / useDeleteFaq
 * (B5 batch 24 drain of help-faq-manage-client.tsx).
 *
 * Documented exception to the requestJson rule: each mutation throws bespoke
 * per-operation error literals that the component renders verbatim in an
 * inline error banner; the POST path also rejects 200 responses with missing
 * `data`. requestJson's generic 'Request failed' fallback would not match.
 * Raw fetch + readApiError preserve byte-for-byte.
 */
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import {
  useCreateFaq,
  useDeleteFaq,
  useUpdateFaq,
} from '../use-faq-manage';
import { ApiRequestError } from '@/lib/api/request-json';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  return createElement(QueryClientProvider, { client: qc }, children);
}

const COMMUNITY_ID = 7;

describe('useUpdateFaq', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('PATCHes /api/v1/faqs/:id with the community + question + answer payload', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({}),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useUpdateFaq(COMMUNITY_ID), { wrapper });

    await result.current.mutateAsync({ id: 42, question: 'Q', answer: 'A' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/v1/faqs/42');
    expect(init.method).toBe('PATCH');
    expect(init.headers).toEqual({ 'content-type': 'application/json' });
    expect(JSON.parse(init.body as string)).toEqual({
      communityId: COMMUNITY_ID,
      question: 'Q',
      answer: 'A',
    });
  });

  it('rejects with the server error message on non-OK with parseable body', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ error: { message: 'Question is required' } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useUpdateFaq(COMMUNITY_ID), { wrapper });

    await expect(
      result.current.mutateAsync({ id: 1, question: '', answer: '' }),
    ).rejects.toThrow('Question is required');
    const error = await result.current.mutateAsync({ id: 1, question: '', answer: '' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect((error as ApiRequestError).status).toBe(400);
  });

  it('rejects with the generic literal on non-OK with unparseable body', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      json: () => Promise.reject(new Error('bad')),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useUpdateFaq(COMMUNITY_ID), { wrapper });

    await expect(
      result.current.mutateAsync({ id: 1, question: 'Q', answer: 'A' }),
    ).rejects.toThrow('Unable to save FAQ changes right now.');
  });
});

describe('useCreateFaq', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('POSTs to /api/v1/faqs and returns the created FAQ on success', async () => {
    const createdFaq = {
      id: 99,
      question: 'New?',
      answer: 'Yes.',
      sortOrder: 5,
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: createdFaq }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useCreateFaq(COMMUNITY_ID), { wrapper });

    const returned = await result.current.mutateAsync({
      question: 'New?',
      answer: 'Yes.',
    });

    expect(returned).toEqual(createdFaq);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/v1/faqs');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'content-type': 'application/json' });
    expect(JSON.parse(init.body as string)).toEqual({
      communityId: COMMUNITY_ID,
      question: 'New?',
      answer: 'Yes.',
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  it('rejects with the server error message on non-OK', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 422,
      json: async () => ({ error: { message: 'Bad input' } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useCreateFaq(COMMUNITY_ID), { wrapper });

    await expect(
      result.current.mutateAsync({ question: 'Q', answer: 'A' }),
    ).rejects.toThrow('Bad input');
    const error = await result.current.mutateAsync({ question: 'Q', answer: 'A' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect((error as ApiRequestError).status).toBe(422);
  });

  it('rejects with the create-fallback literal when 200 response is missing `data`', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({}),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useCreateFaq(COMMUNITY_ID), { wrapper });

    await expect(
      result.current.mutateAsync({ question: 'Q', answer: 'A' }),
    ).rejects.toThrow('Unable to create this FAQ right now.');
  });
});

describe('useDeleteFaq', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('DELETEs /api/v1/faqs/:id with communityId query param', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({}),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useDeleteFaq(COMMUNITY_ID), { wrapper });

    await result.current.mutateAsync(15);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`/api/v1/faqs/15?communityId=${COMMUNITY_ID}`);
    expect(init.method).toBe('DELETE');
  });

  it('rejects with the server error message on non-OK with parseable body', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ error: { message: 'Forbidden' } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useDeleteFaq(COMMUNITY_ID), { wrapper });

    await expect(result.current.mutateAsync(1)).rejects.toThrow('Forbidden');
    const error = await result.current.mutateAsync(1).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect((error as ApiRequestError).status).toBe(403);
  });

  it('rejects with the generic literal on non-OK with unparseable body', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      json: () => Promise.reject(new Error('bad')),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useDeleteFaq(COMMUNITY_ID), { wrapper });

    await expect(result.current.mutateAsync(1)).rejects.toThrow(
      'Unable to delete this FAQ right now.',
    );
  });
});

describe('failures with no readable server answer', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('a network failure is a plain Error, not an ApiRequestError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const { result } = renderHook(() => useUpdateFaq(COMMUNITY_ID), { wrapper });
    const error = await result.current
      .mutateAsync({ id: 1, question: 'Q', answer: 'A' })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ApiRequestError);
  });

  it('an unparseable error body (a proxy page) is a plain Error too', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 502, json: () => Promise.reject(new Error('html')) }),
    );
    const { result } = renderHook(() => useDeleteFaq(COMMUNITY_ID), { wrapper });
    const error = await result.current.mutateAsync(1).catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(ApiRequestError);
  });
});
