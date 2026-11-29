// page-template: delegated to apps/web/src/components/payments/payment-outcome-page.tsx
/**
 * Stripe payment return page.
 *
 * Stripe redirects here (via return_url) after the user completes a payment
 * that required redirect-based authentication (3D Secure, ACH/Plaid).
 * We retrieve the PaymentIntent status and show the appropriate message.
 *
 * The URL is attacker-shapeable (`?payment_intent=` is just a query param), so
 * the PI is shown only to the member who created it, in the community it was
 * created in: the return URL carries `communityId` (payment-dialog.tsx), the
 * viewer must be a member there, and `requireActorOwnsPi` reads the PI from
 * that community's connected account and matches its `userId` and
 * `communityId` metadata exactly. Anything else renders one generic
 * "couldn't find that payment" state, never the PI's status.
 */
import { ForbiddenError } from '@/lib/api/errors';
import { requirePageAuthenticatedUserId } from '@/lib/request/page-auth-context';
import { requirePageCommunityMembership } from '@/lib/request/page-community-context';
import { requireActorOwnsPi } from '@/lib/services/finance-service';
import { PaymentOutcomePage } from '@/components/payments/payment-outcome-page';

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function PaymentSuccessPage({ searchParams }: PageProps) {
  const resolved = await searchParams;
  const paymentIntentId =
    typeof resolved['payment_intent'] === 'string' ? resolved['payment_intent'] : null;

  if (!paymentIntentId) {
    return <PaymentOutcomePage outcome="invalid-return" />;
  }

  const parsedCommunityId =
    typeof resolved['communityId'] === 'string' ? Number(resolved['communityId']) : Number.NaN;
  if (!Number.isInteger(parsedCommunityId) || parsedCommunityId <= 0) {
    return <PaymentOutcomePage outcome="not-found" />;
  }
  const communityId = parsedCommunityId;

  const userId = await requirePageAuthenticatedUserId();
  try {
    await requirePageCommunityMembership(communityId, userId);
  } catch (error) {
    if (error instanceof ForbiddenError) return <PaymentOutcomePage outcome="not-found" />;
    throw error;
  }

  let status: string;
  try {
    const intent = await requireActorOwnsPi(paymentIntentId, userId, communityId);
    status = intent.status;
  } catch (error) {
    // Not the viewer's PI (ForbiddenError), or not a PI on this community's
    // connected account at all (Stripe `resource_missing`): one answer for
    // both, so the page cannot be used to probe other people's payments.
    if (error instanceof ForbiddenError || isStripeResourceMissing(error)) {
      return <PaymentOutcomePage outcome="not-found" />;
    }
    return <PaymentOutcomePage outcome="error" />;
  }

  if (status === 'succeeded') return <PaymentOutcomePage outcome="succeeded" />;
  if (status === 'processing') return <PaymentOutcomePage outcome="processing" />;
  return <PaymentOutcomePage outcome="not-completed" />;
}

function isStripeResourceMissing(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'resource_missing'
  );
}
