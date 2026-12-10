'use client';

import { useState } from 'react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import {
  CommunitySearch,
  type CommunitySearchResult,
} from '@/components/join-requests/community-search';
import { JoinRequestForm } from '@/components/join-requests/join-request-form';
import { MyJoinRequests } from '@/components/join-requests/my-join-requests';
import { AlertBanner } from '@/components/shared/alert-banner';
import { PageHeader } from '@/components/shared/page-header';

/**
 * Join a community, on the focus template: find a community, say which unit
 * you are in, then watch the request in "Your requests".
 */
export function JoinCommunityPage() {
  const [selected, setSelected] = useState<CommunitySearchResult | null>(null);
  const [submitted, setSubmitted] = useState(false);

  return (
    <PageLayout
      template="focus"
      banner={
        submitted ? (
          <AlertBanner
            status="success"
            role="status"
            title="Request submitted"
            description="You'll receive a notification when a community admin reviews your request."
          />
        ) : undefined
      }
      header={
        <PageHeader
          title="Join a community"
          description="Find your community and ask its manager to add you."
        />
      }
    >
      {submitted ? null : !selected ? (
        <CommunitySearch onSelect={(c) => setSelected(c)} />
      ) : (
        <JoinRequestForm
          communityId={selected.id}
          communityName={selected.name}
          communityType={selected.communityType}
          onDone={() => setSubmitted(true)}
          onBack={() => setSelected(null)}
        />
      )}

      <MyJoinRequests />
    </PageLayout>
  );
}
