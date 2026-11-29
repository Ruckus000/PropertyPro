// page-template: delegated to apps/web/src/components/documents/author/author-pages.tsx
// breadcrumbs:exempt — redirect-only page
//
// This page creates a draft on mount and replaces the route with the draft
// editor. The breadcrumb is rendered by author-editor-client.tsx on the
// destination route.
import { requirePageAuthenticatedUserId as requireAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership as requireCommunityMembership } from '@/lib/request/page-community-context';
import { requirePermission } from '@/lib/db/access-control';
import { AuthorMessagePage, AuthorNewPage } from '@/components/documents/author/author-pages';

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ source?: string }>;
}

export default async function AuthorNewDocumentPage({ params, searchParams }: PageProps) {
  const [{ id }, { source }] = await Promise.all([params, searchParams]);
  const communityId = Number(id);
  if (!Number.isInteger(communityId) || communityId <= 0) {
    return <AuthorMessagePage message="Invalid community ID." />;
  }

  const userId = await requireAuthenticatedUserId();
  const membership = await requireCommunityMembership(communityId, userId);
  requirePermission(membership, 'documents', 'write');

  const sourceDocumentId =
    source != null && /^\d+$/.test(source) ? Number(source) : null;

  return <AuthorNewPage communityId={communityId} sourceDocumentId={sourceDocumentId} />;
}
