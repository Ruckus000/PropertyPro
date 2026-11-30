'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import type { EsignFieldDefinition } from '@propertypro/shared';
import type {
  EsignSignerRecord,
  EsignSubmissionRecord,
  EsignTemplateRecord,
  SubmitSignatureResult,
} from '@/lib/services/esign-service';
import { ApiRequestError, requestJson } from '@/lib/api/request-json';

export interface SigningContext {
  signer: Pick<
    EsignSignerRecord,
    'id' | 'externalId' | 'email' | 'name' | 'role' | 'status'
  >;
  submission: Pick<
    EsignSubmissionRecord,
    | 'externalId'
    | 'status'
    | 'effectiveStatus'
    | 'messageSubject'
    | 'messageBody'
    | 'expiresAt'
  >;
  /** Subset of template fields for the signing UI (also returned by GET /api/v1/esign/sign/...). */
  template: Pick<EsignTemplateRecord, 'name' | 'description'> &
    Partial<Pick<EsignTemplateRecord, 'fieldsSchema'>>;
  fields: EsignFieldDefinition[];
  isWaiting: boolean;
  waitingFor: string | null;
  pdfUrl: string | null;
  community: { name: string; timeZone: string };
  sender: { name: string } | null;
  documentName: string;
}

/** True when the server refused a second signature from a signer who already signed. */
export function isAlreadySignedError(error: unknown): boolean {
  return error instanceof ApiRequestError && error.code === 'ESIGN_ALREADY_SIGNED';
}

export function useSigningContext(submissionExternalId: string, slug: string) {
  return useQuery({
    queryKey: ['esign-signing', submissionExternalId, slug],
    queryFn: async () =>
      requestJson<SigningContext>(
        `/api/v1/esign/sign/${submissionExternalId}/${slug}`,
      ),
    enabled: !!submissionExternalId && !!slug,
    retry: false,
    // The signer is filling in the page; a background refetch (focus, a
    // reconnect) would hand them a new presigned PDF link and reload the
    // document under their cursor. Refetching is always an explicit act.
    staleTime: Infinity,
    refetchOnReconnect: false,
  });
}

export function useSubmitSignature(submissionExternalId: string, slug: string) {
  return useMutation({
    mutationFn: async (payload: {
      signedValues: Record<string, {
        fieldId: string;
        type: string;
        value: string;
        signedAt: string;
      }>;
      consentGiven: true;
    }) =>
      requestJson<SubmitSignatureResult>(
        `/api/v1/esign/sign/${submissionExternalId}/${slug}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        },
      ),
  });
}

export function useDeclineSigning(submissionExternalId: string, slug: string) {
  return useMutation({
    mutationFn: async (reason?: string) =>
      requestJson<{ success: boolean }>(
        `/api/v1/esign/sign/${submissionExternalId}/${slug}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'decline', reason }),
        },
      ),
  });
}
