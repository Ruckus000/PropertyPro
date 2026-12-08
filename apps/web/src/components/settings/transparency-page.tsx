import * as React from 'react';
import { Eye } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { PageHeader } from '@/components/shared/page-header';
import { SettingsMenu } from '@/components/settings/settings-menu';
import { TransparencyToggle } from '@/components/transparency/transparency-toggle';
import type { SettingsMenuGroup } from '@/lib/settings/settings-menu';

/**
 * Transparency settings, on the settings template.
 *
 * Without a community the frame has no menu and says what is missing. The menu
 * marks Transparency current only when it lists it: it is offered to people with
 * `settings:write`, and an owner who arrives by URL still sees the page.
 */
export interface TransparencyPageProps {
  /** Absent when there is no community to build the Settings menu from. */
  menu?: SettingsMenuGroup[];
  communityId?: number;
  subdomain?: string;
}

export function TransparencyPage({ menu, communityId, subdomain }: TransparencyPageProps) {
  const listed = menu?.some((group) => group.items.some((item) => item.id === 'transparency')) ?? false;
  return (
    <PageLayout
      template="settings"
      header={
        <PageHeader
          title="Transparency"
          description="Choose whether the public transparency page is on."
          icon={<Eye aria-hidden="true" />}
        />
      }
      menu={menu ? <SettingsMenu groups={menu} current={listed ? 'transparency' : undefined} /> : undefined}
    >
      {communityId === undefined || subdomain === undefined ? (
        <p className="text-sm text-content-secondary">
          Provide a communityId to edit transparency settings.
        </p>
      ) : (
        <TransparencyToggle communityId={communityId} subdomain={subdomain} />
      )}
    </PageLayout>
  );
}
