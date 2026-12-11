// page-template:exempt — bare frame (page-anatomy spec §10)
/**
 * Post-conversion success page — 4-state server component.
 *
 * State 1: Demo not found → 404
 * State 2: Checkout completed, webhook pending → show polling client
 * State 3: Checkout terminal failure (expired/open) → "Try again" link
 * State 4: Conversion complete → personalized or generic success content
 *
 * Session binding: when session_id is present and valid, shows personalized
 * content (email, community-type next steps). Without valid session, shows
 * generic content only — prevents data leak from public URL.
 */
export const dynamic = 'force-dynamic';

import { notFound } from 'next/navigation';
import { Check, XCircle } from 'lucide-react';
// AUTHZ: Demo lifecycle — cross-tenant fixture setup before tenant binding.
import { createUnscopedClient } from '@propertypro/db/unsafe';
import { demoInstances, communities } from '@propertypro/db';
import { eq, and, isNull } from '@propertypro/db/filters';
import type { CommunityType } from '@propertypro/shared';
import { retrieveCheckoutSession } from '@/lib/services/stripe-service';
import { StatusGlyph } from '@propertypro/ui/components/shared/status-glyph';
import { BareFrame } from '@/components/shared/bare-frame';
import { Button } from '@/components/ui/button';
import { PollingClient } from './polling-client';

interface ConvertedPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ session_id?: string }>;
}

async function loadDemoForConverted(slug: string) {
  const db = createUnscopedClient();
  const rows = await db
    .select({
      id: demoInstances.id,
      slug: demoInstances.slug,
      seededCommunityId: demoInstances.seededCommunityId,
      communityName: communities.name,
      communityType: communities.communityType,
      isDemo: communities.isDemo,
      deletedAt: communities.deletedAt,
    })
    .from(demoInstances)
    .innerJoin(communities, eq(communities.id, demoInstances.seededCommunityId))
    .where(
      and(
        eq(demoInstances.slug, slug),
        isNull(demoInstances.deletedAt),
      ),
    )
    .limit(1);

  return rows[0] ?? null;
}

function getNextSteps(communityType: string): string[] {
  switch (communityType) {
    case 'condo_718':
    case 'hoa_720':
      return [
        'Set your password via the welcome email',
        'Upload your governing documents',
        'Invite board members',
      ];
    case 'apartment':
      return [
        'Set your password via the welcome email',
        'Set up your unit directory',
        'Configure visitor and package logging',
      ];
    default:
      return [
        'Set your password via the welcome email',
        'Configure your community settings',
        'Invite your team',
      ];
  }
}

export default async function ConvertedPage({ params, searchParams }: ConvertedPageProps) {
  const { slug } = await params;
  const { session_id: sessionId } = await searchParams;

  const demo = await loadDemoForConverted(slug);

  // State 1: Demo not found or soft-deleted
  if (!demo) {
    notFound();
  }

  // Try to load Stripe session for personalization + state detection
  let stripeSession: Awaited<ReturnType<typeof retrieveCheckoutSession>> | null = null;
  let sessionValid = false;

  if (sessionId) {
    try {
      stripeSession = await retrieveCheckoutSession(sessionId);
      // Verify session metadata slug matches URL slug
      sessionValid = stripeSession.metadata?.slug === slug;
    } catch {
      // Session retrieval failed — treat as no session
    }
  }

  // State 2: Checkout completed, webhook pending
  // Demo still has is_demo=true but Stripe session is complete
  if (demo.isDemo && stripeSession && sessionValid && stripeSession.status === 'complete') {
    return (
      <BareFrame name={demo.communityName} width="narrow">
        <PollingClient />
      </BareFrame>
    );
  }

  // State 3: Checkout terminal failure
  if (demo.isDemo && stripeSession && sessionValid && (stripeSession.status === 'expired' || stripeSession.status === 'open')) {
    return (
      <BareFrame name={demo.communityName} width="narrow">
        <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-status-danger-bg">
          <XCircle className="size-6 text-status-danger" aria-hidden="true" />
        </div>
        <h1 className="font-display text-2xl font-medium text-content">Checkout was not completed</h1>
        <p className="mb-6 mt-3 text-base text-content-secondary">
          Your checkout session expired or was canceled. You can try again anytime.
        </p>
        <Button asChild size="lg">
          <a href={`/demo/${slug}/upgrade`}>Try Again</a>
        </Button>
      </BareFrame>
    );
  }

  // State 4: Conversion complete (is_demo === false)
  // OR: demo still active but no valid session — show generic
  const isConverted = !demo.isDemo;
  const customerEmail = sessionValid ? stripeSession?.customer_details?.email ?? stripeSession?.metadata?.customerEmail : null;
  const isPersonalized = isConverted && sessionValid && customerEmail;
  const nextSteps = getNextSteps(demo.communityType);

  return (
    <BareFrame name={demo.communityName} width="narrow">
      <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-status-success-bg">
        <Check className="size-6 text-status-success" aria-hidden="true" />
      </div>

      <h1 className="font-display text-2xl font-medium text-content">
        {isConverted ? 'Your community is now live' : 'Thank you'}
      </h1>

      {isPersonalized ? (
        <>
          <p className="mb-6 mt-3 text-base text-content-secondary">
            We sent a welcome email to <strong className="font-semibold text-content">{customerEmail}</strong>
          </p>
          <section className="border-t border-edge pt-6">
            <h2 className="mb-3 text-base font-semibold text-content">Next steps</h2>
            <ol className="space-y-3">
              {nextSteps.map((step) => (
                <li key={step} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <p className="text-sm font-medium text-content">{step}</p>
                  <StatusGlyph kind="not-started" label="Not started" />
                </li>
              ))}
            </ol>
          </section>
          <Button asChild size="lg" className="mt-8">
            <a href="/auth/login">Go to Your Community</a>
          </Button>
        </>
      ) : (
        <>
          <p className="mb-8 mt-3 text-base text-content-secondary">
            {isConverted
              ? 'Check your email for login instructions.'
              : 'Your checkout is being processed. Check your email for login instructions.'}
          </p>
          <Button asChild size="lg">
            <a href="/auth/login">Go to Login</a>
          </Button>
        </>
      )}
    </BareFrame>
  );
}
