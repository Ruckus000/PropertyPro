'use client';

/**
 * The two author entry states on the page kit: the new-draft screen (which
 * creates a draft on mount and replaces the route with the editor) and the
 * plain message screen the route pages show for an invalid id.
 */
import Link from 'next/link';
import { FileText } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section } from '@propertypro/ui/components/shared/section';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { CreateAndRedirect } from '@/components/documents/author/create-and-redirect';

function AuthorHeader({ cancelHref }: { cancelHref?: string }) {
  return (
    <PageHeader
      title="Author document"
      icon={<FileText />}
      actions={
        cancelHref ? (
          <Button asChild variant="outline">
            <Link href={cancelHref}>Cancel</Link>
          </Button>
        ) : undefined
      }
    />
  );
}

export function AuthorMessagePage({ message }: { message: string }) {
  return (
    <PageLayout template="focus" header={<AuthorHeader />}>
      <Section>
        <p className="px-4 py-4 text-sm text-status-danger">{message}</p>
      </Section>
    </PageLayout>
  );
}

export function AuthorNewPage({
  communityId,
  sourceDocumentId,
}: {
  communityId: number;
  sourceDocumentId: number | null;
}) {
  return (
    <PageLayout
      template="focus"
      header={<AuthorHeader cancelHref={`/communities/${communityId}/documents`} />}
    >
      <Section>
        <CreateAndRedirect
          communityId={communityId}
          sourceDocumentId={sourceDocumentId}
          redirectTo={`/communities/${communityId}/documents/author/__DRAFT_ID__`}
        />
      </Section>
    </PageLayout>
  );
}
