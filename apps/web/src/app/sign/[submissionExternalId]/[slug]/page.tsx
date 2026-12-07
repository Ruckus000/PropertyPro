'use client';

/**
 * Public signing page — no authentication required.
 *
 * Route: /sign/[submissionExternalId]/[slug]
 *
 * Shows the PDF with the current signer's fields laid over it, and handles
 * signature capture, consent, and submission.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  ESIGN_CONSENT_TEXT,
  ESIGN_CONSENT_VERSION,
  ESIGN_DISCLOSURE,
  type EsignFieldDefinition,
} from '@propertypro/shared';
import {
  isAlreadySignedError,
  isCodeRequiredError,
  isConsentStaleError,
  useSigningContext,
  useSubmitSignature,
  useDeclineSigning,
  useSignOnPaper,
  type SignedCopyInfo,
} from '@/hooks/use-esign-signing';
import { PdfViewer } from '@/components/pdf/pdf-viewer';
import { SigningField } from '@/components/esign/sign/signing-field';
import { FieldPrompt } from '@/components/esign/sign/field-prompt';
import { SignatureCaptureUnavailable } from '@/components/esign/signature-capture-unavailable';
import {
  LoadingSkeleton,
  SigningShell,
  StateCard,
} from '@/components/esign/sign/state-card';
import {
  findMissing,
  isCrowded,
  isFieldCompleted,
  missingFieldMessage,
  nextUnfilledField,
  signingStorageKey,
  todayInZone,
  type FieldValue,
  type FieldValues,
} from '@/components/esign/sign/signing-model';
import { SenderContact } from '@/components/esign/sign/sender-contact';
import { SignedCopy } from '@/components/esign/sign/signed-copy';
import { CodeGate } from '@/components/esign/sign/code-gate';
import { ApiRequestError } from '@/lib/api/request-json';
import { failureMessage } from '@/lib/api/failure-message';
import { initialsFromName } from '@/lib/esign/signature-image';
import { CheckCircle2, Clock, XCircle, AlertTriangle, FileText } from 'lucide-react';

// The signature dialog is needed only once a field is tapped, so the page does
// not wait for it to draw. It is still fetched as soon as the page is up, so
// the first tap on a slow line is not met by nothing.
const loadSignatureCapture = () => import('@/components/esign/signature-capture');
const SignatureCapture = dynamic(
  () =>
    loadSignatureCapture().then(
      (m) => m.SignatureCapture,
      () => SignatureCaptureUnavailable,
    ),
  { ssr: false },
);

type CompletionState = 'idle' | 'completed' | 'processing' | 'processing_failed';

interface CaptureRequest {
  mode: 'signature' | 'initials';
  fieldId: string | null;
  isChange: boolean;
}

const NO_COPY: SignedCopyInfo = { state: 'none', until: null, emailed: false, willEmail: false };

const NETWORK_MESSAGE = 'We could not reach the server. Your answers are still here. Try again.';
const CODE_AGAIN_FAILED =
  'We need to check it is you again, but could not reach the server. Reload this page. Your answers are kept.';
const UNLOCKED_NOT_LOADED =
  'Your code was accepted, but we could not load the document. Reload this page.';
const COOKIES_BLOCKED =
  'Your code was accepted, but this browser did not save it. Allow cookies for this site, or open the link in another browser, then ask for a new code.';
const CODE_AGAIN_RETRY = 'We checked it is you again. Choose Finish to continue.';

function describeError(error: unknown, fallback: string): string {
  if (error instanceof Error && error.name === 'ApiRequestError') return error.message || fallback;
  return NETWORK_MESSAGE;
}

/** What a signer who already signed is told when the request then ends without finishing. */
const ENDED_AFTER_SIGNING: Record<string, string> = {
  declined: 'Your signature is saved, but another signer declined, so this request will not be completed.',
  cancelled: 'Your signature is saved, but this request was canceled, so it will not be completed.',
  expired: 'Your signature is saved, but this request expired before it was finished, so it will not be completed.',
};

function readStored(key: string): {
  values: FieldValues;
  signature?: string;
  initials?: string;
} | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStored(key: string, payload: unknown | null) {
  try {
    if (payload === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Storage can be full or blocked; the page works without it.
  }
}

export default function SigningPage() {
  const params = useParams<{ submissionExternalId: string; slug: string }>();
  const submissionExternalId = params.submissionExternalId;
  const slug = params.slug;
  const storageKey = signingStorageKey(submissionExternalId, slug);

  const { data, isLoading, error, refetch } = useSigningContext(submissionExternalId, slug);
  const submitMutation = useSubmitSignature(submissionExternalId, slug);
  const declineMutation = useDeclineSigning(submissionExternalId, slug);
  const paperMutation = useSignOnPaper(submissionExternalId, slug);

  useEffect(() => {
    // A failure here costs nothing: the dialog asks again when it is opened.
    void loadSignatureCapture().catch(() => {});
  }, []);

  const [signedValues, setSignedValues] = useState<FieldValues>({});
  const [consentChecked, setConsentChecked] = useState(false);
  const [cachedSignature, setCachedSignature] = useState<string | undefined>();
  const [cachedInitials, setCachedInitials] = useState<string | undefined>();
  const [capture, setCapture] = useState<CaptureRequest | null>(null);
  const [returnFocusId, setReturnFocusId] = useState<string | null>(null);
  const [lastActiveId, setLastActiveId] = useState<string | null>(null);
  // The field the prompt strip speaks for. Unlike lastActiveId it clears when the signer moves on.
  const [promptId, setPromptId] = useState<string | null>(null);
  const [pendingFocusId, setPendingFocusId] = useState<string | null>(null);
  const [showDecline, setShowDecline] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [showPaper, setShowPaper] = useState(false);
  const [paperNote, setPaperNote] = useState('');
  const [completionState, setCompletionState] = useState<CompletionState>('idle');
  const [justFinished, setJustFinished] = useState(false);
  const [alreadySigned, setAlreadySigned] = useState(false);
  const [currentPage, setCurrentPage] = useState(0);
  const [pageCount, setPageCount] = useState(1);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [focusAfterUnlock, setFocusAfterUnlock] = useState<'heading' | 'finish' | null>(null);
  // Set when the server asked for a code while the signer was already filling in the page.
  const interrupted = useRef(false);

  const consentRef = useRef<HTMLInputElement>(null);

  // ---- Derived data ----
  const fields = useMemo<EsignFieldDefinition[]>(() => {
    if (!data?.signer) return [];
    if (data.fields?.length) return data.fields;
    if (!data.template?.fieldsSchema?.fields) return [];
    return data.template.fieldsSchema.fields.filter((f) => f.signerRole === data.signer.role);
  }, [data]);

  const requiredFields = useMemo(() => fields.filter((f) => f.required), [fields]);
  const requiredDone = useMemo(
    () => requiredFields.filter((f) => isFieldCompleted(f, signedValues[f.id])).length,
    [requiredFields, signedValues],
  );
  const currentPageFields = useMemo(
    () => fields.filter((field) => field.page === currentPage),
    [currentPage, fields],
  );

  const submissionStatus = data?.submission.effectiveStatus ?? data?.submission.status;
  const documentName = data?.documentName ?? data?.template.name ?? 'the document';
  const association = data?.community?.name;
  const senderName = data?.sender?.name;
  // A manager other than the one who sent the request may be the one a reply reaches; only the requester is credited with asking.
  const requesterName = data?.sender?.isRequester ? senderName : undefined;
  const timeZone = data?.community?.timeZone ?? 'America/New_York';
  // While a code is needed the server sends no fields and no PDF. Stored answers
  // are filtered against known field ids, so nothing below may run in this state.
  const locked = !!data?.access?.required;
  const isActive =
    !!data &&
    !locked &&
    !!data.pdfUrl &&
    !data.isWaiting &&
    completionState === 'idle' &&
    !alreadySigned &&
    !declineMutation.isSuccess &&
    !paperMutation.isSuccess &&
    data.signer.status !== 'completed' &&
    data.signer.status !== 'declined' &&
    (submissionStatus === 'pending' || submissionStatus === undefined);
  const hasValues = Object.keys(signedValues).length > 0;

  // ---- Page title ----
  // Every other state names itself: StateCard sets the title to its heading, and
  // the layout's metadata covers the first paint.
  useEffect(() => {
    // A locked page must not say what the document is.
    if (locked) document.title = "Confirm it's you";
    else if (isActive) document.title = `Sign ${documentName}`;
  }, [documentName, locked, isActive]);

  // ---- Keep answers across a reload, in this tab only ----
  useEffect(() => {
    if (!isActive || hydrated) return;
    const stored = readStored(storageKey);
    if (stored) {
      const ids = new Set(fields.map((f) => f.id));
      const kept = Object.fromEntries(
        Object.entries(stored.values ?? {}).filter(([id]) => ids.has(id)),
      );
      if (Object.keys(kept).length > 0 || stored.signature || stored.initials) {
        setSignedValues(kept);
        setCachedSignature(stored.signature);
        setCachedInitials(stored.initials);
        setRestored(true);
      }
    }
    setHydrated(true);
  }, [isActive, hydrated, fields, storageKey]);

  useEffect(() => {
    if (!hydrated || !isActive) return;
    writeStored(storageKey, {
      values: signedValues,
      signature: cachedSignature,
      initials: cachedInitials,
    });
  }, [hydrated, isActive, storageKey, signedValues, cachedSignature, cachedInitials]);

  useEffect(() => {
    if (!isActive || !hasValues) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isActive, hasValues]);

  useEffect(() => {
    setNotice(null);
    setSubmitError(null);
  }, [signedValues, consentChecked]);

  // ---- Move focus to a field, switching page first when it is elsewhere ----
  useEffect(() => {
    if (!pendingFocusId) return;
    const target = fields.find((f) => f.id === pendingFocusId);
    if (!target || target.page !== currentPage) return;
    const el = document.querySelector<HTMLElement>(`[data-field-id="${pendingFocusId}"]`);
    if (!el) return;
    el.scrollIntoView?.({ block: 'center' });
    el.focus();
    setPendingFocusId(null);
  }, [pendingFocusId, currentPage, fields, currentPageFields]);

  const goToField = useCallback((field: EsignFieldDefinition) => {
    setCurrentPage(field.page);
    setPendingFocusId(field.id);
    setLastActiveId(field.id);
  }, []);

  // Focus names the active field for the keyboard; a tap names it in handleFieldActivate,
  // because iOS Safari does not focus a button it taps. Focus anywhere else ends it.
  // ponytail: a tap on a blank part of the page moves no focus, so the last field's
  // words stay showing, also after iOS "Done" closes the keyboard. Trigger: a signer
  // reports the strip naming a field they are not on.
  // A mouse focuses on press, so a change made then would resize the pinned footer
  // between press and release; scrolled to the bottom, the page under the pointer
  // moves and the click is lost (the consent box after the signature dialog). A
  // change that comes from a press waits until the click it starts is done.
  useEffect(() => {
    if (!isActive) return;
    const ids = new Set(fields.map((f) => f.id));
    let pressed = false;
    let pending: { id: string | null } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onPointerDown = () => {
      pressed = true;
    };
    const onPointerUp = () => {
      pressed = false;
      if (!pending) return;
      const { id } = pending;
      pending = null;
      // The click fires after this event in the same input task; a timeout runs after it.
      timer = setTimeout(() => setPromptId(id), 0);
    };
    const onFocusIn = (event: FocusEvent) => {
      const id = (event.target as Element | null)?.closest?.('[data-field-id]')?.getAttribute('data-field-id');
      const next = id && ids.has(id) ? id : null;
      if (pressed) {
        pending = { id: next };
        return;
      }
      // A later move (Next field focusing the field it moves to) wins over a queued one.
      clearTimeout(timer);
      pending = null;
      setPromptId(next);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointerup', onPointerUp, true);
    document.addEventListener('pointercancel', onPointerUp, true);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointerup', onPointerUp, true);
      document.removeEventListener('pointercancel', onPointerUp, true);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [isActive, fields]);

  const focusConsent = useCallback(() => {
    consentRef.current?.scrollIntoView?.({ block: 'center' });
    consentRef.current?.focus();
  }, []);

  // ---- Handlers ----
  const setValue = useCallback((field: EsignFieldDefinition, value: string) => {
    setSignedValues((prev) => ({
      ...prev,
      [field.id]: { fieldId: field.id, type: field.type, value, signedAt: new Date().toISOString() },
    }));
  }, []);

  const removeValue = useCallback((id: string) => {
    setSignedValues((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const handleFieldActivate = useCallback(
    (field: EsignFieldDefinition) => {
      setLastActiveId(field.id);
      setPromptId(field.id);
      const current = signedValues[field.id];
      if (field.type === 'signature' || field.type === 'initials') {
        const cached = field.type === 'signature' ? cachedSignature : cachedInitials;
        setReturnFocusId(field.id);
        if (current) {
          setCapture({ mode: field.type, fieldId: field.id, isChange: true });
        } else if (cached) {
          setValue(field, cached);
        } else {
          setCapture({ mode: field.type, fieldId: field.id, isChange: false });
        }
      } else if (field.type === 'date') {
        if (current) removeValue(field.id);
        else setValue(field, todayInZone(timeZone));
      } else if (field.type === 'checkbox') {
        if (current) removeValue(field.id);
        else setValue(field, 'true');
      }
    },
    [signedValues, cachedSignature, cachedInitials, setValue, removeValue, timeZone],
  );

  const handleTextChange = useCallback(
    (field: EsignFieldDefinition, value: string) => {
      if (value === '') removeValue(field.id);
      else setValue(field, value);
    },
    [setValue, removeValue],
  );

  const handleCapture = useCallback(
    (dataUrl: string, initials?: string) => {
      if (!capture) return;
      const { mode, fieldId, isChange } = capture;
      if (mode === 'signature') setCachedSignature(dataUrl);
      else setCachedInitials(dataUrl);
      // Adopted with the signature: each initials box then takes one tap.
      if (initials) setCachedInitials(initials);
      setSignedValues((prev) => {
        const next = { ...prev };
        const now = new Date().toISOString();
        const place = (f: EsignFieldDefinition) => {
          next[f.id] = { fieldId: f.id, type: f.type, value: dataUrl, signedAt: now };
        };
        if (isChange) {
          fields.filter((f) => f.type === mode && next[f.id]).forEach(place);
        }
        const target = fields.find((f) => f.id === fieldId);
        if (target) place(target);
        return next;
      });
      setCapture(null);
    },
    [capture, fields],
  );

  const handleCloseAutoFocus = useCallback(
    (event: Event) => {
      event.preventDefault();
      if (!returnFocusId) return;
      document
        .querySelector<HTMLElement>(`[data-field-id="${returnFocusId}"]`)
        ?.focus();
    },
    [returnFocusId],
  );

  const handleNextField = useCallback(() => {
    const next = nextUnfilledField(fields, signedValues, lastActiveId);
    if (next) {
      goToField(next);
      return;
    }
    if (!consentChecked) {
      setNotice('Tick the consent box');
      focusConsent();
    } else {
      setNotice('Every required field is done. Choose Finish when you are ready.');
    }
  }, [fields, signedValues, lastActiveId, consentChecked, goToField, focusConsent]);

  // The server wants a code mid-signing: keep everything, show the code screen,
  // and bring the signer back to Finish once it is entered.
  const askForCodeAgain = useCallback(async () => {
    interrupted.current = true;
    const result = await refetch();
    if (result.isError) setSubmitError(CODE_AGAIN_FAILED);
    else if (!result.data?.access?.required) setSubmitError(CODE_AGAIN_RETRY);
  }, [refetch]);

  const handleUnlocked = useCallback(async () => {
    const midSigning = interrupted.current;
    const result = await refetch();
    if (result.isError) return UNLOCKED_NOT_LOADED;
    // The code was right, but the browser did not keep the proof of it.
    if (result.data?.access?.required) return COOKIES_BLOCKED;
    interrupted.current = false;
    setFocusAfterUnlock(midSigning ? 'finish' : 'heading');
    return null;
  }, [refetch]);

  useEffect(() => {
    if (!focusAfterUnlock || locked) return;
    if (isActive) {
      document
        .getElementById(focusAfterUnlock === 'finish' ? 'finish-signing' : 'signing-heading')
        ?.focus();
    }
    setFocusAfterUnlock(null);
  }, [focusAfterUnlock, locked, isActive]);

  const handleFinish = useCallback(async () => {
    if (submitMutation.isPending || !data) return;
    const missing = findMissing(fields, signedValues, consentChecked);
    if (missing?.kind === 'field') {
      setNotice(missingFieldMessage(missing.field, pageCount));
      goToField(missing.field);
      return;
    }
    if (missing?.kind === 'consent') {
      setNotice('Tick the consent box');
      focusConsent();
      return;
    }

    const toSend: Record<string, FieldValue> = {};
    for (const field of fields) {
      const value = signedValues[field.id];
      if (value && isFieldCompleted(field, value)) toSend[field.id] = value;
    }

    try {
      const result = await submitMutation.mutateAsync({
        signedValues: toSend,
        consentGiven: true,
        consentVersion: ESIGN_CONSENT_VERSION,
      });
      writeStored(storageKey, null);
      setJustFinished(true);
      // The copy facts (who can download, what was emailed) come from the server;
      // a failed refresh keeps the success card because `data` is kept.
      void refetch();
      if (!result.success || result.submissionStatus === 'processing_failed') {
        setCompletionState('processing_failed');
      } else if (result.submissionStatus === 'processing') {
        setCompletionState('processing');
      } else {
        setCompletionState('completed');
      }
    } catch (err) {
      if (isCodeRequiredError(err)) {
        await askForCodeAgain();
        return;
      }
      if (isConsentStaleError(err)) {
        // The answers are already in this tab's storage; the reload shows the new words to agree to.
        window.location.reload();
        return;
      }
      if (isAlreadySignedError(err)) {
        writeStored(storageKey, null);
        setAlreadySigned(true);
        void refetch();
        return;
      }
      setSubmitError(describeError(err, 'We could not save your signature.'));
    }
  }, [
    submitMutation,
    data,
    fields,
    signedValues,
    consentChecked,
    pageCount,
    goToField,
    focusConsent,
    storageKey,
    refetch,
    askForCodeAgain,
  ]);

  const handleDecline = useCallback(async () => {
    try {
      await declineMutation.mutateAsync(declineReason || undefined);
      writeStored(storageKey, null);
      setShowDecline(false);
    } catch (err) {
      if (isCodeRequiredError(err)) {
        setShowDecline(false);
        // Its refusal is about the code, and must not greet them when they come back.
        declineMutation.reset();
        await askForCodeAgain();
      }
      // Otherwise the dialog shows the mutation's error.
    }
  }, [declineReason, declineMutation, storageKey, askForCodeAgain]);

  const handlePaper = useCallback(async () => {
    try {
      await paperMutation.mutateAsync(paperNote || undefined);
      writeStored(storageKey, null);
      setShowPaper(false);
    } catch (err) {
      if (isCodeRequiredError(err)) {
        setShowPaper(false);
        paperMutation.reset();
        await askForCodeAgain();
      }
      // Otherwise the dialog shows the mutation's error.
    }
  }, [paperNote, paperMutation, storageKey, askForCodeAgain]);

  const handleDocumentLoad = useCallback(({ totalPages }: { totalPages: number }) => {
    setPageCount(totalPages);
    setCurrentPage((page) => Math.min(page, Math.max(totalPages - 1, 0)));
  }, []);

  // ---- Render states ----
  const card = (
    title: string,
    description: React.ReactNode,
    icon: React.ReactNode,
    detail?: React.ReactNode,
    action?: React.ReactNode,
    extra?: React.ReactNode,
  ) => (
    <SigningShell>
      <StateCard
        icon={icon}
        title={title}
        pageTitle={title}
        description={description}
        detail={detail}
        action={action}
        extra={extra}
      />
    </SigningShell>
  );
  const warn = <AlertTriangle className="h-12 w-12 text-status-warning" aria-hidden="true" />;
  const from = association ? `From ${association}.` : undefined;
  const contact = (
    <SenderContact
      senderName={senderName}
      senderEmail={data?.sender?.email}
      association={association}
      documentName={documentName}
    />
  );
  const contactAndFrom = (
    <>
      {contact}
      {from ? ` ${from}` : ''}
    </>
  );

  // Plain text only: it is the sender's words, never markup.
  const cancelReason = data?.cancelReason ? (
    <figure className="mt-4 text-left text-sm">
      <figcaption className="font-medium text-content">
        Reason given by {association ?? 'the sender'}
      </figcaption>
      <blockquote className="mt-1 whitespace-pre-wrap break-words rounded-md border border-edge bg-surface-card p-3 text-content-secondary">
        {data.cancelReason}
      </blockquote>
    </figure>
  ) : null;

  if (isLoading) {
    return (
      <SigningShell>
        <LoadingSkeleton />
      </SigningShell>
    );
  }

  // A failed refresh must not replace a page the signer is filling in.
  if (error && !data) {
    // A wrong or replaced link will not change by asking again. Everything else
    // (too many requests, a server fault, no connection) is worth a retry.
    const refused = error instanceof ApiRequestError && [400, 403, 404, 422].includes(error.status);
    return refused
      ? card(
          error.status === 404 ? 'This link does not work' : 'We could not open this signing request',
          error.message || 'Ask the sender for a new link.',
          warn,
        )
      : card(
          'We could not open this signing request',
          failureMessage(error, 'We could not reach the server. Check your connection and try again.'),
          warn,
          undefined,
          <Button variant="outline" onClick={() => void refetch()}>
            Try again
          </Button>,
        );
  }

  if (!data) {
    return card('Signing request not found', 'This link may be invalid or expired.', warn);
  }

  const signed = data.signer.status === 'completed' || completionState !== 'idle' || alreadySigned;
  if (locked && data.access) {
    return (
      <CodeGate
        submissionExternalId={submissionExternalId}
        slug={slug}
        access={data.access}
        association={association}
        senderName={senderName}
        senderEmail={data.sender?.email}
        signed={signed}
        interrupted={interrupted.current}
        onUnlocked={handleUnlocked}
      />
    );
  }
  if (signed) {
    // Once the request is completed, a "processing" answer kept from the moment of signing is stale.
    const finished = submissionStatus === 'completed';
    const failed = !finished && (completionState === 'processing_failed' || submissionStatus === 'processing_failed');
    const processing = !finished && (completionState === 'processing' || submissionStatus === 'processing');
    const title = justFinished ? `You signed ${documentName}` : `You have already signed ${documentName}`;
    const ended = submissionStatus ? ENDED_AFTER_SIGNING[submissionStatus] : undefined;
    const description = ended
      ? ended
      : failed
        ? 'Your signature is saved. The association is finishing the document.'
        : processing
          ? 'Your signature is saved. The signed document is being finished.'
          : 'Your signature is saved.';
    return card(
      title,
      description,
      ended ? (
        warn
      ) : (
        <CheckCircle2 className="h-12 w-12 text-status-success" aria-hidden="true" />
      ),
      ended ? contactAndFrom : `You can close this page.${from ? ` ${from}` : ''}`,
      undefined,
      ended ? (
        cancelReason
      ) : (
        <SignedCopy
          submissionExternalId={submissionExternalId}
          slug={slug}
          copy={data.copy ?? NO_COPY}
          signerEmail={data.signer.email}
          senderName={senderName}
          senderEmail={data.sender?.email}
          documentName={documentName}
          timeZone={timeZone}
          onCodeRequired={() => void refetch()}
        />
      ),
    );
  }

  if (paperMutation.isSuccess || (data.signer.status === 'declined' && data.onPaper)) {
    return card(
      `You chose to sign ${documentName} on paper`,
      'We told the association, and this electronic request is closed. If you do not hear from them, contact them.',
      <FileText className="h-12 w-12 text-content-secondary" aria-hidden="true" />,
      contactAndFrom,
    );
  }

  if (data.signer.status === 'declined' || declineMutation.isSuccess) {
    return card(
      `You declined to sign ${documentName}`,
      'Your decision is recorded. You can close this page.',
      <XCircle className="h-12 w-12 text-status-danger" aria-hidden="true" />,
      contactAndFrom,
    );
  }

  if (submissionStatus === 'declined') {
    return card(
      'This request was declined, so it can no longer be signed',
      contact,
      <XCircle className="h-12 w-12 text-status-danger" aria-hidden="true" />,
      from,
    );
  }

  if (submissionStatus === 'cancelled') {
    return card(
      'This request was canceled',
      'It can no longer be signed.',
      <XCircle className="h-12 w-12 text-content-disabled" aria-hidden="true" />,
      data.cancelReason ? undefined : contactAndFrom,
      undefined,
      data.cancelReason ? (
        <>
          {cancelReason}
          <p className="mt-2 text-sm text-content-secondary">{contactAndFrom}</p>
        </>
      ) : undefined,
    );
  }

  if (submissionStatus === 'expired') {
    return card(
      'This request has expired',
      'Ask the sender to give you more time. If they do, this same link works again.',
      <Clock className="h-12 w-12 text-status-warning" aria-hidden="true" />,
      contactAndFrom,
    );
  }

  if (submissionStatus === 'completed' || submissionStatus === 'processing' || submissionStatus === 'processing_failed') {
    return card(
      'This request is already finished',
      'Everyone has signed, so there is nothing left for you to do.',
      <CheckCircle2 className="h-12 w-12 text-status-success" aria-hidden="true" />,
      from,
    );
  }

  if (data.isWaiting) {
    return card(
      'Waiting for another signer',
      `${data.waitingFor ?? 'The previous signer'} needs to sign first. Open this link again after they have.`,
      <Clock className="h-12 w-12 text-interactive" aria-hidden="true" />,
      contactAndFrom,
    );
  }

  if (!data.pdfUrl) {
    return card(
      'The document is not available',
      <>This request cannot be signed right now. {contact}</>,
      warn,
      from,
    );
  }

  // ---- Active signing ----
  const heading = requesterName
    ? `${requesterName} asked you to sign ${documentName}`
    : `You have been asked to sign ${documentName}`;
  const message = notice ?? submitError;
  const promptField = currentPageFields.find((f) => f.id === promptId) ?? null;
  const counter =
    requiredFields.length === 0
      ? 'No required fields'
      : `${requiredDone} of ${requiredFields.length} required fields done`;

  const header = (
    <header className="border-b bg-surface-card">
      <div className="mx-auto max-w-4xl px-4 py-3">
        {association && <p className="text-sm text-content-secondary">{association}</p>}
        <h1 id="signing-heading" tabIndex={-1} className="text-lg font-semibold text-content outline-none">
          {heading}
        </h1>
        <p className="mt-1 text-sm text-content-secondary">
          Signing as <span className="font-medium">{data.signer.name ?? 'Signer'}</span>
          {' · '}
          {data.signer.email}
        </p>
        <p className="mt-1 text-sm text-content-secondary">{contact}</p>
      </div>
    </header>
  );

  const footer = (
    // Sticky only where there is height to spare: on a short window (a phone on its
    // side, a page zoomed to 200% or 400%) a pinned bar would cover the document,
    // so it sits after the consent box instead. Both positions anchor the message line.
    <footer className="sticky bottom-0 z-20 border-t bg-surface-card short:relative">
      {message && (
        <div className="absolute inset-x-0 bottom-full border-t border-status-warning-border bg-status-warning-bg">
          <p role="alert" className="mx-auto max-w-4xl px-4 py-2 text-sm text-content">
            {message}
          </p>
        </div>
      )}
      <FieldPrompt field={promptField} value={promptField ? signedValues[promptField.id] : undefined} />
      <div className="mx-auto max-w-4xl px-4 py-2">
        <div className="flex items-center justify-between gap-2">
          <p role="status" aria-live="polite" className="text-sm text-content-secondary">
            {counter}
          </p>
          <Button variant="ghost" size="sm" onClick={handleNextField}>
            Next field
          </Button>
        </div>
        <div className="mt-1 flex gap-3">
          <Button
            variant="ghost"
            className="text-status-danger hover:bg-status-danger-bg hover:text-status-danger"
            onClick={() => setShowDecline(true)}
          >
            Decline
          </Button>
          <Button id="finish-signing" className="flex-1" loading={submitMutation.isPending} onClick={handleFinish}>
            {submitMutation.isPending ? 'Submitting...' : 'Finish'}
          </Button>
        </div>
      </div>
    </footer>
  );

  return (
    <SigningShell header={header} footer={footer}>
      {data.submission.messageBody && (
        <details open className="mx-auto mt-4 w-full max-w-4xl px-4">
          <summary className="cursor-pointer text-sm font-medium text-content-secondary">
            {requesterName ? `Message from ${requesterName}` : 'Message from the sender'}
          </summary>
          <div className="mt-2 whitespace-pre-wrap rounded-md bg-surface-hover p-3 text-sm text-content-secondary">
            {data.submission.messageBody}
          </div>
        </details>
      )}

      <details open className="mx-auto mt-4 w-full max-w-4xl px-4">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-content md:min-h-0">
          About signing electronically
        </summary>
        <div className="mt-2 rounded-md border bg-surface-card p-4 text-sm text-content-secondary">
          <dl className="space-y-2">
            {ESIGN_DISCLOSURE.map((item) => (
              <div key={item.heading}>
                <dt className="font-medium text-content">{item.heading}</dt>
                <dd>{item.body}</dd>
              </div>
            ))}
          </dl>
          <Button variant="outline" className="mt-3" onClick={() => setShowPaper(true)}>
            Sign on paper instead
          </Button>
        </div>
      </details>

      {restored && (
        <p role="status" className="mx-auto mt-4 w-full max-w-4xl px-4 text-sm text-content-secondary">
          We kept what you filled in.
        </p>
      )}

      <div className="mx-auto w-full max-w-4xl px-4 py-6">
        <div className="overflow-hidden rounded-md border bg-surface-card p-4 shadow-sm">
          <PdfViewer
            pdfUrl={data.pdfUrl}
            currentPage={currentPage}
            onPageChange={setCurrentPage}
            onDocumentLoad={handleDocumentLoad}
            scale={1}
            fitToWidth
          >
            <div className="absolute inset-0">
              {currentPageFields.map((field) => (
                <SigningField
                  key={field.id}
                  field={field}
                  value={signedValues[field.id]}
                  crowded={isCrowded(field, currentPageFields)}
                  boxed={data.boxedForm === true}
                  onActivate={handleFieldActivate}
                  onTextChange={handleTextChange}
                />
              ))}
            </div>
          </PdfViewer>
        </div>

        {(cachedSignature || cachedInitials) && (
          <p className="mt-3 flex flex-wrap items-center gap-x-4 text-sm text-content-secondary">
            {cachedSignature && (
              <Button
                variant="link"
                // The link colour, not the button coral: coral-600 is 4.28:1 on the page sand.
                className="text-content-link"
                data-field-id="change-signature"
                onClick={() => {
                  setReturnFocusId('change-signature');
                  setCapture({ mode: 'signature', fieldId: null, isChange: true });
                }}
              >
                Change signature
              </Button>
            )}
            {cachedInitials && (
              <Button
                variant="link"
                className="text-content-link"
                data-field-id="change-initials"
                onClick={() => {
                  setReturnFocusId('change-initials');
                  setCapture({ mode: 'initials', fieldId: null, isChange: true });
                }}
              >
                Change initials
              </Button>
            )}
          </p>
        )}
      </div>

      <section className="mx-auto mb-6 w-full max-w-4xl px-4" aria-label="Consent">
        <label className="flex cursor-pointer items-start gap-3 rounded-md border bg-surface-card p-4">
          <input
            ref={consentRef}
            id="consent-checkbox"
            type="checkbox"
            checked={consentChecked}
            onChange={(e) => setConsentChecked(e.target.checked)}
            className="mt-1 h-5 w-5 rounded border-edge-strong text-interactive focus-visible:ring-2 focus-visible:ring-focus"
          />
          <span className="text-sm leading-relaxed text-content-secondary">{ESIGN_CONSENT_TEXT}</span>
        </label>
      </section>

      {capture && (
        <SignatureCapture
          mode={capture.mode}
          isChange={capture.isChange}
          adoptInitials={
            capture.mode === 'signature' &&
            !cachedInitials &&
            fields.some((f) => f.type === 'initials')
          }
          defaultText={
            capture.mode === 'signature'
              ? (data.signer.name ?? '')
              : initialsFromName(data.signer.name ?? '')
          }
          onCapture={handleCapture}
          onCancel={() => setCapture(null)}
          onCloseAutoFocus={handleCloseAutoFocus}
        />
      )}

      <Dialog open={showPaper} onOpenChange={setShowPaper}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Sign on paper instead?</DialogTitle>
            <DialogDescription>
              We will tell {association ?? 'the association'} that you want to sign on paper. This
              electronic request then ends for everyone on it, and it cannot be signed here.
            </DialogDescription>
          </DialogHeader>
          <label htmlFor="paper-note" className="text-sm font-medium text-content">
            Note for the association (optional)
          </label>
          <textarea
            id="paper-note"
            value={paperNote}
            onChange={(e) => setPaperNote(e.target.value)}
            placeholder="For example, the best way to reach you"
            className="h-24 w-full resize-none rounded-sm border border-edge-control px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          />
          {paperMutation.isError && (
            <p role="alert" className="text-sm text-status-danger">
              {describeError(paperMutation.error, 'We could not send your request.')}
            </p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowPaper(false)}>
              Go back
            </Button>
            <Button onClick={handlePaper} loading={paperMutation.isPending}>
              {paperMutation.isPending ? 'Sending...' : 'Sign on paper'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showDecline} onOpenChange={setShowDecline}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Decline to sign?</DialogTitle>
            <DialogDescription>
              Your decision is recorded, and you will not be able to sign this request. Any
              reason you give is shared with the sender and the association's managers.
            </DialogDescription>
          </DialogHeader>
          <label htmlFor="decline-reason" className="text-sm font-medium text-content">
            Reason (optional)
          </label>
          <textarea
            id="decline-reason"
            value={declineReason}
            onChange={(e) => setDeclineReason(e.target.value)}
            className="h-24 w-full resize-none rounded-sm border border-edge-control px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          />
          {declineMutation.isError && (
            <p role="alert" className="text-sm text-status-danger">
              {describeError(declineMutation.error, 'We could not record your decision.')}
            </p>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowDecline(false)}>
              Go back
            </Button>
            <Button variant="destructive" onClick={handleDecline} loading={declineMutation.isPending}>
              {declineMutation.isPending ? 'Declining...' : 'Decline to sign'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SigningShell>
  );
}
