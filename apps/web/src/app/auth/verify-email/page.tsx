// page-template:exempt — auth frame (page-anatomy spec §10)
import Link from 'next/link';
import { AuthFrame } from '@/components/auth/auth-frame';
import { CheckAgainButton } from '@/components/auth/check-again-button';
import { resolveReturnTo } from '@/lib/utils/auth';

interface VerifyEmailPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function VerifyEmailPage({
  searchParams,
}: VerifyEmailPageProps) {
  const params = await searchParams;
  const returnTo = resolveReturnTo(params.returnTo);

  return (
    <AuthFrame
      title="Verify your email"
      description="Your session is active, but your email address is not verified yet. Please check your inbox for a confirmation link, then check again."
    >
      <div className="space-y-3">
        <CheckAgainButton />
        <p className="text-center text-sm text-content-secondary">
          <Link href={returnTo} className="text-content-link underline">
            I have verified my email
          </Link>
          {' · '}
          <Link href="/auth/login" className="text-content-link underline">
            Back to login
          </Link>
        </p>
      </div>
    </AuthFrame>
  );
}
