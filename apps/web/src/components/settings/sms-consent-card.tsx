'use client';

/**
 * SMS consent — the settings-page home for `SmsConsentForm`.
 *
 * ── Why this wrapper exists ──
 *
 * `sms-consent-form.tsx` was written, tested, and then **imported by nothing**.
 * The consequence was quiet but total: `notification_preferences.sms_enabled`
 * defaults to `false` and only the consent flow sets it, so with no reachable
 * consent UI no resident could ever opt in, and the SMS channel could never
 * have delivered a message to anyone. A dead component is not a cosmetic gap
 * when it is the only door into a feature.
 *
 * The form needs four pieces of state that live in two different places (the
 * user's phone on `users`, the consent flags on `notification_preferences`).
 * This wrapper is where those meet — the form itself stays a pure controlled
 * component.
 *
 * See docs/audits/2026-08-09-legal-risk-audit.md F-10.
 */
import { SectionError } from '@propertypro/ui/components/shared/section';
import { Skeleton } from '@/components/ui/skeleton';
import { useNotificationPreferences } from '@/hooks/use-notification-preferences';
import { SmsConsentForm } from '@/components/settings/sms-consent-form';

export interface SmsConsentCardProps {
  communityId: number;
  /** From the `users` row — resolved server-side, since it is not tenant data. */
  currentPhone: string | null;
  phoneVerified: boolean;
}

export function SmsConsentCard({
  communityId,
  currentPhone,
  phoneVerified,
}: SmsConsentCardProps) {
  const { data, isLoading, isError, refetch } = useNotificationPreferences(communityId);

  // No half-populated form. Showing "SMS: off" while the real value is still
  // loading, or after the read failed, would invite a resident to toggle it and
  // race the fetch (or record a consent against a state never seen).
  if (isError && !data) {
    return (
      <SectionError
        message="We couldn't load your text alert settings."
        onRetry={() => void refetch()}
      />
    );
  }
  // Neither loading nor failed, and nothing to show (a disabled query): draw nothing.
  if (!isLoading && !data) return null;
  if (isLoading || !data) {
    return (
      <div role="status" className="px-4 py-3">
        <span className="sr-only">Loading text alert settings…</span>
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }

  return (
    <SmsConsentForm
      communityId={communityId}
      currentPhone={currentPhone}
      phoneVerified={phoneVerified}
      smsEnabled={data.smsEnabled ?? false}
      smsConsentGivenAt={data.smsConsentGivenAt ?? null}
      // The form owns the mutation; this refetch keeps the card's own copy of
      // the flags honest afterwards, so a second toggle starts from the truth.
      onConsentChange={() => {
        void refetch();
      }}
    />
  );
}
