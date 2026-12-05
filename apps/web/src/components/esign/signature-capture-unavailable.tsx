'use client';

/**
 * Shown in place of the signature dialog when it could not be fetched. The
 * failed fetch is remembered, so only reloading brings the real one; the
 * signing page keeps the signer's answers across that.
 */
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { SignatureCaptureProps } from '@/components/esign/signature-capture';

export function SignatureCaptureUnavailable({ onCancel, onCloseAutoFocus }: SignatureCaptureProps) {
  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>We couldn&apos;t open the signature box</DialogTitle>
          <DialogDescription>
            Check your connection, then reload the page. Your answers are kept.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            Close this box
          </Button>
          <Button type="button" onClick={() => window.location.reload()}>
            Reload page
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
