'use client';

import { useState, type ReactNode } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { failureMessage } from '@/lib/api/failure-message';
import { isCodeRequiredError, useDownloadSignedCopy, type SignedCopyInfo } from '@/hooks/use-esign-signing';
import { formatCopyUntil } from '@/lib/esign/sender-contact';
import { AddressTail } from './sender-contact';

/**
 * What a signer who signed is told about their own copy. Renders nothing for
 * `none`, so a signer who did not sign never sees a copy control. Every claim
 * about email is gated on a fact the server reported, not on what was intended.
 */
export function SignedCopy({
  submissionExternalId,
  slug,
  copy,
  signerEmail,
  senderName,
  senderEmail,
  documentName,
  timeZone,
  onCodeRequired,
}: {
  submissionExternalId: string;
  slug: string;
  copy: SignedCopyInfo;
  signerEmail: string;
  senderName: string | undefined;
  senderEmail: string | null | undefined;
  documentName: string;
  timeZone: string;
  /** The server wants a code first; the page refetches so the code screen shows. */
  onCodeRequired?: () => void;
}) {
  const download = useDownloadSignedCopy(submissionExternalId, slug);
  const [failure, setFailure] = useState<string | null>(null);

  // The polite region is always mounted, in every state, so the copy arriving
  // after the refetch is announced. A failure stays outside it: it is an alert
  // of its own and would be read twice inside a polite region.
  const until = copy.until ? formatCopyUntil(copy.until, timeZone) : '';

  // The click handler navigates after an await, never window.open: a popup
  // opened after an await is blocked by Safari.
  const handleDownload = async () => {
    if (download.isPending) return;
    setFailure(null);
    try {
      const { downloadUrl } = await download.mutateAsync();
      window.location.assign(downloadUrl);
    } catch (error) {
      if (isCodeRequiredError(error) && onCodeRequired) {
        onCodeRequired();
        return;
      }
      setFailure(failureMessage(error, 'We could not prepare your copy. Try again.'));
    }
  };

  let content: ReactNode = null;
  if (copy.state === 'pending') {
    content = (
      <div className="mt-4 space-y-1">
        <p>When the signed document is ready, you can download your copy from this link.</p>
        {copy.willEmail && <p>We will email you too.</p>}
      </div>
    );
  } else if (copy.state === 'expired') {
    content = (
      <p className="mt-4">
        This link no longer downloads the document.{' '}
        Ask {senderName ?? 'the sender'} for a copy
        <AddressTail email={senderEmail} documentName={documentName} />
      </p>
    );
  } else if (copy.state === 'available') {
    content = (
      <div className="mt-4 space-y-2">
        {/* aria-disabled, not disabled: a disabled button drops focus mid-press. */}
        <Button
          type="button"
          size="lg"
          aria-disabled={download.isPending}
          onClick={() => void handleDownload()}
        >
          <Download aria-hidden="true" />
          {download.isPending ? 'Preparing your copy...' : 'Download Your Copy'}
        </Button>
        {/* iPhone Safari shows a PDF even when it is sent as a download. */}
        <p>If it opens instead of saving, use Share, then Save to Files.</p>
        {until && <p>This link works until {until}.</p>}
        {copy.emailed && <p>We also emailed this link to {signerEmail}.</p>}
      </div>
    );
  }

  return (
    <div className="text-sm text-content-secondary">
      <div role="status">{content}</div>
      {failure && (
        <p role="alert" className="mt-2 text-status-danger">
          {failure}
        </p>
      )}
    </div>
  );
}
