import * as React from 'react';
import { UserRound } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { PageHeader } from '@/components/shared/page-header';
import { SettingsMenu } from '@/components/settings/settings-menu';
import { AccountSettingsClient } from '@/components/settings/account-settings-client';
import type { SettingsMenuGroup } from '@/lib/settings/settings-menu';

/**
 * The Account page on the settings template. A person's own name, phone number
 * and password need no community, so `menu` is absent when the visit carries
 * none and the page draws as one column. A server component: the forms are the
 * client file's.
 */
export interface AccountPageProps {
  /** Absent when there is no community to build the Settings menu from. */
  menu?: SettingsMenuGroup[];
  userId: string;
  email: string;
  fullName: string;
  phone: string;
}

export function AccountPage({ menu, userId, email, fullName, phone }: AccountPageProps) {
  return (
    <PageLayout
      template="settings"
      header={
        <PageHeader
          title="Account"
          description="Your name, phone number, password and account."
          icon={<UserRound aria-hidden="true" />}
        />
      }
      menu={menu ? <SettingsMenu groups={menu} current="account" /> : undefined}
    >
      <AccountSettingsClient userId={userId} email={email} fullName={fullName} phone={phone} />
    </PageLayout>
  );
}
