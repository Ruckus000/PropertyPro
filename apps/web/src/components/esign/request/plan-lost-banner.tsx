import { AlertBanner } from '@/components/shared/alert-banner';

/** Shown on every E-Sign page once the plan no longer includes E-Sign. */
export function PlanLostBanner() {
  return (
    <AlertBanner
      status="info"
      title="E-Sign is not part of your current plan."
      description="You can still view, download, finish and cancel requests that are already out, and signers can still sign them."
    />
  );
}
