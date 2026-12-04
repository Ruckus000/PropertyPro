// page-template: delegated to apps/web/src/components/documents/author/author-pages.tsx
// breadcrumbs:exempt — redirect-only page
//
// Entry point #2: creates a draft seeded from the meeting (target_meeting_id
// + auto-titled) and replaces the route with the editor.
import { requirePageAuthenticatedUserId as requireAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership as requireCommunityMembership } from '@/lib/request/page-community-context';
import { requirePermission } from '@/lib/db/access-control';
import { AuthorMessagePage, AuthorNewPage } from '@/components/documents/author/author-pages';

interface PageProps {
  params: Promise<{ id: string; meetingId: string }>;
}

export default async function AuthorMeetingMinutesPage({ params }: PageProps) {
  const { id, meetingId: rawMeetingId } = await params;
  const communityId = Number(id);
  const meetingId = Number(rawMeetingId);
  if (!Number.isInteger(communityId) || communityId <= 0) {
    return <AuthorMessagePage title="Author minutes" message="Invalid community ID." />;
  }
  if (!Number.isInteger(meetingId) || meetingId <= 0) {
    return <AuthorMessagePage title="Author minutes" message="Invalid meeting ID." />;
  }

  const userId = await requireAuthenticatedUserId();
  const membership = await requireCommunityMembership(communityId, userId);
  requirePermission(membership, 'documents', 'write');

  return <AuthorNewPage title="Author minutes" communityId={communityId} targetMeetingId={meetingId} />;
}
