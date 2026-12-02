'use client';

/**
 * Cancel a request. The reason is optional and goes on the record; the dialog
 * stays open until the server has answered so a refusal is read where the
 * button was pressed, not guessed from a closed dialog.
 */

import { useState, type RefObject } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { failureMessage } from '@/lib/api/failure-message';
import { useCancelEsignSubmission } from '@/hooks/use-esign-submissions';

export const CANCEL_REASON_MAX = 1000;

export interface CancelRequestDialogProps {
  communityId: number;
  submissionId: number;
  sendEmail: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusRef: RefObject<HTMLElement | null>;
}

function Form({
  cancel,
  submissionId,
  sendEmail,
  onDone,
}: Pick<CancelRequestDialogProps, 'submissionId' | 'sendEmail'> & {
  cancel: ReturnType<typeof useCancelEsignSubmission>;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const confirm = () => {
    setError(null);
    const trimmed = reason.trim();
    cancel.mutate(
      { submissionId, ...(trimmed ? { reason: trimmed } : {}) },
      {
        onSuccess: () => onDone(),
        onError: (err) =>
          setError(
            failureMessage(
              err,
              "We couldn't cancel this request. Signers can still sign it. Please try again.",
            ),
          ),
      },
    );
  };

  return (
    <>
      <div className="space-y-1">
        <Label htmlFor="esign-cancel-reason">Reason (optional)</Label>
        <Textarea
          id="esign-cancel-reason"
          value={reason}
          maxLength={CANCEL_REASON_MAX}
          onChange={(event) => setReason(event.target.value)}
        />
        <p className="text-sm text-content-secondary">
          {sendEmail
            ? 'Signers will be shown this.'
            : 'Kept on the record and shown to signers who open their link.'}
        </p>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-status-danger">
          {error}
        </p>
      ) : null}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={cancel.isPending}>Go Back</AlertDialogCancel>
        <AlertDialogAction
          className="bg-status-danger hover:bg-[var(--red-900)]"
          disabled={cancel.isPending}
          onClick={(event) => {
            event.preventDefault();
            confirm();
          }}
        >
          {cancel.isPending ? 'Canceling…' : 'Cancel Request'}
        </AlertDialogAction>
      </AlertDialogFooter>
    </>
  );
}

export function CancelRequestDialog({
  open,
  onOpenChange,
  returnFocusRef,
  sendEmail,
  communityId,
  ...rest
}: CancelRequestDialogProps) {
  const cancel = useCancelEsignSubmission(communityId);
  return (
    <AlertDialog open={open} onOpenChange={(next) => !cancel.isPending && onOpenChange(next)}>
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocusRef.current?.focus();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Cancel signing request?</AlertDialogTitle>
          <AlertDialogDescription>
            Nobody will be able to sign it, and signatures already given will not be used. This cannot be undone.{' '}
            {sendEmail
              ? 'Signers whose turn has come will be emailed that it was canceled.'
              : 'Nobody will be emailed, because this request does not send email.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {open ? (
          <Form {...rest} cancel={cancel} sendEmail={sendEmail} onDone={() => onOpenChange(false)} />
        ) : null}
      </AlertDialogContent>
    </AlertDialog>
  );
}
