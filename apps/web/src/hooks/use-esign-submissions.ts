'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { EsignFieldsSchema } from '@propertypro/shared';
// The WIRE shape, not the service's. The service returns `Date` objects and the
// server-only columns; JSON delivers ISO strings and none of those, and
// `submission-status.ts` is written against strings. Typing this with the
// service's row would compile and lie.
import type { EsignRequest } from '@/lib/esign/submission-status';
import { requestJson } from '@/lib/api/request-json';
import { walkPaginated } from '@/lib/api/walk-paginated';

export const ESIGN_SUBMISSION_KEYS = {
  all: ['esign-submissions'] as const,
  list: (communityId: number, filters?: Record<string, string>) =>
    [...ESIGN_SUBMISSION_KEYS.all, 'list', communityId, filters ?? {}] as const,
  detail: (communityId: number, id: number) =>
    [...ESIGN_SUBMISSION_KEYS.all, 'detail', communityId, id] as const,
};

export function useEsignSubmissions(
  communityId: number,
  filters?: { status?: string },
) {
  return useQuery({
    // Keep showing the previous page while a filter/page change refetches.
    placeholderData: keepPreviousData,
    queryKey: ESIGN_SUBMISSION_KEYS.list(communityId, filters as Record<string, string>),
    // The pills carry counts over the whole set, so every page is read.
    queryFn: async ({ signal }) =>
      walkPaginated<EsignRequest>(
        '/api/v1/esign/submissions',
        {
          communityId: String(communityId),
          ...(filters?.status ? { status: filters.status } : {}),
        },
        { signal },
      ),
    enabled: communityId > 0,
  });
}

/** One signer on the request page. No link, no code, no signed values: the page asks for a link when it needs one. */
export interface EsignDetailSigner {
  id: number;
  userId: string | null;
  name: string | null;
  email: string;
  role: string;
  status: string;
  sortOrder: number;
  completedAt: string | null;
  lastReminderAt: string | null;
  reminderCount: number;
  codeWaived: boolean;
  codeState: 'none' | 'sent' | 'verified' | 'locked_out';
}

export interface EsignDetailEvent {
  id: number;
  signerId: number | null;
  eventType: string;
  eventData: Record<string, unknown> | null;
  /** Where a signer's own action came from, as recorded. */
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: string;
  /** The manager behind an action they took; null when the row has no actor. */
  actorName: string | null;
  /** Who the row's signer was then, when a correction has changed them since. */
  signerThen?: string | null;
}

export interface EsignDetailSubmission {
  id: number;
  externalId: string;
  templateId: number | null;
  fieldsSchema: EsignFieldsSchema | null;
  sourceDocumentPath: string | null;
  status: string;
  /** `pending` past its expiry reads as `expired`. */
  effectiveStatus?: string;
  signingOrder: string;
  sendEmail: boolean;
  requireCode: boolean;
  expiresAt: string | null;
  completedAt: string | null;
  /** SHA-256 of the signed PDF, set when it was created. */
  documentHash?: string | null;
  messageSubject: string | null;
  messageBody: string | null;
  /** The managers-only document the signed PDF was filed as; null until it is filed. */
  linkedDocumentId: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface EsignSubmissionDetail {
  submission: EsignDetailSubmission;
  signers: EsignDetailSigner[];
  events: EsignDetailEvent[];
  /** What a request with no subject of its own is called. */
  templateName?: string | null;
  previewPdfUrl: string | null;
  /** The PDF the request was sent with. */
  sourcePdfUrl: string | null;
  downloadUrl: string | null;
  /** False once the plan lost E-Sign: view, download, cancel and finish remain. */
  canManage: boolean;
}

export function useEsignSubmission(communityId: number, submissionId: number | null) {
  return useQuery({
    queryKey: submissionId
      ? ESIGN_SUBMISSION_KEYS.detail(communityId, submissionId)
      : [...ESIGN_SUBMISSION_KEYS.all, 'detail', communityId, 'none'] as const,
    queryFn: async () =>
      requestJson<EsignSubmissionDetail>(
        `/api/v1/esign/submissions/${submissionId}?communityId=${communityId}`,
      ),
    enabled: communityId > 0 && submissionId !== null,
  });
}

/** What happened to each invitation when a request was created. Null when the request was already sent. */
export interface EsignDelivery {
  /** True when the request is set to email its signers. */
  requested: boolean;
  /** Invitations the mail service accepted. */
  sent: number;
  /** Signers not invited yet because it is not their turn. */
  waiting: number;
  failed: Array<{ signerId: number; name: string }>;
}

export interface CreateEsignSubmissionResult {
  submission: { id: number; sendEmail?: boolean; signingOrder?: string; status?: string };
  signers: EsignDetailSigner[];
  delivery: EsignDelivery | null;
  /** True when this key had already created the request, so nothing new was sent. */
  replayed: boolean;
}

export function useCreateEsignSubmission(communityId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      /** Exactly one of `templateId`, `document` or `starter`; the route enforces it. */
      templateId?: number;
      /** A send that carries its own PDF and layout, with no template saved. */
      document?: {
        name: string;
        sourceDocumentPath: string;
        fieldsSchema: EsignFieldsSchema;
      };
      /** A starter form the server draws for this one resident. */
      starter?: {
        key: string;
        /** The starter terms version the sender agreed to (`STARTER_TERMS_VERSION`). */
        termsAccepted: string;
        unit: string;
        details: Record<string, string>;
      };
      signers: Array<{
        email: string;
        name: string;
        role: string;
        sortOrder: number;
        userId?: string;
      }>;
      signingOrder: 'parallel' | 'sequential';
      sendEmail: boolean;
      /** Each signer must enter a code emailed to them before opening the document. */
      requireCode?: boolean;
      expiresAt?: string;
      messageSubject?: string;
      messageBody?: string;
      /** One per attempt: sending the same key again returns the request it made. */
      requestKey?: string;
    }) =>
      requestJson<CreateEsignSubmissionResult>(
        '/api/v1/esign/submissions',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ communityId, ...payload }),
        },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ESIGN_SUBMISSION_KEYS.all });
    },
  });
}

export function useCancelEsignSubmission(communityId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { submissionId: number; reason?: string }) =>
      requestJson<{ success: boolean }>(
        `/api/v1/esign/submissions/${payload.submissionId}/cancel`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            communityId,
            ...(payload.reason ? { reason: payload.reason } : {}),
          }),
        },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ESIGN_SUBMISSION_KEYS.all });
    },
  });
}

export function useSendEsignReminder(communityId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { submissionId: number; signerId: number }) =>
      requestJson<{ success: boolean }>(
        `/api/v1/esign/submissions/${payload.submissionId}/remind`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ communityId, signerId: payload.signerId }),
        },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ESIGN_SUBMISSION_KEYS.all });
    },
  });
}

/** Runs the second step again for a request whose signatures are in but whose signed document is not. */
export function useFinalizeEsignSubmission(communityId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (submissionId: number) =>
      requestJson<{ status: string }>(`/api/v1/esign/submissions/${submissionId}/finalize`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ communityId }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ESIGN_SUBMISSION_KEYS.all });
    },
  });
}

/** Posts a sender action on one request and refreshes every list and detail it touches. */
function useSenderAction<TVars, TResult>(
  communityId: number,
  build: (vars: TVars) => { path: string; body: Record<string, unknown>; method?: 'POST' | 'PATCH' },
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: TVars) => {
      const { path, body, method } = build(vars);
      return requestJson<TResult>(path, {
        method: method ?? 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ communityId, ...body }),
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ESIGN_SUBMISSION_KEYS.all });
    },
  });
}

/** Turn the emailed code on or off, or move the expiration. `expiresAt: null` removes it. */
export function useUpdateEsignSubmission(communityId: number) {
  return useSenderAction<
    { submissionId: number; requireCode?: boolean; expiresAt?: string | null },
    { success: boolean }
  >(communityId, ({ submissionId, ...changes }) => ({
    path: `/api/v1/esign/submissions/${submissionId}`,
    method: 'PATCH',
    body: changes,
  }));
}

/** Fix a signer's name or email. `emailed` is null when no email was due. */
export function useCorrectEsignSigner(communityId: number) {
  return useSenderAction<
    { submissionId: number; signerId: number; name?: string; email?: string },
    { success: boolean; emailed: boolean | null }
  >(communityId, ({ submissionId, signerId, ...changes }) => ({
    path: `/api/v1/esign/submissions/${submissionId}/signers/${signerId}`,
    method: 'PATCH',
    body: changes,
  }));
}

/** Ask for one signer's link. The server records that it was asked for before it answers. */
export function useRevealEsignLink(communityId: number) {
  return useSenderAction<{ submissionId: number; signerId: number }, { url: string }>(
    communityId,
    ({ submissionId, signerId }) => ({
      path: `/api/v1/esign/submissions/${submissionId}/signers/${signerId}/link`,
      body: {},
    }),
  );
}

export type EsignCodeAction = 'resend' | 'waive' | 'require';

export function useEsignSignerCode(communityId: number) {
  return useSenderAction<
    { submissionId: number; signerId: number; action: EsignCodeAction; reason?: string },
    { success: boolean; sentTo: string | null }
  >(communityId, ({ submissionId, signerId, action, reason }) => ({
    path: `/api/v1/esign/submissions/${submissionId}/signers/${signerId}/code`,
    body: { action, ...(reason ? { reason } : {}) },
  }));
}

/** Send the invitation again, for a signer whose last one failed or never went out. */
export function useResendEsignInvitation(communityId: number) {
  return useSenderAction<{ submissionId: number; signerId: number }, { success: boolean }>(
    communityId,
    ({ submissionId, signerId }) => ({
      path: `/api/v1/esign/submissions/${submissionId}/signers/${signerId}/resend`,
      body: {},
    }),
  );
}
