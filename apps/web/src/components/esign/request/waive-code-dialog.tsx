'use client';

/** Let one signer open and sign with the link alone. Recorded, with an optional reason. */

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
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { failureMessage } from '@/lib/api/failure-message';
import { useEsignSignerCode } from '@/hooks/use-esign-submissions';

export const WAIVER_REASON_MAX = 300;

export interface WaiveCodeDialogProps {
  communityId: number;
  submissionId: number;
  signer: { id: number; name: string | null; email: string };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusRef: RefObject<HTMLElement | null>;
}

function Form({
  code,
  submissionId,
  signer,
  onDone,
}: Pick<WaiveCodeDialogProps, 'submissionId' | 'signer'> & {
  code: ReturnType<typeof useEsignSignerCode>;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const name = signer.name ?? signer.email;

  const confirm = () => {
    setError(null);
    const trimmed = reason.trim();
    code.mutate(
      { submissionId, signerId: signer.id, action: 'waive', ...(trimmed ? { reason: trimmed } : {}) },
      {
        onSuccess: () => {
          toast.success(`${name} can now open and sign with the link alone.`);
          onDone();
        },
        onError: (err) =>
          setError(failureMessage(err, "We couldn't let them through. Please try again.")),
      },
    );
  };

  return (
    <>
      <div className="space-y-1">
        <Label htmlFor={`waive-reason-${signer.id}`}>Reason (kept on the record)</Label>
        <Textarea
          id={`waive-reason-${signer.id}`}
          value={reason}
          maxLength={WAIVER_REASON_MAX}
          onChange={(event) => setReason(event.target.value)}
        />
      </div>
      {error ? (
        <p role="alert" className="text-sm text-status-danger">
          {error}
        </p>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone} disabled={code.isPending}>
          Go Back
        </Button>
        <Button type="button" onClick={confirm} disabled={code.isPending}>
          {code.isPending ? 'Saving…' : 'Let Through'}
        </Button>
      </DialogFooter>
    </>
  );
}

export function WaiveCodeDialog({
  open,
  onOpenChange,
  returnFocusRef,
  signer,
  communityId,
  ...rest
}: WaiveCodeDialogProps) {
  const code = useEsignSignerCode(communityId);
  const name = signer.name ?? signer.email;
  return (
    <Dialog open={open} onOpenChange={(next) => !code.isPending && onOpenChange(next)}>
      <DialogContent
        size="sm"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocusRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Let {name} through without a code?</DialogTitle>
          <DialogDescription>
            {name} will be able to open and sign with the link alone. This is recorded.
          </DialogDescription>
        </DialogHeader>
        {open ? <Form {...rest} code={code} signer={signer} onDone={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}
