'use client';

/**
 * New ARC request on the page kit. The header has Cancel only; the form keeps
 * the one filled button (Submit request) in its footer bar.
 *
 * A resident with no unit sees the reason in the same frame instead of a form
 * that cannot succeed: the request has to be attached to a home they hold.
 */
import Link from 'next/link';
import { ClipboardCheck } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section, SectionFirstRun } from '@propertypro/ui/components/shared/section';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { ArcSubmissionForm } from './ArcSubmissionForm';

interface ArcNewRequestPageProps {
  communityId: number;
  /** The resident's own units, labelled. Empty renders the "not linked" state. */
  units: Array<{ id: number; label: string }>;
  defaultUnitId: number | null;
}

export function ArcNewRequestPage({ communityId, units, defaultUnitId }: ArcNewRequestPageProps) {
  const listHref = `/arc-requests?communityId=${communityId}`;

  return (
    <PageLayout
      template="form"
      header={
        <PageHeader
          title="New ARC Request"
          icon={<ClipboardCheck />}
          description="Submit exterior changes for architectural review before work begins."
          actions={
            <Button asChild variant="outline">
              <Link href={listHref}>Cancel</Link>
            </Button>
          }
        />
      }
    >
      <Section className="w-full max-w-2xl">
        {units.length === 0 ? (
          <SectionFirstRun
            title="Your account isn't linked to a unit yet"
            headingLevel={2}
            description="An architectural request has to be attached to a specific home, and your account isn't associated with one. Ask your property manager to link your unit, then come back — nothing you enter here would be lost, because the request cannot be created without it."
            action={
              <Button asChild variant="outline">
                <Link href={listHref}>Back to ARC requests</Link>
              </Button>
            }
          />
        ) : (
          <ArcSubmissionForm
            communityId={communityId}
            units={units}
            defaultUnitId={defaultUnitId}
          />
        )}
      </Section>
    </PageLayout>
  );
}
