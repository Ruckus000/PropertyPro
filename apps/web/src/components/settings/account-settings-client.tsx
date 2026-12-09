'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
// The zod-free SUBPATH: the barrel would pull zod into this route.
import { PASSWORD_POLICY, validatePassword } from '@propertypro/shared/password-policy';
import {
  Section,
  SectionError,
  SectionFooter,
  SectionHeader,
} from '@propertypro/ui/components/shared/section';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { createBrowserClient } from '@/lib/supabase/client';
import {
  useUpdateProfile,
  useDeletionStatus,
  useRequestAccountDeletion,
  RootOffboardingAckRequired,
  type RootOffboardingCommunity,
  useCancelAccountDeletion,
} from '@/hooks/use-account-settings';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AlertBanner } from '@/components/shared/alert-banner';
import { failureMessage } from '@/lib/api/failure-message';
import { useReauth } from '@/hooks/use-reauth';
import { ReauthModal } from '@/components/auth/reauth-modal';

/**
 * The three sections of the Account page: Profile, Password, Delete account.
 * The page (`account-page.tsx`) owns the layout and the header; this file owns
 * the forms. Each section saves on its own, with its one primary action in its
 * own footer.
 */

interface AccountSettingsClientProps {
  userId: string;
  email: string;
  fullName: string;
  phone: string;
}

export function AccountSettingsClient({
  email,
  fullName: initialFullName,
  phone: initialPhone,
}: AccountSettingsClientProps) {
  // ── Profile state ──────────────────────────────
  const [fullName, setFullName] = useState(initialFullName);
  const [phone, setPhone] = useState(initialPhone);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState(false);
  const updateProfile = useUpdateProfile();

  // Auto-dismiss the profile success banner after 5s. Keyed on the success
  // flag so the timer is cleared if the component unmounts (or the banner is
  // re-shown) before it fires — avoids state updates on an unmounted component.
  useEffect(() => {
    if (!profileSuccess) return;
    const timer = setTimeout(() => setProfileSuccess(false), 5000);
    return () => clearTimeout(timer);
  }, [profileSuccess]);

  // ── Password state ─────────────────────────────
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showRequirements, setShowRequirements] = useState(false);
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState(false);

  // Same treatment for the password banner. Two small effects rather than a
  // shared `useAutoDismiss` hook: there is no such hook to reuse, and these are
  // the only two call sites — in one file. An abstraction for two adjacent uses
  // would be more code, not less.
  useEffect(() => {
    if (!passwordSuccess) return;
    const timer = setTimeout(() => setPasswordSuccess(false), 5000);
    return () => clearTimeout(timer);
  }, [passwordSuccess]);

  // ── Profile handlers ───────────────────────────

  const profileDirty = fullName !== initialFullName || phone !== initialPhone;

  async function handleProfileSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setProfileError(null);
    setProfileSuccess(false);

    if (!fullName.trim()) {
      setProfileError('Name is required.');
      return;
    }

    setProfileLoading(true);

    updateProfile.mutate(
      {
        fullName: fullName.trim(),
        phone: phone.trim() || null,
      },
      {
        onSuccess: () => {
          setProfileSuccess(true);
          setProfileLoading(false);
        },
        onError: (error) => {
          setProfileError(
            error instanceof Error
              ? error.message
              : 'An unexpected error occurred. Please try again.',
          );
          setProfileLoading(false);
        },
      },
    );
  }

  // ── Password handlers ──────────────────────────

  async function handlePasswordSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(false);

    const pwError = validatePassword(newPassword);
    if (pwError) {
      setPasswordError(pwError);
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError('Passwords do not match.');
      return;
    }

    setPasswordLoading(true);

    try {
      const supabase = createBrowserClient();

      // Verify current password
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password: currentPassword,
      });

      if (signInError) {
        setPasswordError('Current password is incorrect.');
        setPasswordLoading(false);
        return;
      }

      // Update to new password
      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (updateError) {
        setPasswordError('Failed to update password. Please try again.');
        setPasswordLoading(false);
        return;
      }

      setPasswordSuccess(true);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowRequirements(false);
    } catch {
      setPasswordError('An unexpected error occurred. Please try again.');
    } finally {
      setPasswordLoading(false);
    }
  }

  const canSubmitPassword =
    currentPassword.length > 0 &&
    newPassword.length > 0 &&
    confirmPassword.length > 0 &&
    !passwordLoading;


  return (
    <>
      <Section aria-labelledby="profile-heading">
        <SectionHeader id="profile-heading" title="Profile" />
        <form onSubmit={handleProfileSubmit}>
          <div className="space-y-4 px-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="account-fullName">Full Name</Label>
              <Input
                id="account-fullName"
                type="text"
                autoComplete="name"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                disabled={profileLoading}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="account-email">Email</Label>
              <Input
                id="account-email"
                type="email"
                value={email}
                readOnly
                className="cursor-not-allowed bg-surface-muted"
                aria-describedby="email-note"
              />
              <p id="email-note" className="text-sm text-content-secondary">
                Contact support to change your email address.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="account-phone">
                Phone <span className="font-normal text-content-secondary">(optional)</span>
              </Label>
              <Input
                id="account-phone"
                type="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(555) 123-4567"
                disabled={profileLoading}
              />
            </div>

            {profileError && <AlertBanner status="danger" title={profileError} />}
            {profileSuccess && <AlertBanner status="success" title="Profile updated successfully." />}
          </div>

          <SectionFooter>
            <Button size="sm" type="submit" disabled={profileLoading || !profileDirty}>
              {profileLoading ? 'Saving...' : 'Save Changes'}
            </Button>
          </SectionFooter>
        </form>
      </Section>

      <Section aria-labelledby="password-heading">
        <SectionHeader id="password-heading" title="Password" />
        <form onSubmit={handlePasswordSubmit}>
          <div className="space-y-4 px-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="account-currentPassword">Current Password</Label>
              <Input
                id="account-currentPassword"
                type="password"
                autoComplete="current-password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter your current password"
                disabled={passwordLoading}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="account-newPassword">New Password</Label>
              <Input
                id="account-newPassword"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                maxLength={72}
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  setShowRequirements(true);
                }}
                onFocus={() => setShowRequirements(true)}
                placeholder="Min. 8 characters with mixed case, number & symbol"
                disabled={passwordLoading}
              />
              {showRequirements && newPassword.length > 0 && (
                <ul className="mt-2 space-y-1" aria-label="Password requirements">
                  {PASSWORD_POLICY.rules.map((req) => {
                    const met = req.test(newPassword);
                    return (
                      <li
                        key={req.label}
                        className={cn(
                          'flex items-center gap-1.5 text-sm',
                          met ? 'text-status-success' : 'text-content-secondary',
                        )}
                      >
                        <span aria-hidden="true">{met ? '\u2713' : '\u25CB'}</span>
                        {req.label}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="account-confirmPassword">Confirm New Password</Label>
              <Input
                id="account-confirmPassword"
                type="password"
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your new password"
                disabled={passwordLoading}
              />
            </div>

            {passwordError && <AlertBanner status="danger" title={passwordError} />}
            {passwordSuccess && <AlertBanner status="success" title="Password updated successfully." />}
          </div>

          <SectionFooter>
            <Button size="sm" type="submit" disabled={!canSubmitPassword}>
              {passwordLoading ? 'Updating...' : 'Update Password'}
            </Button>
          </SectionFooter>
        </form>
      </Section>

      <DeleteAccountSection />
    </>
  );
}

// ── Delete account ─────────────────────────────────────────

function getDaysUntil(dateStr: string): number {
  const target = new Date(dateStr);
  const now = new Date();
  const diff = target.getTime() - now.getTime();
  return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
}

/**
 * The words for a failed deletion request. The hook throws a plain Error carrying
 * the server's message; the browser's own network text (a TypeError) says nothing
 * a person can act on, so that case falls back to `failureMessage`.
 */
function deletionFailureMessage(error: unknown): string {
  if (error instanceof Error && !(error instanceof TypeError) && error.message) return error.message;
  return failureMessage(error, 'Failed to request deletion. Please try again.');
}

function DeleteAccountSection() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  // R3-03b: populated from the server's 409 when the user is root somewhere.
  // Non-null drives the acknowledgement dialog.
  const [rootOffboarding, setRootOffboarding] = useState<RootOffboardingCommunity[] | null>(null);
  const { triggerReauth, isOpen: reauthOpen, onCancel: reauthCancel, verify: reauthVerify } = useReauth();

  // Fetch active deletion request
  const deletionStatus = useDeletionStatus();
  const { data: deletionRequest, isLoading } = deletionStatus;

  // Request deletion
  const requestDeletion = useRequestAccountDeletion();

  // Cancel deletion
  const cancelDeletion = useCancelAccountDeletion();

  const hasCoolingRequest = deletionRequest?.status === 'cooling';

  return (
    <Section aria-labelledby="delete-account-heading">
      <SectionHeader
        id="delete-account-heading"
        title="Delete account"
        description="Request permanent deletion of your account. You'll have 30 days to change your mind, and your data is recoverable for 6 months after that."
      />

      {isLoading ? (
        <div className="px-4 py-4">
          <Skeleton className="h-8 w-48" />
        </div>
      ) : deletionStatus.isError && deletionStatus.data === undefined ? (
        // A failed read must not draw the Delete button: it would claim there is
        // no request when we do not know. A failed background refetch with the
        // answer already in hand is not a failed read.
        <SectionError
          message="We couldn't check whether a deletion is scheduled."
          onRetry={() => deletionStatus.refetch()}
        />
      ) : hasCoolingRequest ? (
        <>
          <div className="space-y-3 px-4 py-4">
            <AlertBanner
              status="danger"
              title={`Deletion scheduled \u2014 ${getDaysUntil(deletionRequest.coolingEndsAt)} days remaining in cooling period.`}
            />
            {cancelDeletion.isError && (
              <AlertBanner
                status="danger"
                title={
                  cancelDeletion.error instanceof Error
                    ? cancelDeletion.error.message
                    : 'Failed to cancel deletion. Please try again.'
                }
              />
            )}
          </div>
          <SectionFooter>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => cancelDeletion.mutate()}
              disabled={cancelDeletion.isPending}
            >
              {cancelDeletion.isPending ? 'Canceling...' : 'Cancel Deletion'}
            </Button>
          </SectionFooter>
        </>
      ) : (
        <>
          {/* The dialog closes before the request is sent, so a failure has to be
              said here, in the section. The root-offboarding acknowledgement is a
              question, not a failure: its own dialog asks it. */}
          {requestDeletion.isError && !(requestDeletion.error instanceof RootOffboardingAckRequired) ? (
            <div className="px-4 py-4">
              <AlertBanner status="danger" title={deletionFailureMessage(requestDeletion.error)} />
            </div>
          ) : null}
          <SectionFooter>
            {/* The section's only action, so it carries the destructive fill. */}
            <Button type="button" size="sm" variant="destructive" onClick={() => setDialogOpen(true)}>
              <Trash2 aria-hidden="true" />
              Delete My Account
            </Button>
          </SectionFooter>
        </>
      )}

      {/* ── Confirmation Dialog ─────────────── */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>Delete Your Account?</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-3 pt-2">
                <p>Account deletion happens in three phases:</p>
                <ol className="list-inside list-decimal space-y-1.5 text-sm text-content-secondary">
                  <li>
                    <strong className="text-content">30-day cooling period</strong>{' '}
                    &mdash; You can cancel anytime and restore full access.
                  </li>
                  <li>
                    <strong className="text-content">6-month recovery window</strong>{' '}
                    &mdash; Your data is retained but your account is deactivated. Contact support to
                    recover.
                  </li>
                  <li>
                    <strong className="text-content">Permanent purge</strong> &mdash;
                    All personal data is permanently deleted.
                  </li>
                </ol>
                <div className="space-y-1.5 pt-2">
                  <Label htmlFor="delete-confirm-input">
                    Type <strong className="text-status-danger">DELETE</strong> to confirm
                  </Label>
                  <Input
                    id="delete-confirm-input"
                    type="text"
                    autoComplete="off"
                    value={confirmText}
                    onChange={(e) => setConfirmText(e.target.value)}
                    placeholder="DELETE"
                  />
                </div>
              </div>
            </DialogDescription>
          </DialogHeader>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDialogOpen(false);
                setConfirmText('');
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={confirmText !== 'DELETE' || requestDeletion.isPending}
              onClick={async () => {
                // Reset stale error state, then close the dialog before triggering
                // reauth so the outer dialog doesn't outlive the reauth promise.
                requestDeletion.reset();
                setDialogOpen(false);
                setConfirmText('');
                const confirmed = await triggerReauth();
                if (confirmed)
                  requestDeletion.mutate(false, {
                    onSuccess: () => {
                      setDialogOpen(false);
                      setConfirmText('');
                    },
                    onError: (err) => {
                      // Not a failure — the server is asking the user to
                      // confirm that this orphans their communities.
                      if (err instanceof RootOffboardingAckRequired) {
                        setRootOffboarding(err.communities);
                      }
                    },
                  });
              }}
            >
              {requestDeletion.isPending ? 'Requesting...' : 'Confirm Deletion'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* ── Root-offboarding acknowledgement (R3-03b / issue #924) ───────────
          Shown when the server returns 409: this user is the root manager of
          one or more communities, and deleting their account leaves those
          communities with nobody who can manage billing or the subscription.
          Deliberately an acknowledgement rather than a refusal — account
          deletion has to stay self-service for erasure requests. */}
      <Dialog
        open={rootOffboarding !== null}
        onOpenChange={(open) => {
          if (!open) setRootOffboarding(null);
        }}
      >
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>This leaves communities without a root manager</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-3 pt-2">
                <p>
                  You are the root manager of the{' '}
                  {(rootOffboarding?.length ?? 0) === 1 ? 'community' : 'communities'} below.
                  Deleting your account removes that role, and nobody will be able to
                  manage billing or the subscription until someone claims it.
                </p>
                <ul className="space-y-2">
                  {(rootOffboarding ?? []).map((c) => (
                    <li
                      key={c.communityId}
                      className="rounded-sm border border-edge px-3 py-2 text-sm"
                    >
                      <span className="font-medium text-content">{c.name}</span>
                      {c.hasSuccessor ? (
                        <span className="mt-0.5 block text-content-secondary">
                          A property manager here can claim the root role afterwards.
                        </span>
                      ) : (
                        /* No self-service recovery: reassignRootOp requires the
                           target to already be a property manager, so this one
                           needs a platform admin. Say so plainly. */
                        <span className="mt-0.5 block font-medium text-status-danger">
                          No property manager remains here — recovering this community
                          will require contacting support.
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                <p className="text-content-secondary">
                  You can transfer the root role to another property manager first if you
                  would rather not leave these communities unmanaged.
                </p>
              </div>
            </DialogDescription>
          </DialogHeader>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRootOffboarding(null)}>
              Go back
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={requestDeletion.isPending}
              onClick={() => {
                // Re-submit with the acknowledgement. Reauth already happened on
                // the first attempt, so it is not repeated here.
                requestDeletion.mutate(true, {
                  onSuccess: () => setRootOffboarding(null),
                  // Close this dialog so the failure shows in the section.
                  onError: () => setRootOffboarding(null),
                });
              }}
            >
              {requestDeletion.isPending ? 'Requesting...' : 'Delete anyway'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ReauthModal isOpen={reauthOpen} onCancel={reauthCancel} verify={reauthVerify} />
    </Section>
  );
}
