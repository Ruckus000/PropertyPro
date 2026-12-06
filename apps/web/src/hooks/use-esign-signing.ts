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
  /**
   * The document is a starter form, whose every field is a printed box with its
   * label in the corner. The page draws those fields clear, so the label shows.
   */
  boxedForm?: boolean;
  community: { name: string; timeZone: string };
  /** Who a reply reaches. `email` is null when no current manager has an address on file. `isRequester` is true only when that person sent the request. */
  sender: { name: string; email: string | null; isRequester: boolean } | null;
  documentName: string;
  /** The signer's own copy of the signed document; `none` for anyone who did not sign. */
  copy: SignedCopyInfo;
  /** Whether an emailed code stands between this link and the document. */
  access?: SigningAccess;
  /** Why the sender canceled, as they wrote it. Plain text. */
  cancelReason?: string | null;
  /** This signer closed the request by choosing to sign on paper. */
  onPaper?: boolean;
}

export interface SigningAccess {
  required: boolean;
  /** The signer's address with most of it hidden. */
  sentTo: string | null;
  /** A code has been sent and has not expired. */
  codeOut: boolean;
  /** Seconds before another code may be asked for. */
  resendIn: number;
  lockedOut: boolean;
}

export interface SignedCopyInfo {
  state: 'none' | 'pending' | 'available' | 'expired';
  /** ISO time the copy link stops working, when the request has completed. */
  until: string | null;
  /** True when this signer has been emailed the completion notice. */
  emailed: boolean;
  /** True when the request emails signers at all. */
  willEmail: boolean;
}

/** True when the server refused a second signature from a signer who already signed. */
export function isAlreadySignedError(error: unknown): boolean {
  return error instanceof ApiRequestError && error.code === 'ESIGN_ALREADY_SIGNED';
}

/** True when the page showed older consent words than the server now asks for. */
export function isConsentStaleError(error: unknown): boolean {
  return error instanceof ApiRequestError && error.code === 'ESIGN_CONSENT_STALE';
}

/** True when the server wants an emailed code before it will act on this link. */
export function isCodeRequiredError(error: unknown): boolean {
  return error instanceof ApiRequestError && error.code === 'ESIGN_CODE_REQUIRED';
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
      /** The ESIGN_CONSENT_VERSION this page showed. */
      consentVersion: string;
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

/** Ends the electronic request because this signer will sign on paper. */
export function useSignOnPaper(submissionExternalId: string, slug: string) {
  return useMutation({
    mutationFn: async (note?: string) =>
      requestJson<{ success: boolean }>(
        `/api/v1/esign/sign/${submissionExternalId}/${slug}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'paper', reason: note }),
        },
      ),
  });
}

/** Asks for a short-lived download link for the signer's own signed copy. */
export function useDownloadSignedCopy(submissionExternalId: string, slug: string) {
  return useMutation({
    mutationFn: async () =>
      requestJson<{ downloadUrl: string }>(
        `/api/v1/esign/sign/${submissionExternalId}/${slug}/download`,
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
      ),
  });
}

/** Emails the signer a code. Nothing is sent until this is called. */
export function useSendSigningCode(submissionExternalId: string, slug: string) {
  return useMutation({
    mutationFn: async () =>
      requestJson<{ sentTo: string | null }>(
        `/api/v1/esign/sign/${submissionExternalId}/${slug}/code`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'send' }),
        },
      ),
  });
}

/** Trades a code for this browser's access cookie. The code is never kept anywhere. */
export function useEnterSigningCode(submissionExternalId: string, slug: string) {
  return useMutation({
    mutationFn: async (code: string) =>
      requestJson<{ sentTo: string | null }>(
        `/api/v1/esign/sign/${submissionExternalId}/${slug}/code`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'enter', code }),
        },
      ),
  });
}
