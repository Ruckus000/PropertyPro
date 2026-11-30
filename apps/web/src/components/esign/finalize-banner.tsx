'use client';

/**
 * Shown on a request whose signatures are in but whose signed document is not:
 * says why in one sentence and offers the one thing a manager can do about it.
 */
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { AlertBanner } from '@/components/shared/alert-banner';
import { Button } from '@/components/ui/button';
import { failureMessage } from '@/lib/api/failure-message';
import { useFinalizeEsignSubmission } from '@/hooks/use-esign-submissions';

export interface FinalizeBannerProps {
  communityId: number;
  submissionId: number;
  reason: string;
}

export function FinalizeBanner({ communityId, submissionId, reason }: FinalizeBannerProps) {
  const finalize = useFinalizeEsignSubmission(communityId);

  const run = () =>
    finalize.mutate(submissionId, {
      // The request can answer 200 and still not be done, so only "completed" is good news.
      onSuccess: (result) =>
        result?.status === 'completed'
          ? toast.success('The signed document is ready.')
          : toast.error(
              "We couldn't finish the document yet. Their signatures are still saved. Please try again in a moment.",
            ),
      onError: (err) =>
        toast.error(
          failureMessage(err, "We couldn't finish the document. Please try again in a moment."),
        ),
    });

  return (
    <AlertBanner
      status="warning"
      title="This request needs finishing"
      description={reason}
      actionPlacement="below"
      action={
        <Button type="button" onClick={run} disabled={finalize.isPending}>
          {finalize.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
          Finish the document
        </Button>
      }
    />
  );
}
