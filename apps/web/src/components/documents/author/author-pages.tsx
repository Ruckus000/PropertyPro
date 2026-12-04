'use client';

/**
 * The two author entry states on the page kit: the new-draft screen (which
 * creates a draft on mount and replaces the route with the editor) and the
 * plain message screen the route pages show for an invalid id.
 */
import { FileText } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section } from '@propertypro/ui/components/shared/section';
import { PageHeader } from '@/components/shared/page-header';
import { CreateAndRedirect } from '@/components/documents/author/create-and-redirect';

function AuthorHeader({ title }: { title: string }) {
  return <PageHeader title={title} icon={<FileText />} />;
}

export function AuthorMessagePage({
  message,
  title = 'Author document',
}: {
  message: string;
  title?: string;
}) {
  return (
    <PageLayout template="focus" header={<AuthorHeader title={title} />}>
      <Section>
        <p className="px-4 py-4 text-sm text-status-danger">{message}</p>
      </Section>
    </PageLayout>
  );
}

export function AuthorNewPage({
  communityId,
  sourceDocumentId = null,
  targetMeetingId,
  title = 'Author document',
}: {
  communityId: number;
  sourceDocumentId?: number | null;
  targetMeetingId?: number;
  title?: string;
}) {
  return (
    <PageLayout template="focus" header={<AuthorHeader title={title} />}>
      <Section bare>
        <CreateAndRedirect
          communityId={communityId}
          sourceDocumentId={sourceDocumentId}
          targetMeetingId={targetMeetingId}
          redirectTo={`/communities/${communityId}/documents/author/__DRAFT_ID__`}
        />
      </Section>
    </PageLayout>
  );
}
