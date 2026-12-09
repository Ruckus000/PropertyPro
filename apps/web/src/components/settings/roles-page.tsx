import * as React from 'react';
import { UsersRound } from 'lucide-react';
import type { CommunityType } from '@propertypro/shared';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { PageHeader } from '@/components/shared/page-header';
import { SettingsMenu } from '@/components/settings/settings-menu';
import { RolesAccessClient } from '@/components/settings/RolesAccessClient';
import type { SettingsMenuGroup } from '@/lib/settings/settings-menu';

/**
 * Roles & access on the settings template. A server component: the roster and
 * its actions are the client file's. The page gate (root manager only) stays
 * in the route.
 */
export interface RolesPageProps {
  menu: SettingsMenuGroup[];
  communityId: number;
  communityType: CommunityType;
  currentRootUserId: string;
  communityName?: string;
}

export function RolesPage({
  menu,
  communityId,
  communityType,
  currentRootUserId,
  communityName,
}: RolesPageProps) {
  return (
    <PageLayout
      template="settings"
      header={
        <PageHeader
          title="Roles & access"
          description="Promote or remove property managers, set board designations, and transfer the root manager role."
          icon={<UsersRound aria-hidden="true" />}
        />
      }
      menu={<SettingsMenu groups={menu} current="roles" />}
    >
      <RolesAccessClient
        communityId={communityId}
        communityType={communityType}
        currentRootUserId={currentRootUserId}
        communityName={communityName}
      />
    </PageLayout>
  );
}
