'use client';

/**
 * Asking for one signer's link. The link opens the document, so it is not
 * printed on the page: the sender confirms first, the server records that it
 * was asked for, and only then is it shown.
 *
 * The same dialog serves the request page and the lists. The copy happens on a
 * second click, in a fresh user gesture, because Safari refuses a clipboard
 * write that follows a network wait.
 */

import { useEffect, useRef, useState, type RefObject } from 'react';
import { Check, Copy } from 'lucide-react';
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
import { failureMessage } from '@/lib/api/failure-message';
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard';
import { useRevealEsignLink } from '@/hooks/use-esign-submissions';

export interface GetLinkDialogProps {
  communityId: number;
  submissionId: number;
  signer: { id: number; name: string | null; email: string };
  /** The request asks for an emailed code and this signer has not been let through. */
  codeRequired: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where focus goes on close: the control that opened this. */
  returnFocusRef: RefObject<HTMLElement | null>;
}

/** The server may answer with a path; a person needs one they can paste anywhere. */
function absolute(url: string): string {
  return url.startsWith('/') ? `${window.location.origin}${url}` : url;
}

export function GetLinkDialog({
  communityId,
  submissionId,
  signer,
  codeRequired,
  open,
  onOpenChange,
  returnFocusRef,
}: GetLinkDialogProps) {
  const reveal = useRevealEsignLink(communityId);
  const { copy, copied } = useCopyToClipboard();
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const name = signer.name ?? signer.email;
  const linkRef = useRef<HTMLInputElement | null>(null);

  // The button that was pressed is gone by now; put the person on what it gave them.
  useEffect(() => {
    if (link) linkRef.current?.focus();
  }, [link]);

  const change = (next: boolean) => {
    // Getting the link is recorded the moment the server answers, so stay until it does.
    if (!next && reveal.isPending) return;
    if (!next) {
      // A link still on its way must not appear in the next dialog.
      reveal.reset();
      setLink(null);
      setError(null);
    }
    onOpenChange(next);
  };

  const getLink = () => {
    setError(null);
    reveal.mutate(
      { submissionId, signerId: signer.id },
      {
        onSuccess: (result) => setLink(absolute(result.url)),
        onError: (err) =>
          setError(
            failureMessage(err, "We couldn't get this link. Nothing was shared. Please try again."),
          ),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent
        size="sm"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocusRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{link ? `${name}'s signing link` : `Get ${name}'s signing link?`}</DialogTitle>
          <DialogDescription>
            Anyone with this link can open the document
            {codeRequired
              ? `, after entering the code we email to ${signer.email}`
              : ` and sign as ${name}`}
            . Getting it is recorded on this request.
          </DialogDescription>
        </DialogHeader>

        {link ? (
          <div className="flex items-center gap-2">
            <Input
              ref={linkRef}
              readOnly
              aria-label={`Signing link for ${name}`}
              value={link}
              onFocus={(event) => event.currentTarget.select()}
            />
            <Button type="button" variant="outline" onClick={() => void copy(link, 'Signing link copied.')}>
              {copied ? (
                <Check aria-hidden="true" className="size-4" />
              ) : (
                <Copy aria-hidden="true" className="size-4" />
              )}
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-sm text-status-danger">
            {error}
          </p>
        ) : null}

        <DialogFooter>
          {link ? (
            <Button type="button" onClick={() => change(false)}>
              Done
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => change(false)}
                disabled={reveal.isPending}
              >
                Go Back
              </Button>
              <Button type="button" onClick={getLink} disabled={reveal.isPending}>
                {reveal.isPending ? 'Getting…' : 'Get Link'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
