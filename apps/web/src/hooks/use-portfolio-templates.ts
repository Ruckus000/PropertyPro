'use client';

/**
 * React Query hooks for the PM portfolio-templates library at
 * `/pm/portfolio/templates`. All routes use the canonical `{ data: T }`
 * success envelope / `{ error: { code, message } }` error envelope.
 *
 * - usePortfolioTemplates  — GET    /api/v1/pm/portfolio/templates
 * - useCreateTemplate      — POST   (snapshot a community's branding)
 * - useRenameTemplate      — PATCH
 * - useDeleteTemplate      — DELETE
 * - useApplyTemplate       — POST   /api/v1/pm/portfolio/templates/{id}/apply
 *
 * Every request goes through `requestJson`, so a refusal from the server throws
 * an `ApiRequestError` carrying the server's words, and a request that never
 * got an answer throws the browser's own error. Show either with
 * `failureMessage(error, fallback)`: it keeps the server's words and replaces
 * the browser's ("Failed to fetch") with the fallback.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { JSON_HEADERS, requestJson } from '@/lib/api/request-json';

export interface PortfolioTemplate {
  id: number;
  name: string;
  siteLogoPath: string | null;
  createdAt: string;
  updatedAt: string;
  branding: Record<string, unknown>;
}

export interface ApplyResult {
  communityId: number;
  communityName: string;
  status: 'applied' | 'failed';
  reason?: string;
  notes?: string[];
}

const listKey = ['pm', 'portfolio', 'templates'] as const;

export interface PortfolioTemplatesQueryOptions {
  enabled?: boolean;
  retry?: boolean;
  staleTime?: number;
}

export function usePortfolioTemplates(options: PortfolioTemplatesQueryOptions = {}) {
  return useQuery<PortfolioTemplate[]>({
    queryKey: listKey,
    ...options,
    queryFn: async ({ signal }) => {
      const body = await requestJson<{ templates: PortfolioTemplate[] }>('/api/v1/pm/portfolio/templates', {
        signal,
      });
      return body.templates;
    },
  });
}

export function useCreateTemplate() {
  const qc = useQueryClient();
  return useMutation<PortfolioTemplate, Error, { communityId: number; name: string }>({
    mutationFn: async (input) => {
      return requestJson<PortfolioTemplate>('/api/v1/pm/portfolio/templates', {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify(input),
      });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: listKey }),
  });
}

export function useRenameTemplate() {
  const qc = useQueryClient();
  return useMutation<PortfolioTemplate, Error, { id: number; name: string }>({
    mutationFn: async (input) => {
      return requestJson<PortfolioTemplate>('/api/v1/pm/portfolio/templates', {
        method: 'PATCH',
        headers: JSON_HEADERS,
        body: JSON.stringify(input),
      });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: listKey }),
  });
}

export function useDeleteTemplate() {
  const qc = useQueryClient();
  return useMutation<void, Error, number>({
    mutationFn: async (id) => {
      await requestJson<{ ok: true }>('/api/v1/pm/portfolio/templates', {
        method: 'DELETE',
        headers: JSON_HEADERS,
        body: JSON.stringify({ id }),
      });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: listKey }),
  });
}

export function useApplyTemplate() {
  return useMutation<ApplyResult[], Error, { id: number; communityIds: number[] }>({
    mutationFn: async ({ id, communityIds }) => {
      const body = await requestJson<{ results: ApplyResult[] }>(`/api/v1/pm/portfolio/templates/${id}/apply`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ communityIds }),
      });
      return body.results;
    },
  });
}
