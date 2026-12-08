// page-template: delegated to apps/web/src/components/settings/account-page.tsx
export const dynamic = 'force-dynamic';

/**
 * Account Settings page (E-02).
 *
 * Server component that authenticates the user and passes current
 * profile data to the page. The page itself is user-level and needs no
 * community; when the visit carries one, the Settings menu is drawn beside it.
 */
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { users } from '@propertypro/db';
import { eq } from '@propertypro/db/filters';
// AUTHZ: E-02: Account settings page — reads user row (no community_id on users table)
import { createUnscopedClient } from '@propertypro/db/unsafe';
import { requirePageAuthenticatedUser as requireAuthenticatedUser } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership as requireCommunityMembership } from '@/lib/request/page-community-context';
import { resolvePageCommunityContext } from '@/lib/tenant/resolve-community-context';
import { toUrlSearchParams } from '@/lib/tenant/community-resolution';
import { ForbiddenError } from '@/lib/api/errors';
import { settingsMenuFor } from '@/lib/settings/settings-menu';
import { AccountPage } from '@/components/settings/account-page';

export default async function AccountSettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [resolvedSearchParams, requestHeaders] = await Promise.all([searchParams, headers()]);

  let user;
  try {
    user = await requireAuthenticatedUser();
  } catch {
    redirect('/auth/login');
  }

  // No redirect without a community: this page needs none. With one, the menu
  // is drawn; without, the frame has no menu.
  const context = resolvePageCommunityContext({
    searchParams: toUrlSearchParams(resolvedSearchParams),
    headers: requestHeaders,
  });
  // A community the person has left, one that was deleted, or one from another
  // subdomain is not a reason to lose the page that holds Delete account: draw
  // it without the menu. Only the membership refusal is caught; anything else
  // (including Next's redirect/notFound control flow) still propagates.
  let membership = null;
  if (context.communityId) {
    try {
      membership = await requireCommunityMembership(context.communityId, user.id);
    } catch (error) {
      if (!(error instanceof ForbiddenError)) throw error;
    }
  }

  // Fetch phone from the users table (not available in Supabase auth metadata)
  const db = createUnscopedClient();
  const rows = await db
    .select({ phone: users.phone, fullName: users.fullName })
    .from(users)
    .where(eq(users.id, user.id))
    .limit(1);

  const dbUser = rows[0];

  return (
    <AccountPage
      menu={membership ? settingsMenuFor(membership) : undefined}
      userId={user.id}
      email={user.email ?? ''}
      fullName={dbUser?.fullName ?? (user.user_metadata?.full_name as string) ?? ''}
      phone={dbUser?.phone ?? ''}
    />
  );
}
