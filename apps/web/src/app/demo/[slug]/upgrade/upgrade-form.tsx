'use client';

/**
 * UpgradeForm — Client component for plan selection and checkout initiation.
 *
 * Shows plan cards and a checkout form. On submit, POSTs to the
 * self-service upgrade endpoint which returns a Stripe checkout URL.
 */

import { useState } from 'react';
import { Check, XCircle } from 'lucide-react';
import type { CommunityType } from '@propertypro/shared';
import { useDemoSelfServiceUpgrade } from '@/hooks/use-demo-self-service-upgrade';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

interface PlanOption {
  id: string;
  label: string;
  monthlyPriceUsd: number;
  description: string;
}

interface UpgradeFormProps {
  slug: string;
  communityName: string;
  communityType: CommunityType;
  plans: PlanOption[];
}

export function UpgradeForm({
  slug,
  communityName,
  communityType,
  plans,
}: UpgradeFormProps) {
  const [selectedPlan, setSelectedPlan] = useState<string | null>(
    plans.length === 1 ? (plans[0]?.id ?? null) : null,
  );
  const [email, setEmail] = useState('');
  const [customerName, setCustomerName] = useState(communityName);
  const [error, setError] = useState<string | null>(null);

  const upgrade = useDemoSelfServiceUpgrade();
  const isSubmitting = upgrade.isPending;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPlan || !email.trim()) return;

    setError(null);

    upgrade.mutate(
      {
        slug,
        planId: selectedPlan,
        customerEmail: email.trim(),
        customerName: customerName.trim(),
      },
      {
        onSuccess: ({ checkoutUrl }) => {
          if (checkoutUrl) {
            window.location.href = checkoutUrl;
          }
        },
        onError: (err) => {
          setError(
            err instanceof Error
              ? err.message
              : 'Something went wrong. Please try again.',
          );
        },
      },
    );
  }

  return (
    <form onSubmit={handleSubmit}>
      {/* Plan tiles: a choice row. Selected is ink with the word "Selected"
          (never colour alone); coral stays on the submit button. */}
      <div className={plans.length === 1 ? 'space-y-4' : 'grid gap-4 sm:grid-cols-2'}>
        {plans.map((plan) => {
          const isSelected = selectedPlan === plan.id;
          return (
            <button
              key={plan.id}
              type="button"
              onClick={() => setSelectedPlan(plan.id)}
              className={cn(
                'w-full rounded-md border p-5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2',
                isSelected
                  ? 'border-content bg-surface-muted ring-1 ring-content'
                  : 'border-edge hover:border-edge-strong',
              )}
              aria-pressed={isSelected}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="text-lg font-semibold text-content">{plan.label}</div>
                {isSelected && (
                  <span className="inline-flex items-center gap-1 text-sm font-medium text-content">
                    <Check className="size-4" aria-hidden="true" />
                    Selected
                  </span>
                )}
              </div>
              <div className="mt-1 text-2xl font-bold text-content">
                ${plan.monthlyPriceUsd}
                <span className="text-sm font-normal text-content-secondary">/mo</span>
              </div>
              <p className="mt-2 text-sm text-content-secondary">{plan.description}</p>
            </button>
          );
        })}
      </div>

      {/* Checkout details: a section under a rule, shown once a plan is chosen */}
      {selectedPlan && (
        <section className="mt-6 space-y-4 border-t border-edge pt-6">
          <div className="space-y-1">
            <Label htmlFor="customer-email">
              Email address <span className="text-status-danger">*</span>
            </Label>
            <Input
              id="customer-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="customer-name">Organization name</Label>
            <Input
              id="customer-name"
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
            />
          </div>

          {error && (
            <div role="alert" className="flex items-start gap-2 text-sm text-status-danger">
              <XCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <p>
                <span className="font-medium">Error.</span> {error}
              </p>
            </div>
          )}

          <Button
            type="submit"
            size="lg"
            className="w-full"
            loading={isSubmitting}
            disabled={!email.trim()}
          >
            {isSubmitting ? 'Starting checkout…' : 'Start Checkout'}
          </Button>
        </section>
      )}
    </form>
  );
}
