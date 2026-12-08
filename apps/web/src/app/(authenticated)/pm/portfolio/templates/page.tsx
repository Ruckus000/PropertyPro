// page-template: delegated to apps/web/src/components/pm/portfolio/PortfolioTemplatesManager.tsx
/**
 * PM Portfolio Templates — `/pm/portfolio/templates` (PT-PR6).
 *
 * A property manager's personal library of reusable site-branding templates.
 * Save a community's brand as a template, then bulk-apply it across the
 * communities you manage. Gated to the Operations Plus plan
 * (`hasSitePortfolioTemplates`); non-PMs are redirected away.
 */
import { redirect } from 'next/navigation';
import { requirePageAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { isPmAdminInAnyCommunity, listManagedCommunitiesForPm } from '@/lib/api/pm-communities';
import { userHasPortfolioTemplatesAccess } from '@/lib/services/site-portfolio-template-service';
import { PortfolioTemplatesManager } from '@/components/pm/portfolio/PortfolioTemplatesManager';
import { redirectIfSupportSession } from '@/lib/support/support-scope';

export default async function PortfolioTemplatesPage() {
  const userId = await requirePageAuthenticatedUserId();

  // Portfolio aggregate: spans every community the user manages, but a support
  // session is consented for ONE. Refused the same way as a non-PM (the
  // /api/v1/pm/* data behind it refuses too, in requirePmPortfolioAccess).
  await redirectIfSupportSession();

  if (!(await isPmAdminInAnyCommunity(userId))) {
    redirect('/dashboard');
  }

  const [hasAccess, managed] = await Promise.all([
    userHasPortfolioTemplatesAccess(userId),
    listManagedCommunitiesForPm(userId),
  ]);

  const communities = managed.map((c) => ({ communityId: c.communityId, name: c.communityName }));

  return <PortfolioTemplatesManager hasAccess={hasAccess} communities={communities} />;
}
