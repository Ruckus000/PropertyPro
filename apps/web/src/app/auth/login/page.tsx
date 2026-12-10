// page-template:exempt — auth frame (page-anatomy spec §10)
import Link from 'next/link';
import { CheckCircle2 } from 'lucide-react';
import { AuthFrame } from '@/components/auth/auth-frame';
import { LoginForm } from '@/components/auth/login-form';
import { resolveReturnTo } from '@/lib/utils/auth';
import { resolveAuthPageBranding } from '@/lib/auth/resolve-auth-page-branding';

interface LoginPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** The quiet text margin beside the column from `lg` (owner decision 12). */
function LoginMargin({ communityType }: { communityType: string }) {
  if (communityType === 'apartment') {
    return (
      <p>
        Your community&apos;s notices, documents, maintenance requests and packages in one place,
        for residents and staff.
      </p>
    );
  }
  return (
    <div className="space-y-3">
      <p>
        Your association&apos;s records, meetings and notices in one place. Statutory documents are
        tracked against their posting deadlines, meeting notices show their notice windows, and
        owners and the board share one portal.
      </p>
      <p>Built for Florida §718 &amp; §720 associations.</p>
    </div>
  );
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const branding = await resolveAuthPageBranding();
  const returnTo = resolveReturnTo(params.returnTo, branding.hasTenantContext);
  const resetStatus = typeof params.reset === 'string' ? params.reset : null;

  const heading = branding.communityName
    ? `Sign in to ${branding.communityName}`
    : 'Sign in to PropertyPro';

  return (
    <AuthFrame
      branding={branding}
      title={heading}
      description="Use your email and password to access your community portal."
      aside={<LoginMargin communityType={branding.theme.communityType} />}
    >
      {resetStatus === 'success' ? (
        <div role="status" className="flex items-start gap-2 text-sm text-status-success">
          <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <p>
            <span className="font-medium">Password updated.</span> Sign in with your new password
            to continue.
          </p>
        </div>
      ) : null}

      <LoginForm returnTo={returnTo} destinationName={branding.communityName} />

      <p className="text-sm text-content-secondary">
        New to PropertyPro?{' '}
        <Link href="/signup" className="font-medium text-content-link hover:text-interactive-hover">
          Create your account
        </Link>
      </p>
    </AuthFrame>
  );
}
