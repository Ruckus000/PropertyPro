'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { EsignTemplateRecord } from '@/lib/services/esign-service';
import { requestJson } from '@/lib/api/request-json';

export const ESIGN_TEMPLATE_KEYS = {
  all: ['esign-templates'] as const,
  list: (communityId: number, filters?: Record<string, string>) =>
    [...ESIGN_TEMPLATE_KEYS.all, 'list', communityId, filters ?? {}] as const,
  detail: (communityId: number, id: number) =>
    [...ESIGN_TEMPLATE_KEYS.all, 'detail', communityId, id] as const,
};

export function useEsignTemplates(
  communityId: number,
  filters?: { status?: string; type?: string },
) {
  return useQuery({
    queryKey: ESIGN_TEMPLATE_KEYS.list(communityId, filters as Record<string, string>),
    queryFn: async () => {
      const params = new URLSearchParams({ communityId: String(communityId) });
      if (filters?.status) params.set('status', filters.status);
      if (filters?.type) params.set('type', filters.type);
      return requestJson<EsignTemplateRecord[]>(`/api/v1/esign/templates?${params.toString()}`);
    },
    enabled: communityId > 0,
  });
}

export function useEsignTemplate(communityId: number, templateId: number | null) {
  return useQuery({
    queryKey: templateId
      ? ESIGN_TEMPLATE_KEYS.detail(communityId, templateId)
      : [...ESIGN_TEMPLATE_KEYS.all, 'detail', communityId, 'none'] as const,
    queryFn: async () =>
      requestJson<EsignTemplateRecord>(
        `/api/v1/esign/templates/${templateId}?communityId=${communityId}`,
      ),
    enabled: communityId > 0 && templateId !== null,
  });
}

export function useCreateEsignTemplate(communityId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      name: string;
      templateType: string;
      sourceDocumentPath: string;
      fieldsSchema: unknown;
      description?: string;
    }) =>
      requestJson<EsignTemplateRecord>('/api/v1/esign/templates', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ communityId, ...payload }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ESIGN_TEMPLATE_KEYS.all });
    },
  });
}

export function useUpdateEsignTemplate(communityId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      templateId: number;
      name?: string;
      /** Null clears it. */
      description?: string | null;
      templateType?: string;
      sourceDocumentPath?: string;
      fieldsSchema?: unknown;
    }) => {
      const { templateId, ...data } = payload;
      return requestJson<EsignTemplateRecord>(
        `/api/v1/esign/templates/${templateId}`,
        {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ communityId, ...data }),
        },
      );
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ESIGN_TEMPLATE_KEYS.all });
    },
  });
}

export function useArchiveEsignTemplate(communityId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (templateId: number) =>
      requestJson<{ success: boolean }>(`/api/v1/esign/templates/${templateId}?communityId=${communityId}`, {
        method: 'DELETE',
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ESIGN_TEMPLATE_KEYS.all });
    },
  });
}

export function useRestoreEsignTemplate(communityId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (templateId: number) =>
      requestJson<EsignTemplateRecord>(`/api/v1/esign/templates/${templateId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ communityId, status: 'active' }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ESIGN_TEMPLATE_KEYS.all });
    },
  });
}

export function useCloneEsignTemplate(communityId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { templateId: number; name: string }) =>
      requestJson<EsignTemplateRecord>(
        `/api/v1/esign/templates/${payload.templateId}/clone`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ communityId, name: payload.name }),
        },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ESIGN_TEMPLATE_KEYS.all });
    },
  });
}

export interface PresignTemplateUploadInput {
  communityId: number;
  fileName: string;
  fileSize: number;
  mimeType: string;
}

export interface PresignTemplateUploadResult {
  path: string;
  uploadUrl: string;
  token?: string;
}

// Uses requestJson for the standard `{ data: T }` envelope unwrap, with a
// try/catch wrapper to preserve the component's bespoke error literal
// 'Failed to prepare template PDF upload' regardless of the API's
// error.message. The component renders this throw via its outer try/catch
// (currently an empty catch — pre-existing UX behavior, not changed here).
export function usePresignEsignTemplateUpload() {
  return useMutation<PresignTemplateUploadResult, Error, PresignTemplateUploadInput>({
    mutationFn: async (input) => {
      try {
        return await requestJson<PresignTemplateUploadResult>(
          '/api/v1/esign/templates/upload',
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(input),
          },
        );
      } catch {
        throw new Error('Failed to prepare template PDF upload');
      }
    },
  });
}

// ---------------------------------------------------------------------------
// Library import
// ---------------------------------------------------------------------------

export interface ImportLibraryDocumentInput {
  communityId: number;
  documentId: number;
}

export interface ImportLibraryDocumentResult {
  sourceDocumentPath: string;
  name: string;
  /** A link to the copy, so the builder can show it before anything is saved. */
  pdfUrl: string;
}

/**
 * Copy a Documents-library file into the community's e-sign source prefix.
 *
 * The copy is what makes the path usable: both e-sign create routes accept
 * only `communities/{id}/esign-templates/…`, so a library path cannot be bound
 * directly. See the route's contract for the full reasoning.
 */
export function useImportEsignLibraryDocument() {
  return useMutation<ImportLibraryDocumentResult, Error, ImportLibraryDocumentInput>({
    mutationFn: (input) =>
      requestJson<ImportLibraryDocumentResult>('/api/v1/esign/documents/from-library', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
      }),
  });
}
