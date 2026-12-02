'use client';

/**
 * Fix a signer's name or email on a request that is out. Changing the email
 * kills the link that went to the old address, and the dialog says what happens
 * next before anyone saves.
 */

import { useState, type RefObject } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { failureMessage } from '@/lib/api/failure-message';
import { useCorrectEsignSigner } from '@/hooks/use-esign-submissions';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface CorrectDetailsDialogProps {
  communityId: number;
  submissionId: number;
  signer: { id: number; name: string | null; email: string };
  /** The request emails signers. */
  sendEmail: boolean;
  /** It is this signer's turn, so a new link would be emailed now. */
  itsTurn: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusRef: RefObject<HTMLElement | null>;
}

function Form({
  correct,
  submissionId,
  signer,
  sendEmail,
  itsTurn,
  onDone,
}: Pick<CorrectDetailsDialogProps, 'submissionId' | 'signer' | 'sendEmail' | 'itsTurn'> & {
  correct: ReturnType<typeof useCorrectEsignSigner>;
  onDone: () => void;
}) {
  const [name, setName] = useState(signer.name ?? '');
  const [email, setEmail] = useState(signer.email);
  const [error, setError] = useState<string | null>(null);

  const nextName = name.trim();
  const nextEmail = email.trim();
  const nameChanged = nextName !== (signer.name ?? '');
  const emailChanged = nextEmail.toLowerCase() !== signer.email.trim().toLowerCase();
  const valid = nextName.length > 0 && EMAIL.test(nextEmail);
  const canSave = valid && (nameChanged || emailChanged) && !correct.isPending;

  const save = () => {
    setError(null);
    correct.mutate(
      {
        submissionId,
        signerId: signer.id,
        ...(nameChanged ? { name: nextName } : {}),
        ...(emailChanged ? { email: nextEmail } : {}),
      },
      {
        onSuccess: (result) => {
          if (result.emailed === false) {
            toast.warning(
              `We saved the changes, but could not send ${nextName} a new link. Copy the link and send it yourself.`,
            );
          } else if (result.emailed === true) {
            toast.success(`Saved. We sent a new link to ${nextEmail}.`);
          } else {
            toast.success('Details saved.');
          }
          onDone();
        },
        onError: (err) =>
          setError(failureMessage(err, "We couldn't save these changes. Please try again.")),
      },
    );
  };

  return (
    <>
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor={`correct-name-${signer.id}`}>Name</Label>
          <Input
            id={`correct-name-${signer.id}`}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`correct-email-${signer.id}`}>Email</Label>
          <Input
            id={`correct-email-${signer.id}`}
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>
        {emailChanged ? (
          <p className="text-sm text-content-secondary">
            The link we sent to {signer.email} stops working, and their reminders and any code start
            over.{' '}
            {sendEmail && itsTurn
              ? 'We email a new one to the new address.'
              : sendEmail
                ? 'The new address is emailed when it is their turn.'
                : 'Nobody is emailed. Copy the new link and send it yourself.'}
          </p>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="text-sm text-status-danger">
          {error}
        </p>
      ) : null}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone} disabled={correct.isPending}>
          Go Back
        </Button>
        <Button type="button" onClick={save} disabled={!canSave}>
          {correct.isPending ? 'Saving…' : 'Save'}
        </Button>
      </DialogFooter>
    </>
  );
}

export function CorrectDetailsDialog({
  open,
  onOpenChange,
  returnFocusRef,
  signer,
  communityId,
  ...rest
}: CorrectDetailsDialogProps) {
  const correct = useCorrectEsignSigner(communityId);
  return (
    // Not closable while saving: the answer would have nowhere to be read.
    <Dialog open={open} onOpenChange={(next) => !correct.isPending && onOpenChange(next)}>
      <DialogContent
        size="sm"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocusRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Correct {signer.name ?? signer.email}&apos;s details</DialogTitle>
          <DialogDescription>Fix a typo in their name or email address.</DialogDescription>
        </DialogHeader>
        {/* Mounted only while open, so it always starts from what is saved. */}
        {open ? <Form {...rest} correct={correct} signer={signer} onDone={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}
