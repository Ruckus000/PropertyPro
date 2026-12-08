'use client';

import dynamic from 'next/dynamic';
import { SectionGroup } from '@propertypro/ui/components/shared/section';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * The Settings sections that only some viewers see, each fetched as a chunk of
 * its own.
 *
 * `/settings` sits close to its JS budget (scripts/perf-check.ts), and a
 * resident has no use for the manager sections' code, or an apartment tenant
 * for the owner's notice consent. `next/dynamic` splits a client component out
 * only when it is called from a CLIENT module: called from the server page it
 * splits nothing (see community-profile-card-lazy.tsx, which measured it). So
 * every call lives in this one file, and the page imports these.
 *
 * `ssr: false`: each of these reads its data in the browser, so on the server
 * it could only render its own loading state. The section's heading (and, for a
 * group, its title) is drawn by the page and stays put; what stands in here is
 * only the rows' place, announced once, so the swap moves nothing.
 */

function RowsPlaceholder({ label, height = 'h-12' }: { label: string; height?: string }) {
  return (
    <div role="status" className="px-4 py-3">
      <span className="sr-only">{label}</span>
      <Skeleton className={`${height} w-full`} />
    </div>
  );
}

export const LazySnowbirdDigestCard = dynamic(
  () => import('@/components/settings/snowbird-digest-card').then((mod) => mod.SnowbirdDigestCard),
  {
    ssr: false,
    loading: () => (
      <SectionGroup title="Community digest">
        <RowsPlaceholder label="Loading community digest…" />
      </SectionGroup>
    ),
  },
);

export const LazyNoticeConsentCard = dynamic(
  () => import('@/components/settings/notice-consent-card').then((mod) => mod.NoticeConsentCard),
  {
    ssr: false,
    loading: () => (
      <SectionGroup title="Official notices by email">
        <RowsPlaceholder label="Loading notice consent…" height="h-16" />
      </SectionGroup>
    ),
  },
);

export const LazySmsConsentCard = dynamic(
  () => import('@/components/settings/sms-consent-card').then((mod) => mod.SmsConsentCard),
  {
    ssr: false,
    loading: () => <RowsPlaceholder label="Loading text alert settings…" height="h-16" />,
  },
);

export const LazyEmailFooterCard = dynamic(
  () => import('@/components/settings/email-footer-card').then((mod) => mod.EmailFooterCard),
  {
    ssr: false,
    loading: () => <RowsPlaceholder label="Loading email footer…" height="h-24" />,
  },
);

export const LazyAccessSettingsCard = dynamic(
  () => import('@/components/settings/access-settings-card').then((mod) => mod.AccessSettingsCard),
  {
    ssr: false,
    loading: () => <RowsPlaceholder label="Loading tenant access…" />,
  },
);

export const LazySupportAccessSettings = dynamic(
  () => import('@/components/settings/SupportAccessSettings').then((mod) => mod.SupportAccessSettings),
  {
    ssr: false,
    loading: () => <RowsPlaceholder label="Loading support access…" />,
  },
);
