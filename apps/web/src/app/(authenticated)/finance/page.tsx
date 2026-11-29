import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { resolvePageCommunityContext } from '@/lib/tenant/resolve-community-context';
import { toUrlSearchParams } from '@/lib/tenant/community-resolution';
import { CreditCard } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section } from '@propertypro/ui/components/shared/section';
import { PageHeader } from '@/components/shared/page-header';

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * Compatibility redirect: /finance?communityId=X -> /communities/X/payments?tab=overview
 */
export default async function FinanceRedirectPage({ searchParams }: PageProps) {
  const [resolvedSearchParams, requestHeaders] = await Promise.all([
    searchParams,
    headers(),
  ]);

  const context = resolvePageCommunityContext({
    searchParams: toUrlSearchParams(resolvedSearchParams),
    headers: requestHeaders,
  });

  if (context.communityId) {
    redirect(`/communities/${context.communityId}/payments?tab=overview`);
  }

  return (
    <PageLayout template="focus" header={<PageHeader title="Payments" icon={<CreditCard />} />}>
      <Section>
        <p className="p-4 text-sm text-content-secondary">
        Add a valid <code className="rounded bg-surface-muted px-1">communityId</code> query parameter to view payments.
        </p>
      </Section>
    </PageLayout>
  );
}
