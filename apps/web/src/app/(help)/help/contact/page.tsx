// page-template:exempt — help center reading frame (page-anatomy spec §9)
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { HELP_FOCUS, HelpBreadcrumb, HelpCenterShell } from '@/components/help/center/help-center-shell';
import { loadHelpCenterPage } from '@/lib/help/center-page';
import { getCommunityContact } from '@/lib/services/community-contact-service';

interface HelpContactPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const LINK = cn('rounded-sm text-content-link no-underline hover:text-content-link-hover hover:underline', HELP_FOCUS);

/** Keep digits and a leading plus for the tel: target; the page shows the number as stored. */
function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`;
}

export default async function HelpContactPage({ searchParams }: HelpContactPageProps) {
  const resolvedSearchParams = await searchParams;
  const page = await loadHelpCenterPage(resolvedSearchParams, '/help/contact');
  const { context, copy, href } = page;
  const community = await getCommunityContact(context.communityId);
  const hasAnyContact = !!(community.contactName || community.contactEmail || community.contactPhone);

  const rows: Array<{ label: string; value: React.ReactNode }> = [
    { label: 'Name', value: community.contactName || 'Not provided' },
    {
      label: 'Email',
      value: community.contactEmail ? (
        <a href={`mailto:${community.contactEmail}`} className={LINK}>
          {community.contactEmail}
        </a>
      ) : (
        'Not provided'
      ),
    },
    {
      label: 'Phone',
      value: community.contactPhone ? (
        <a href={telHref(community.contactPhone)} className={LINK}>
          {community.contactPhone}
        </a>
      ) : (
        'Not provided'
      ),
    },
  ];

  return (
    <HelpCenterShell {...page.shell({ currentPath: '/help/contact' })}>
      <HelpBreadcrumb
        items={[{ label: `Help for ${copy.labelLower}`, href: href('/help') }, { label: 'Management contact' }]}
      />
      <header className="flex flex-col gap-2 border-b border-edge-strong pb-4">
        <h1 className="m-0 font-display text-3xl font-medium tracking-tight text-content">Management contact</h1>
        <p className="m-0 text-base text-content-secondary">
          Reach your management team using the contact details configured for this community.
        </p>
      </header>
      {hasAnyContact ? (
        <dl className="m-0 flex flex-col divide-y divide-edge">
          {rows.map((row) => (
            <div key={row.label} className="flex flex-col gap-1 py-3">
              <dt className="text-sm text-content-secondary">{row.label}</dt>
              <dd className="m-0 text-base text-content">{row.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="m-0 text-base text-content-secondary">
            Contact information has not been added for this community yet.
          </p>
          {context.membership.isAdmin ? (
            <p className="m-0 text-base">
              <Link href={`/settings?communityId=${context.communityId}`} className={LINK}>
                Update contact info
              </Link>
            </p>
          ) : null}
        </div>
      )}
    </HelpCenterShell>
  );
}
