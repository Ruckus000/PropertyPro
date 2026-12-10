'use client';

import { useEffect, useRef, useState } from 'react';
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
 *
 * The search stays mounted (hidden) while its details section is open, so Back
 * returns to the same query and results.
 */
export function JoinCommunityPage() {
  const [selected, setSelected] = useState<CommunitySearchResult | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const bannerRef = useRef<HTMLDivElement>(null);
  const cameBack = useRef(false);

  useEffect(() => {
    if (!selected && cameBack.current) {
      cameBack.current = false;
      searchRef.current?.focus();
    }
  }, [selected]);

  useEffect(() => {
    if (submitted) bannerRef.current?.focus();
  }, [submitted]);

  return (
    <PageLayout
      template="focus"
      banner={
        submitted ? (
          <div ref={bannerRef} tabIndex={-1}>
            <AlertBanner
              status="success"
              role="status"
              title="Request submitted"
              description="You'll receive a notification when a community admin reviews your request."
            />
          </div>
        ) : undefined
      }
      header={
        <PageHeader
          title="Join a community"
          description="Find your community and ask its manager to add you."
        />
      }
    >
      <div hidden={submitted || selected !== null}>
        <CommunitySearch onSelect={(c) => setSelected(c)} inputRef={searchRef} />
      </div>
      {!submitted && selected ? (
        <JoinRequestForm
          communityId={selected.id}
          communityName={selected.name}
          communityType={selected.communityType}
          onDone={() => setSubmitted(true)}
          onBack={() => {
            cameBack.current = true;
            setSelected(null);
          }}
        />
      ) : null}

      <MyJoinRequests />
    </PageLayout>
  );
}
