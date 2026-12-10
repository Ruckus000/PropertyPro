'use client';

import { useMutation, type UseMutationResult } from '@tanstack/react-query';
import { ApiRequestError } from '@/lib/api/request-json';

export interface ManageFaqItem {
  id: number;
  question: string;
  answer: string;
  sortOrder: number;
}

interface ApiErrorBody {
  data?: ManageFaqItem;
  error?: { message?: string };
}

// Documented exception to the requestJson rule: the POST path also rejects 200
// responses with missing `data`, and every failure carries a per-operation
// fallback. Failures the server answered throw `ApiRequestError` (status, code
// and the server's words); a request that never got an answer throws a plain
// Error, which `failureMessage` replaces with the caller's own sentence.
async function readApiError(response: Response, fallback: string): Promise<Error> {
  let body: { error?: { message?: string; code?: string } };
  try {
    body = (await response.json()) as { error?: { message?: string; code?: string } };
  } catch {
    // No readable answer (a proxy's HTML error page): same as no answer at all, so the
    // caller's own sentence is shown, not this hook's.
    return new Error(fallback);
  }
  const code = body.error?.code;
  return new ApiRequestError(body.error?.message ?? fallback, {
    status: response.status,
    ...(code ? { code } : {}),
  });
}

export interface UpdateFaqInput {
  id: number;
  question: string;
  answer: string;
}

export interface CreateFaqInput {
  question: string;
  answer: string;
}

export function useUpdateFaq(communityId: number): UseMutationResult<void, Error, UpdateFaqInput> {
  return useMutation<void, Error, UpdateFaqInput>({
    mutationFn: async ({ id, question, answer }) => {
      let response: Response;
      try {
        response = await fetch(`/api/v1/faqs/${id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ communityId, question, answer }),
        });
      } catch {
        throw new Error('Unable to save FAQ changes right now.');
      }
      if (!response.ok) {
        throw await readApiError(response, 'Unable to save FAQ changes right now.');
      }
    },
  });
}

export function useCreateFaq(communityId: number): UseMutationResult<ManageFaqItem, Error, CreateFaqInput> {
  return useMutation<ManageFaqItem, Error, CreateFaqInput>({
    mutationFn: async ({ question, answer }) => {
      let response: Response;
      try {
        response = await fetch('/api/v1/faqs', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ communityId, question, answer }),
        });
      } catch {
        throw new Error('Unable to create this FAQ right now.');
      }

      if (!response.ok) {
        throw await readApiError(response, 'Unable to create this FAQ right now.');
      }
      let body: ApiErrorBody;
      try {
        body = (await response.json()) as ApiErrorBody;
      } catch {
        throw new Error('Unable to create this FAQ right now.');
      }
      if (!body.data) {
        throw new ApiRequestError('Unable to create this FAQ right now.', { status: response.status });
      }
      return body.data;
    },
  });
}

export function useDeleteFaq(communityId: number): UseMutationResult<void, Error, number> {
  return useMutation<void, Error, number>({
    mutationFn: async (id) => {
      let response: Response;
      try {
        response = await fetch(`/api/v1/faqs/${id}?communityId=${communityId}`, {
          method: 'DELETE',
        });
      } catch {
        throw new Error('Unable to delete this FAQ right now.');
      }
      if (!response.ok) {
        throw await readApiError(response, 'Unable to delete this FAQ right now.');
      }
    },
  });
}
