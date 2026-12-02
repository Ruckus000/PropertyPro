'use client';

/**
 * The request-wide switch for the emailed code. It asks first, because turning
 * it on locks every unsigned person out until they enter a code, and turning
 * it off opens every unsigned link to whoever holds it. The switch itself only
 * moves once the server has said yes.
 */

import { useRef, useState } from 'react';
import { toast } from 'sonner';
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
import { Switch } from '@/components/ui/switch';
import { failureMessage } from '@/lib/api/failure-message';
import { useUpdateEsignSubmission } from '@/hooks/use-esign-submissions';

export interface RequireCodeSwitchProps {
  communityId: number;
  submissionId: number;
  requireCode: boolean;
}

export function RequireCodeSwitch({ communityId, submissionId, requireCode }: RequireCodeSwitchProps) {
  const update = useUpdateEsignSubmission(communityId);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const switchRef = useRef<HTMLButtonElement | null>(null);
  const turningOn = !requireCode;

  const close = (next: boolean) => {
    if (update.isPending) return;
    if (!next) setError(null);
    setAsking(next);
  };

  const confirm = () => {
    setError(null);
    update.mutate(
      { submissionId, requireCode: turningOn },
      {
        onSuccess: () => {
          toast.success(turningOn ? 'Signers will be asked for a code.' : 'Signers will not be asked for a code.');
          setAsking(false);
        },
        onError: (err) =>
          setError(failureMessage(err, "We couldn't change that. Nothing was changed. Please try again.")),
      },
    );
  };

  return (
    <>
      <Switch
        ref={switchRef}
        checked={requireCode}
        aria-label="Emailed code"
        onCheckedChange={() => setAsking(true)}
      />
      <AlertDialog open={asking} onOpenChange={close}>
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            switchRef.current?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {turningOn ? 'Ask for an emailed code?' : 'Stop asking for an emailed code?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {turningOn
                ? 'Each person who has not signed must enter a code we email them before they can open the document, unless you let them through.'
                : "Anyone with a signer's link can open and sign."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error ? (
            <p role="alert" className="text-sm text-status-danger">
              {error}
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={update.isPending}>Go Back</AlertDialogCancel>
            <AlertDialogAction
              disabled={update.isPending}
              onClick={(event) => {
                // The dialog stays until the server answers, so a refusal is read here.
                event.preventDefault();
                confirm();
              }}
            >
              {update.isPending ? 'Saving…' : turningOn ? 'Turn On' : 'Turn Off'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
