import * as React from 'react';
import { Download } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import {
  Section,
  SectionFooter,
  SectionHeader,
} from '@propertypro/ui/components/shared/section';
import { PageHeader } from '@/components/shared/page-header';
import { SettingsMenu } from '@/components/settings/settings-menu';
import { ExportButton } from '@/components/settings/export-button';
import { ExportJobCard } from '@/components/settings/export-job-card';
import type { SettingsMenuGroup } from '@/lib/settings/settings-menu';

/**
 * P4-64: Community data export, on the settings template.
 *
 * A server component: the two sections' controls are client files. Three
 * states share one frame:
 *  - no community on the visit: no menu, a sentence naming what is missing;
 *  - a member who may not export: the menu (without an Export item, so nothing
 *    is marked current) and a sentence saying who can;
 *  - everyone else: the two exports.
 */
export interface ExportPageProps {
  /** Absent when there is no community to build the Settings menu from. */
  menu?: SettingsMenuGroup[];
  /** Absent when the visit carries no community. */
  communityId?: number;
  /** Mirrors the page's gate; the routes remain the enforcement point. */
  canExport?: boolean;
}

export function ExportPage({ menu, communityId, canExport = false }: ExportPageProps) {
  return (
    <PageLayout
      template="settings"
      header={
        <PageHeader
          title="Data export"
          description="Download your community's records at any time, including after a subscription ends."
          icon={<Download aria-hidden="true" />}
        />
      }
      menu={menu ? <SettingsMenu groups={menu} current={canExport ? 'export' : undefined} /> : undefined}
    >
      {communityId === undefined ? (
        <p className="text-sm text-content-secondary">
          Provide a <code>communityId</code> to export community data.
        </p>
      ) : !canExport ? (
        <p className="text-sm text-content-secondary">
          Exporting the community record set is available to property managers and
          board members. If you need a copy of your own records, ask your
          association&apos;s manager or a board member.
        </p>
      ) : (
        <>
          {/*
            Both are kept deliberately. The synchronous CSV export is the right tool
            for a small association that wants a spreadsheet now; the async job is
            the one that satisfies the Terms' full-records promise, because it
            includes the document FILES and does not truncate.
          */}
          <Section aria-labelledby="quick-csv-export">
            <SectionHeader
              id="quick-csv-export"
              title="Quick CSV export"
              description="A ZIP of spreadsheet files covering residents, documents, maintenance requests, and announcements. Downloads immediately. Record details only — it does not include the uploaded document files."
            />
            <SectionFooter>
              <ExportButton communityId={communityId} />
            </SectionFooter>
          </Section>

          <ExportJobCard communityId={communityId} />
        </>
      )}
    </PageLayout>
  );
}
