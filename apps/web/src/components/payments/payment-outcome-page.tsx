/**
 * The page /payments/success renders for every outcome. The outcome headline is
 * the page title, its icon is the header's place mark, and "Return to dashboard"
 * is the one primary. The route's `page.tsx` owns every guard and picks the
 * outcome; this file only paints it.
 */
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, Clock, Link2Off, SearchX, XCircle } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section } from '@propertypro/ui/components/shared/section';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';

export type PaymentOutcome =
  | 'invalid-return'
  | 'not-found'
  | 'error'
  | 'succeeded'
  | 'processing'
  | 'not-completed';

const OUTCOMES: Record<
  PaymentOutcome,
  { title: string; icon: React.ReactNode; description: React.ReactNode }
> = {
  'invalid-return': {
    title: 'Invalid return URL',
    icon: <Link2Off aria-hidden="true" />,
    description: 'No payment intent ID found.',
  },
  'not-found': {
    title: "We couldn't find that payment",
    icon: <SearchX aria-hidden="true" />,
    description: 'Check your payment history, or contact your association if you were charged.',
  },
  error: {
    title: 'Something went wrong',
    icon: <AlertTriangle aria-hidden="true" />,
    description:
      'We could not retrieve your payment status. Please check your payment history or contact your association.',
  },
  succeeded: {
    title: 'Payment received',
    icon: <CheckCircle2 aria-hidden="true" />,
    description:
      "Your payment has been processed successfully. You'll see it reflected in your account shortly.",
  },
  processing: {
    title: 'Payment processing',
    icon: <Clock aria-hidden="true" />,
    description:
      "Your bank payment is being processed. This can take 1–3 business days. You'll receive a confirmation when complete.",
  },
  'not-completed': {
    title: 'Payment not completed',
    icon: <XCircle aria-hidden="true" />,
    description: 'Your payment was not processed. Please go back and try again.',
  },
};

export function PaymentOutcomePage({ outcome }: { outcome: PaymentOutcome }) {
  const { title, icon, description } = OUTCOMES[outcome];
  return (
    <PageLayout
      template="focus"
      header={<PageHeader title={title} icon={icon} description={description} />}
    >
      <Section>
        <div className="p-4">
          <Button asChild>
            <Link href="/dashboard">Return to dashboard</Link>
          </Button>
        </div>
      </Section>
    </PageLayout>
  );
}
