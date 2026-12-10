import * as React from 'react';
import Link from 'next/link';
import { CreditCard } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import {
  Section,
  SectionFooter,
  SectionHeader,
} from '@propertypro/ui/components/shared/section';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { SettingsMenu } from '@/components/settings/settings-menu';
import { ConnectStatus } from '@/components/finance/connect-status';
import { FeePolicySettings } from '@/components/finance/fee-policy-settings';
import type { SettingsMenuGroup } from '@/lib/settings/settings-menu';

/**
 * Payments on the settings template. A server frame: the route decides who may
 * see what (`access`), this draws the header, the menu and the matching body.
 */
export type PaymentsAccess = 'no-community' | 'not-manager' | 'plan-locked' | 'ok';

export interface PaymentsPageProps {
  access: PaymentsAccess;
  communityId?: number;
  menu?: SettingsMenuGroup[];
  /** Plan-locked only: the root manager can change the plan, other managers cannot. */
  canChangePlan?: boolean;
}

const BODY = 'text-sm text-content-secondary';

export function PaymentsPage({ access, communityId, menu, canChangePlan }: PaymentsPageProps) {
  // Payments is in the menu for managers only, so only they get it marked current.
  const showCurrent = access !== 'not-manager';

  return (
    <PageLayout
      template="settings"
      header={
        <PageHeader
          title="Payments"
          description="How residents pay this community, and who pays the fees."
          icon={<CreditCard aria-hidden="true" />}
        />
      }
      menu={
        menu ? (
          <SettingsMenu groups={menu} current={showCurrent ? 'payments' : undefined} />
        ) : undefined
      }
    >
      {access === 'no-community' && (
        <p className={BODY}>Provide a communityId to manage payment settings.</p>
      )}

      {access === 'not-manager' && (
        <p className={BODY}>Payment settings are for this community&apos;s managers.</p>
      )}

      {access === 'plan-locked' && (
        <Section aria-labelledby="payments-plan">
          <SectionHeader id="payments-plan" title="Online payments" />
          <p className={`${BODY} px-4 py-3`}>
            Online payments, the Stripe connection and the fee policy are part of the plans
            that include finance. This community&apos;s plan does not include them.
          </p>
          {canChangePlan ? (
            <SectionFooter>
              <Button asChild size="sm">
                <Link href={`/settings/billing/change-plan?communityId=${communityId}`}>
                  Upgrade now
                </Link>
              </Button>
            </SectionFooter>
          ) : (
            <SectionFooter note="The root manager can change the plan." />
          )}
        </Section>
      )}

      {access === 'ok' && communityId !== undefined && (
        <>
          <ConnectStatus communityId={communityId} />
          <FeePolicySettings communityId={communityId} />
          <p className={BODY}>
            Florida trust fund compliance: per &sect;718.111(14), each association&apos;s funds
            must be segregated. Your Stripe account is unique to this association &mdash; funds
            are never commingled with other communities or with PropertyPro.
          </p>
        </>
      )}
    </PageLayout>
  );
}
