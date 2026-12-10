'use client';

import { Section, SectionError, SectionHeader } from '@propertypro/ui/components/shared/section';
import { StatusGlyph, type StatusGlyphKind } from '@propertypro/ui/components/shared/status-glyph';
import { Skeleton } from '@/components/ui/skeleton';
import { useMyJoinRequests, type MyJoinRequest } from '@/hooks/use-join-requests';
import { formatShortDate } from '@/lib/utils/format-date';

/** Join-request status → glyph and word. An unknown status shows its raw word. */
const STATUS_DISPLAY: Record<string, { kind: StatusGlyphKind; label: string }> = {
  pending: { kind: 'in-progress', label: 'Waiting for review' },
  approved: { kind: 'done', label: 'Approved' },
  denied: { kind: 'attention', label: 'Not approved' },
};

function statusDisplay(status: string): { kind: StatusGlyphKind; label: string } {
  return STATUS_DISPLAY[status] ?? { kind: 'not-started', label: status };
}

function RequestRow({ request }: { request: MyJoinRequest }) {
  const display = statusDisplay(request.status);
  const role = request.residentType === 'owner' ? 'Owner' : 'Tenant';
  return (
    <li className="border-b border-edge px-4 py-3 last:border-b-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <p className="text-base font-medium text-content">{request.communityName ?? 'A community'}</p>
          <p className="text-sm text-content-secondary">
            {request.unitIdentifier} · {role} · Sent {formatShortDate(request.createdAt)}
          </p>
        </div>
        <StatusGlyph kind={display.kind} label={display.label} />
      </div>
      {request.reviewNotes ? (
        <p className="mt-2 text-sm text-content">
          <span className="font-medium">Note from the manager:</span> {request.reviewNotes}
        </p>
      ) : null}
    </li>
  );
}

/**
 * The signed-in user's own join requests, with status and the reviewer's note,
 * so a requester can see where a request stands without waiting for a
 * notification. Draws nothing when they have sent none: the page's primary
 * content is the community search above it.
 */
export function MyJoinRequests() {
  const { data, isLoading, isError, refetch } = useMyJoinRequests();

  if (isLoading) {
    return (
      <Section aria-label="Your requests">
        <div className="space-y-2 px-4 py-3">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-12 w-full" />
        </div>
      </Section>
    );
  }

  if (isError) {
    return (
      <Section aria-labelledby="my-join-requests-heading">
        <SectionHeader id="my-join-requests-heading" title="Your requests" />
        <SectionError message="We couldn't load your requests." onRetry={() => void refetch()} />
      </Section>
    );
  }

  if (!data || data.length === 0) return null;

  return (
    <Section aria-labelledby="my-join-requests-heading">
      <SectionHeader id="my-join-requests-heading" title="Your requests" />
      <ul>
        {data.map((request) => (
          <RequestRow key={request.id} request={request} />
        ))}
      </ul>
    </Section>
  );
}
