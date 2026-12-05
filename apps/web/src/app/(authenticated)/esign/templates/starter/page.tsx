// breadcrumbs:exempt — redirect-only page
/**
 * The "Starter forms" crumb on a starter form's page links here. There is no
 * page of starter forms of its own: they are listed on the Templates view.
 *
 * Route: /esign/templates/starter?communityId=X  →  /esign?view=templates&communityId=X
 */
import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { resolvePageCommunityContext } from '@/lib/tenant/resolve-community-context';
import { toUrlSearchParams } from '@/lib/tenant/community-resolution';

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function EsignStarterFormsPage({ searchParams }: PageProps) {
  const [resolvedSearchParams, requestHeaders] = await Promise.all([searchParams, headers()]);
  const context = resolvePageCommunityContext({
    searchParams: toUrlSearchParams(resolvedSearchParams),
    headers: requestHeaders,
  });
  if (!context.communityId) {
    redirect('/dashboard?reason=invalid-selection');
  }
  redirect(`/esign?view=templates&communityId=${context.communityId}`);
}
