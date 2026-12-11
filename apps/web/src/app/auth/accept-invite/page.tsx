// page-template:exempt — auth frame (page-anatomy spec §10)
import Link from 'next/link';
import { captureException } from '@sentry/nextjs';
import { AuthFrame } from '@/components/auth/auth-frame';
import { ExistingAccountSignIn, SetPasswordForm } from '@/components/auth/set-password-form';
import { StatusGlyph } from '@propertypro/ui/components/shared/status-glyph';
import { resolveAuthPageBranding } from '@/lib/auth/resolve-auth-page-branding';
import { getNoticeConsentInviteContext, inviteeHasAccount } from '@/lib/services/invitations-service';

export const metadata = {
  title: 'Accept Invitation',
  description: 'Set your password to activate your PropertyPro account.',
};

export default async function AcceptInvitePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; communityId?: string }>;
}) {
  const params = await searchParams;
  const token = params.token ?? '';
  const communityId = Number(params.communityId ?? '');
  const branding = await resolveAuthPageBranding();

  if (!token || !communityId || Number.isNaN(communityId)) {
    return (
      <AuthFrame
        branding={branding}
        title="Invalid invitation link"
        description="This link is missing required information."
      >
        <div className="space-y-3">
          <StatusGlyph kind="attention" label="Link not valid" />
          <Link href="/auth/login" className="block text-sm text-content-link underline">
            Go to sign in
          </Link>
        </div>
      </AuthFrame>
    );
  }

  // Owners only: decides whether the form offers the electronic-notice box.
  // The box is optional, so a failed lookup hides it rather than breaking the
  // page every invitee needs.
  const noticeConsent = await getNoticeConsentInviteContext(communityId, token).catch((err: unknown) => {
    captureException(err, { tags: { page: 'accept-invite', phase: 'notice_consent' } });
    return null;
  });

  // Someone who can already sign in gets a sign-in prompt, not a password form
  // that would fail. A failed lookup falls back to the form, whose submit
  // answers the same question.
  const hasAccount = await inviteeHasAccount(communityId, token).catch((err: unknown) => {
    captureException(err, { tags: { page: 'accept-invite', phase: 'existing_account' } });
    return false;
  });

  const heading = branding.communityName
    ? `Join ${branding.communityName}`
    : 'Set your password';

  return (
    <AuthFrame
      branding={branding}
      title={heading}
      description={
        hasAccount ? undefined : 'Choose a password to activate your account.'
      }
    >
      {hasAccount ? (
        <ExistingAccountSignIn communityId={communityId} />
      ) : (
        <SetPasswordForm
          token={token}
          communityId={communityId}
          noticeConsentEmail={noticeConsent?.email ?? null}
        />
      )}
    </AuthFrame>
  );
}
