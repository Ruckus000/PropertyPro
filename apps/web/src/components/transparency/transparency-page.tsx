'use client';

import { Badge } from '@propertypro/ui';
import { BareFrame } from '@/components/shared/bare-frame';
import type { TransparencyPageData } from '@/lib/services/transparency-service';
import { ScopeNotice } from './scope-notice';
import { DocumentChecklistSection } from './document-checklist-section';
import { MeetingNoticeTable } from './meeting-notice-table';
import { MinutesAvailabilityGrid } from './minutes-availability-grid';
import { PortalStatusSection } from './portal-status-section';
import { TransparencyFooter } from './transparency-footer';

interface Props {
  data: TransparencyPageData;
  /** The community's logo from its branding, when it has one. */
  logoUrl?: string | null;
}

function communityTypeLabel(value: string): string {
  if (value === 'condo_718') return 'Condo §718';
  if (value === 'hoa_720') return 'HOA §720';
  return 'Community';
}

export function TransparencyPage({ data, logoUrl }: Props) {
  const cityState = [data.community.city, data.community.state].filter(Boolean).join(', ');

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: `${data.community.name} Compliance Transparency`,
    description: 'Public transparency dashboard for document posting and meeting notice records.',
    isPartOf: {
      '@type': 'Organization',
      name: 'PropertyPro Florida',
      url: 'https://getpropertypro.com',
    },
  };

  return (
    <BareFrame name={data.community.name} logoUrl={logoUrl}>
      <div className="space-y-6">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
        />

        <header className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-3xl font-medium text-content sm:text-4xl">
              Compliance transparency
            </h1>
            <Badge variant="info" size="md">{communityTypeLabel(data.community.communityType)}</Badge>
          </div>
          <p className="text-sm text-content-secondary">
            {cityState || 'Florida'} community records published by association opt-in.
          </p>
        </header>

        <ScopeNotice />

        <DocumentChecklistSection groups={data.documents} />

        <MeetingNoticeTable meetings={data.meetingNotices.meetings} timezone={data.community.timezone} />

        <MinutesAvailabilityGrid
          months={data.minutesAvailability.months}
          monthsWithMinutes={data.minutesAvailability.monthsWithMinutes}
        />

        <PortalStatusSection
          passwordProtected={data.portalStatus.passwordProtected}
          individualCredentials={data.portalStatus.individualCredentials}
        />

        <div className="hidden border-t border-edge-strong pt-3 print:block">
          <p className="text-sm font-semibold text-content">Printed from PropertyPro Transparency Page</p>
          <p className="text-xs text-content-secondary">Printed at {new Date().toLocaleString('en-US')}</p>
        </div>

        <TransparencyFooter
          communityType={communityTypeLabel(data.community.communityType)}
          generatedAt={data.metadata.generatedAt}
        />
      </div>
    </BareFrame>
  );
}
