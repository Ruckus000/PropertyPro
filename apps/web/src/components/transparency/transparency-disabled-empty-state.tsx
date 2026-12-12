import { BareFrame } from '@/components/shared/bare-frame';

interface TransparencyDisabledEmptyStateProps {
  communityName: string;
  logoUrl?: string | null;
}

export function TransparencyDisabledEmptyState({
  communityName,
  logoUrl,
}: TransparencyDisabledEmptyStateProps) {
  return (
    <BareFrame name={communityName} logoUrl={logoUrl} width="narrow">
      <div className="py-12 text-center">
        <h1 className="font-display text-2xl font-medium text-content">Compliance transparency</h1>
        <p className="mt-4 text-sm text-content-secondary">
          This community has not published a public transparency page yet. Association administrators
          can enable it from their PropertyPro dashboard when ready.
        </p>
      </div>
    </BareFrame>
  );
}
