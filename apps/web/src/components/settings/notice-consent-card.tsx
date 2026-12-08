'use client';

/**
 * Electronic-notice consent (§718.112(2)(d), §720.303) — unit owners only.
 *
 * Recording consent changes nothing about delivery yet, and the card says so,
 * so an owner does not stop checking their mailbox on the strength of it.
 */
import * as React from 'react';
import { MailCheck } from 'lucide-react';
import { NOTICE_CONSENT_RECORD_ONLY_NOTE, noticeConsentText } from '@propertypro/shared';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  SectionError,
  SectionFooter,
  SectionGroup,
} from '@propertypro/ui/components/shared/section';
import { useNoticeConsent, useSetNoticeConsent } from '@/hooks/use-notice-consent';

export interface Props {
  communityId: number;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

// The Notifications section's one filled button is "Save Preferences"; every action here is outline.
export function NoticeConsentCard({ communityId }: Props) {
  const { data, isLoading, isError, refetch } = useNoticeConsent(communityId);
  const setConsent = useSetNoticeConsent(communityId);

  const consentedWithStaleEmail = !!data?.consented && data.email !== data.currentEmail;

  return (
    <SectionGroup title="Official notices by email" description={NOTICE_CONSENT_RECORD_ONLY_NOTE}>
      {isLoading ? (
        <div className="px-4 py-3">
          <Skeleton className="h-16 w-full" />
        </div>
      ) : isError || !data || !data.currentEmail ? (
        <SectionError message="We couldn't load your consent." onRetry={() => void refetch()} />
      ) : data.consented ? (
        <>
          <div className="space-y-2 px-4 py-3">
            <p className="flex items-start gap-2 text-sm text-content">
              <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-status-success" aria-hidden="true" />
              <span>
                You consented on {data.givenAt ? formatDate(data.givenAt) : 'file'} to receive official notices
                by email at <span className="font-medium">{data.email}</span>.
              </span>
            </p>
            {consentedWithStaleEmail ? (
              <p className="text-sm text-content-secondary">
                Your sign-in email has changed since then. Consent again to cover {data.currentEmail}.
              </p>
            ) : null}
          </div>
          <SectionFooter note={<SaveErrorNote show={setConsent.isError} />}>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" size="sm" disabled={setConsent.isPending}>
                  Withdraw consent
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Withdraw consent?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Your association will have a record that you no longer consent to receive official notices
                    by email. You can consent again at any time.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Keep consent</AlertDialogCancel>
                  <AlertDialogAction onClick={() => setConsent.mutate(false)}>Withdraw consent</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
            {consentedWithStaleEmail ? (
              <Button variant="outline" size="sm" disabled={setConsent.isPending} onClick={() => setConsent.mutate(true)}>
                Consent for {data.currentEmail}
              </Button>
            ) : null}
          </SectionFooter>
        </>
      ) : (
        <>
          <p className="px-4 py-3 text-sm text-content-secondary">{noticeConsentText(data.currentEmail)}</p>
          <SectionFooter note={<SaveErrorNote show={setConsent.isError} />}>
            <Button variant="outline" size="sm" disabled={setConsent.isPending} onClick={() => setConsent.mutate(true)}>
              Give consent
            </Button>
          </SectionFooter>
        </>
      )}
    </SectionGroup>
  );
}

function SaveErrorNote({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <span className="text-status-danger" role="alert">
      We couldn&apos;t save that. Please try again.
    </span>
  );
}
