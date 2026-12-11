// page-template:exempt — auth frame (page-anatomy spec §10)
import type { Metadata } from 'next';
import { AuthFrame } from '@/components/auth/auth-frame';
import { ResetPasswordForm } from '@/components/auth/reset-password-form';
import { resolveAuthPageBranding } from '@/lib/auth/resolve-auth-page-branding';

export const metadata: Metadata = {
  title: 'Reset Password | PropertyPro Florida',
  description: 'Set a new password for your PropertyPro account.',
};

export default async function ResetPasswordPage() {
  const branding = await resolveAuthPageBranding();

  return (
    <AuthFrame
      branding={branding}
      title="Set new password"
      description="Enter your new password below."
    >
      <ResetPasswordForm />
    </AuthFrame>
  );
}
