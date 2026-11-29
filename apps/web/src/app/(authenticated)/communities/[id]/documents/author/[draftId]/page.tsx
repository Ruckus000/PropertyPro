// page-template: delegated to apps/web/src/components/documents/author/author-editor-client.tsx, apps/web/src/components/documents/author/author-pages.tsx
// breadcrumbs:exempt — delegated to apps/web/src/components/documents/author/author-editor-client.tsx
//
// The breadcrumb is rendered inside AuthorEditorClient via PageHeader so the
// "Saved · 12:04 pm" autosave affordance and the dynamic title can update
// from the editor's own state.
import { requirePageAuthenticatedUserId as requireAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership as requireCommunityMembership } from '@/lib/request/page-community-context';
import { requirePermission } from '@/lib/db/access-control';
import { AuthorEditorClient } from '@/components/documents/author/author-editor-client';
import { AuthorMessagePage } from '@/components/documents/author/author-pages';

interface PageProps {
  params: Promise<{ id: string; draftId: string }>;
}

export default async function AuthorDocumentEditorPage({ params }: PageProps) {
  const { id, draftId: rawDraftId } = await params;
  const communityId = Number(id);
  const draftId = Number(rawDraftId);
  if (!Number.isInteger(communityId) || communityId <= 0) {
    return <AuthorMessagePage message="Invalid community ID." />;
  }
  if (!Number.isInteger(draftId) || draftId <= 0) {
    return <AuthorMessagePage message="Invalid draft ID." />;
  }

  const userId = await requireAuthenticatedUserId();
  const membership = await requireCommunityMembership(communityId, userId);
  requirePermission(membership, 'documents', 'write');

  return (
    <AuthorEditorClient
      communityId={communityId}
      draftId={draftId}
      currentUserId={userId}
      parentLabel="Documents"
      parentHref={`/communities/${communityId}/documents`}
    />
  );
}
