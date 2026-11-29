'use client';

/**
 * The resident's Payments page: the page frame around PaymentPortal, which
 * stays a body-only component. The server page does every gate and passes the
 * portal exactly the props it took before.
 */
import { CreditCard } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { PageHeader } from '@/components/shared/page-header';
import { PaymentPortal } from '@/components/finance/payment-portal';

export type PaymentsResidentPageProps = React.ComponentProps<typeof PaymentPortal>;

export function PaymentsResidentPage(props: PaymentsResidentPageProps) {
  return (
    <PageLayout
      template="list"
      header={
        <PageHeader
          title="Payments"
          icon={<CreditCard />}
          description="What you owe, what is coming up, and what you have paid."
        />
      }
    >
      <PaymentPortal {...props} />
    </PageLayout>
  );
}
