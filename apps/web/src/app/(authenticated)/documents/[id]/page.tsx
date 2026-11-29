// breadcrumbs:exempt — redirect-only page
// page-template:exempt — redirect-only via redirectIntoCommunity; renders no UI
import { notFound } from 'next/navigation';
import { requirePageAuthenticatedUserId as requireAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { getOptionalPageCommunityId } from '@/lib/request/page-community-context';
import { resolveDocumentCommunity } from '@/lib/documents/resolve-document-community';
import { redirectIntoCommunity } from '@/lib/communities/redirect-into-community';
import { getPageSupportScope } from '@/lib/support/support-scope';

interface PageProps {
  params: Promise<{ id: string }>;
}

/**
 * `/documents/<id>` → `/communities/<cid>/documents?doc=<id>`, which opens the
 * document in the library's inspector.
 *
 * Emails, notifications, search and the PM activity feed all link here. The
 * request's community (from `?communityId=` or the host, as middleware
 * resolved it) is tried first, then the caller's other communities; a
 * document the caller may not open 404s exactly like a missing one.
 */
export default async function DocumentRedirectPage({ params }: PageProps) {
  const { id } = await params;

  const documentId = Number(id);
  if (!Number.isInteger(documentId) || documentId <= 0) {
    notFound();
  }

  const userId = await requireAuthenticatedUserId();
  const requestCommunityId = await getOptionalPageCommunityId();
  const match = await resolveDocumentCommunity({
    userId,
    documentId,
    preferredCommunityId: requestCommunityId,
    supportScope: await getPageSupportScope(),
  });

  if (match === null) {
    notFound();
  }

  return redirectIntoCommunity(
    match,
    `/communities/${match.communityId}/documents?doc=${documentId}`,
    requestCommunityId,
  );
}
