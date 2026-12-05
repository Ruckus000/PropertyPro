'use client';

/**
 * Three readings of one set, one at a time.
 *
 * The old screen was a tab strip holding ONE real tab plus a `<Link>` styled to
 * look like a second, above a four-column table with no signer information and
 * no actions at all — every verb (who is holding this up, copy a link, send a
 * reminder, download the signed PDF) lived a navigation away on the detail
 * page. Per the design prototype (`pp-esign.js`), what upstream splits over six
 * routes is one question asked from three ends:
 *
 *   Requests    — what did we send, and where has it got to
 *   Waiting on  — who is holding something up, and what can I do about it now
 *   Templates   — what can we send again
 *
 * Rewritten in place rather than renamed: this path is listed in
 * `scripts/verify-page-header-usage.ts`, whose guard exits 2 — "could not
 * check" — when a listed file goes missing, which reads as broken tooling
 * rather than a failed check.
 */

import { useCallback, useMemo } from 'react';
import Link from 'next/link';
import { FileSignature, Plus } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PageHeader } from '@/components/shared/page-header';
import { useEsignSubmissions } from '@/hooks/use-esign-submissions';
import { useUrlView } from '@/hooks/use-url-view';
import { mostUrgentRequest, outstandingSigners } from '@/lib/esign/submission-status';
import { AwaitingYouPanel, awaitingViewer } from './awaiting-you-panel';
import { RequestsView } from './requests-view';
import { TemplatesView, type StarterFormListItem } from './templates-view';
import { UrgentRequestStrip } from './urgent-request-strip';
import { WaitingView } from './waiting-view';
import { PlanLostBanner } from './request/plan-lost-banner';

type EsignView = 'requests' | 'waiting' | 'templates';

// The same underline tabs the Community Board uses (components/board/board-chrome.tsx):
// the selected tab is marked by an ink underline and heavier text, not a fill.
const TABS_LIST =
  'h-auto w-full justify-start gap-1 rounded-none border-b border-edge-strong bg-transparent p-0 text-content-tertiary';
const TAB_TRIGGER =
  'min-h-11 rounded-none border-b-2 border-transparent px-3 py-2 text-content-tertiary hover:text-content md:min-h-0 data-[state=active]:border-content data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:text-content data-[state=active]:shadow-none';

const VIEWS: ReadonlyArray<{ value: EsignView; label: string }> = [
  { value: 'requests', label: 'Requests' },
  { value: 'waiting', label: 'Waiting on' },
  { value: 'templates', label: 'Templates' },
];

/**
 * Anything unknown is Requests — including `documents`, which is what the old
 * single tab was called, so an old link lands somewhere sensible.
 */
function coerceEsignView(value: string | null): EsignView {
  switch (value) {
    case 'waiting':
    case 'templates':
      return value;
    default:
      return 'requests';
  }
}

/** Without E-Sign on the plan there is nothing to template, so that view is not offered. */
function coerceReadOnlyView(value: EsignView): EsignView {
  return value === 'templates' ? 'requests' : value;
}

export interface EsignPageShellProps {
  communityId: number;
  viewerUserId: string;
  viewerEmail: string | null;
  /**
   * False once the plan lost E-Sign but requests are still out: the page reads,
   * and offers no way to send or to make a template.
   */
  canManage?: boolean;
  /** The starter forms this community can send (server-computed: the attorney gate reads a hash). */
  starterForms?: StarterFormListItem[];
}

export function EsignPageShell({
  communityId,
  viewerUserId,
  viewerEmail,
  canManage = true,
  starterForms = [],
}: EsignPageShellProps) {
  const { view: urlView, setView } = useUrlView<EsignView>('view', coerceEsignView);
  const view = canManage ? urlView : coerceReadOnlyView(urlView);

  // One query for both Requests and Waiting on — the same key, so React Query
  // serves them from one cache entry and a reminder invalidates both at once.
  const submissionsQuery = useEsignSubmissions(communityId);
  const requests = useMemo(() => submissionsQuery.data ?? [], [submissionsQuery.data]);
  const now = new Date();

  const owed = outstandingSigners(requests, now).length;
  const urgent = mostUrgentRequest(requests, now);
  const awaitingYou = awaitingViewer(requests, viewerUserId, viewerEmail);

  // Suppress the urgent strip when the panel above already names that request.
  // For a manager chasing their own signature — the likeliest case — the two
  // would otherwise print the same title twice, one directly above the other.
  const urgentIsAlreadyShown =
    urgent !== null && awaitingYou.some(({ request }) => request.id === urgent.id);

  const onRetry = useCallback(() => {
    void submissionsQuery.refetch();
  }, [submissionsQuery]);

  const primaryAction = !canManage ? undefined : view === 'templates' ? (
      <Button asChild>
        <Link href={`/esign/templates/new?communityId=${communityId}`}>
          <Plus aria-hidden="true" className="size-4" />
          New Template
        </Link>
      </Button>
    ) : (
      <Button asChild>
        <Link href={`/esign/submissions/new?communityId=${communityId}`}>
          <Plus aria-hidden="true" className="size-4" />
          Send Document
        </Link>
      </Button>
    );

  const tabs = (
    <TabsList aria-label="View" className={TABS_LIST}>
      {VIEWS.filter((option) => canManage || option.value !== 'templates').map((option) => (
        <TabsTrigger key={option.value} value={option.value} className={TAB_TRIGGER}>
          {option.label}
          {option.value === 'waiting' && owed > 0 ? (
            <>
              {' '}
              <span
                role="img"
                aria-label={owed === 1 ? '1 person to sign' : `${owed} people to sign`}
                className="rounded-full bg-status-warning-subtle px-1.5 text-xs font-semibold text-status-warning"
              >
                {owed}
              </span>
            </>
          ) : null}
        </TabsTrigger>
      ))}
    </TabsList>
  );

  // No `about` sentence: describeAccess is not checked against this page's
  // admin-only gate, and the owner approves the description wording.
  return (
    <Tabs value={view} onValueChange={setView}>
      <PageLayout
        template="list"
        records="table"
        banner={canManage ? undefined : <PlanLostBanner />}
        header={<PageHeader title="E-Sign" icon={<FileSignature />} actions={primaryAction} />}
        tabs={tabs}
      >
        {/* Only the selected panel mounts its body. The others stay as empty hidden
            panels, so every tab has something to point at. */}
        <TabsContent value="requests" className="mt-0">
          <div className="flex flex-col gap-5">
            <AwaitingYouPanel
              communityId={communityId}
              requests={requests}
              now={now}
              viewerUserId={viewerUserId}
              viewerEmail={viewerEmail}
            />

            {urgent && !urgentIsAlreadyShown ? (
              <UrgentRequestStrip communityId={communityId} request={urgent} now={now} />
            ) : null}

            <RequestsView
              communityId={communityId}
              requests={requests}
              now={now}
              isLoading={submissionsQuery.isLoading}
              isError={submissionsQuery.isError}
              onRetry={onRetry}
              canManage={canManage}
            />
          </div>
        </TabsContent>

        <TabsContent value="waiting" className="mt-0">
          <WaitingView
            communityId={communityId}
            requests={requests}
            now={now}
            isLoading={submissionsQuery.isLoading}
            isError={submissionsQuery.isError}
            onRetry={onRetry}
            canManage={canManage}
          />
        </TabsContent>

        {canManage ? (
          <TabsContent value="templates" className="mt-0">
            <TemplatesView communityId={communityId} starterForms={starterForms} />
          </TabsContent>
        ) : null}
      </PageLayout>
    </Tabs>
  );
}
