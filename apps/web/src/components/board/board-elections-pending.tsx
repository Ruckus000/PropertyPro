'use client';

/**
 * Board > Elections while the community's attorney review is incomplete. This
 * is what every community sees on this tab until review is marked done, so it
 * sits in the same frame as the other tabs: a section that says why, and a way
 * back to the polls. The API gate (requireElectionsEnabled) is unchanged.
 */
import Link from 'next/link';
import { Section } from '@propertypro/ui/components/shared/section';
import { BoardFrame } from '@/components/board/board-chrome';
import { Button } from '@/components/ui/button';

export function BoardElectionsPending({ communityId }: { communityId: number }) {
  return (
    <BoardFrame
      records="cards"
      description="Statutory elections for your association."
      // The section below carries the reason; the frame's own note would say it twice.
      omitPendingNote
    >
      <Section>
        <div className="flex flex-col items-start gap-3 px-4 py-6">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-content">
              Attorney review required before elections
            </h2>
            <p className="text-sm text-content-secondary">
              Elections will appear after attorney review is complete. Polls and forum discussions are
              available now.
            </p>
          </div>
          <Button asChild>
            <Link href={`/communities/${communityId}/board/polls`}>Go to polls</Link>
          </Button>
        </div>
      </Section>
    </BoardFrame>
  );
}
