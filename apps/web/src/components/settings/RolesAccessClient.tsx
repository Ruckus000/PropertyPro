'use client';

/**
 * Roles & access screen body (role-v3 Phase 2c). Root-only surface with four
 * sections, all driven by `useCommunityRoster`:
 *
 *  1. Current root + Transfer (typed-confirm, inline)
 *  2. Property managers (per-row revoke with inline confirm)
 *  3. Members (promote to property manager)
 *  4. Board designations (condo/HOA only — hidden for apartments)
 *
 * Each is a kit `Section` on the settings template (`roles-page.tsx` owns the
 * `PageLayout`). All `/api/v1` access goes through the hooks (never raw fetch
 * in this component) — `guard:component-api-calls`.
 */

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { CommunityType } from '@propertypro/shared';
import {
  Section,
  SectionError,
  SectionFooter,
  SectionHeader,
  SectionRow,
} from '@propertypro/ui/components/shared/section';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { AlertBanner } from '@/components/shared/alert-banner';
import { failureMessage } from '@/lib/api/failure-message';
import {
  useCommunityRoster,
  useAssignPropertyManager,
  useRevokePropertyManager,
  useTransferRoot,
  useSetDesignation,
  ADMIN_LIMIT_REACHED,
  type RosterMember,
  type BoardDesignation,
} from '@/hooks/use-role-management';

interface RolesAccessClientProps {
  communityId: number;
  communityType: CommunityType;
  currentRootUserId: string;
  communityName?: string;
}

/** A line of text inside a section: an empty list, or a hint under a row. */
function SectionNote({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-3 text-sm text-content-secondary">{children}</p>;
}

/** A mutation's failure or notice, drawn inside the section it belongs to. */
function SectionBanner({ children }: { children: React.ReactNode }) {
  return <div className="border-t border-edge px-4 py-3">{children}</div>;
}

/**
 * Focus for an inline confirm. While `activeId` is set, focus sits on the
 * confirm button; when it clears (Cancel, or the action was sent), focus goes
 * back to the trigger of the row that was open, so keyboard users are not
 * dropped on the page body.
 */
function useInlineConfirmFocus(activeId: string | null) {
  const triggers = useRef(new Map<string, HTMLElement>());
  const confirmRef = useRef<HTMLButtonElement>(null);
  const previous = useRef<string | null>(null);

  useEffect(() => {
    if (activeId) {
      confirmRef.current?.focus();
    } else if (previous.current) {
      triggers.current.get(previous.current)?.focus();
    }
    previous.current = activeId;
  }, [activeId]);

  const triggerRef = (id: string) => (el: HTMLElement | null) => {
    if (el) triggers.current.set(id, el);
    else triggers.current.delete(id);
  };
  return { confirmRef, triggerRef };
}

// ── Component ─────────────────────────────────────────────────────────────

export function RolesAccessClient({
  communityId,
  communityType,
  currentRootUserId,
  communityName,
}: RolesAccessClientProps) {
  const roster = useCommunityRoster(communityId);
  const { data, isLoading, isError, error, refetch } = roster;

  const { currentRoot, propertyManagers, members } = useMemo(() => {
    const all = data ?? [];
    return {
      currentRoot:
        all.find((m) => m.role === 'root_manager') ??
        ({ userId: currentRootUserId, fullName: 'You', role: 'root_manager' } as RosterMember),
      propertyManagers: all.filter((m) => m.role === 'property_manager'),
      members: all.filter((m) => m.role === 'resident'),
    };
  }, [data, currentRootUserId]);

  const showBoard = communityType !== 'apartment';

  if (isLoading) {
    // Mirror the final layout: four sections with a Board, three without.
    const skeletons = showBoard ? [0, 1, 2, 3] : [0, 1, 2];
    return (
      <div className="flex flex-col gap-5" data-testid="roles-access-loading">
        <span role="status" className="sr-only">
          Loading roles…
        </span>
        {skeletons.map((n) => (
          <Section key={n} data-testid="roles-access-skeleton" aria-hidden="true">
            <div className="space-y-2 px-4 py-3">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-4 w-2/3" />
            </div>
            <div className="px-4 pb-3">
              <Skeleton className="h-8 w-full" />
            </div>
          </Section>
        ))}
      </div>
    );
  }

  // Read the failure first: without the roster, no list below is true, and an
  // empty "No property managers yet" would tell a manager the wrong thing.
  if (isError && !data) {
    return (
      <Section>
        <SectionHeader title="Community roster" />
        <SectionError
          message={failureMessage(error, 'We couldn’t load the community roster. Please try again.')}
          onRetry={() => void refetch()}
        />
      </Section>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {isError && (
        // A background refresh failed but we still hold a roster: keep it on
        // screen and say it may be out of date, rather than blanking the page.
        <AlertBanner
          status="danger"
          variant="subtle"
          title="We couldn’t refresh the roster. What you see may be out of date."
          description={failureMessage(error, 'Please try again.')}
          action={
            <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>
              Try again
            </Button>
          }
        />
      )}

      <RootSection
        communityId={communityId}
        currentRoot={currentRoot}
        propertyManagers={propertyManagers}
        communityName={communityName}
      />

      <PropertyManagersSection communityId={communityId} propertyManagers={propertyManagers} />

      <MembersSection communityId={communityId} members={members} />

      {showBoard && <BoardSection communityId={communityId} members={members} />}
    </div>
  );
}

// ── 1. Current root + Transfer ────────────────────────────────────────────

function RootSection({
  communityId,
  currentRoot,
  propertyManagers,
  communityName,
}: {
  communityId: number;
  currentRoot: RosterMember;
  propertyManagers: RosterMember[];
  communityName?: string;
}) {
  const router = useRouter();
  const transfer = useTransferRoot(communityId);
  const [open, setOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const selectRef = useRef<HTMLSelectElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  // Opening the form puts focus on its first field; closing it (Cancel, or a
  // completed transfer) puts focus back on the button that opened it.
  useEffect(() => {
    if (open) selectRef.current?.focus();
    else if (wasOpen.current) triggerRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  // If we have the community name, require typing it; otherwise require TRANSFER.
  const confirmTarget = communityName?.trim() ? communityName.trim() : 'TRANSFER';
  const usingName = Boolean(communityName?.trim());
  const confirmMatches = confirmText.trim() === confirmTarget;
  const canConfirm = confirmMatches && selectedUserId.length > 0 && !transfer.isPending;

  function reset() {
    setOpen(false);
    setSelectedUserId('');
    setConfirmText('');
  }

  return (
    <Section aria-labelledby="roles-root">
      <SectionHeader
        id="roles-root"
        title="Root manager"
        description="The root manager controls role assignments for this community."
      />
      <SectionRow
        label={currentRoot.fullName}
        control={
          !open ? (
            <Button
              ref={triggerRef}
              type="button"
              variant="outline"
              onClick={() => setOpen(true)}
              disabled={propertyManagers.length === 0}
              data-testid="transfer-root-open"
            >
              Transfer root
            </Button>
          ) : undefined
        }
      />

      {propertyManagers.length === 0 && (
        <SectionNote>
          Promote a member to property manager before you can transfer the root role.
        </SectionNote>
      )}

      {transfer.isSuccess && (
        <SectionBanner>
          <AlertBanner
            status="success"
            variant="subtle"
            title="Root manager transferred. You are now a property manager."
          />
        </SectionBanner>
      )}

      {transfer.isError && (
        <SectionBanner>
          <AlertBanner
            status="danger"
            variant="subtle"
            title="We couldn’t transfer the root role"
            description={failureMessage(transfer.error, 'Please try again.')}
          />
        </SectionBanner>
      )}

      {open && (
        <div className="space-y-4 border-t border-edge px-4 py-3" data-testid="transfer-root-modal">
          <AlertBanner
            status="warning"
            variant="subtle"
            title="You will become a property manager."
            description="The selected property manager will become the new root manager. If you pay for this community's portfolio and are not root manager of another community in it, paying for the portfolio passes to them too. This cannot be undone by you afterward."
          />

          <div className="space-y-2">
            <Label htmlFor="transfer-root-target">New root manager</Label>
            <select
              ref={selectRef}
              id="transfer-root-target"
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              className="min-h-11 w-full rounded-sm border border-edge-control bg-surface-card px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus md:min-h-8"
              data-testid="transfer-root-select"
            >
              <option value="">Select a property manager…</option>
              {propertyManagers.map((pm) => (
                <option key={pm.userId} value={pm.userId}>
                  {pm.fullName}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="transfer-root-confirm">
              {usingName ? (
                <>
                  Type the community name <span className="font-semibold">{confirmTarget}</span> to
                  confirm
                </>
              ) : (
                <>
                  Type <span className="font-semibold">TRANSFER</span> to confirm
                </>
              )}
            </Label>
            <Input
              id="transfer-root-confirm"
              type="text"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              data-testid="transfer-root-confirm-input"
            />
          </div>
        </div>
      )}

      {open && (
        <SectionFooter>
          <Button type="button" variant="ghost" onClick={reset}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={!canConfirm}
            loading={transfer.isPending}
            onClick={() =>
              transfer.mutate(
                { toUserId: selectedUserId },
                {
                  onSuccess: () => {
                    // The caller is now a plain property manager: close the
                    // form and send them to the dashboard (the server page
                    // would redirect them there on reload anyway).
                    reset();
                    router.push(`/dashboard?communityId=${communityId}`);
                  },
                },
              )
            }
            data-testid="transfer-root-confirm"
          >
            Transfer root
          </Button>
        </SectionFooter>
      )}
    </Section>
  );
}

// ── 2. Property managers ──────────────────────────────────────────────────

function PropertyManagersSection({
  communityId,
  propertyManagers,
}: {
  communityId: number;
  propertyManagers: RosterMember[];
}) {
  const revoke = useRevokePropertyManager(communityId);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  // Track which row's revoke is in flight so only that row shows a spinner /
  // disables, instead of every row reacting to the shared mutation state.
  const [pendingRevokeId, setPendingRevokeId] = useState<string | null>(null);
  const { confirmRef, triggerRef } = useInlineConfirmFocus(confirmingId);
  const nameBase = useId();

  return (
    <Section aria-labelledby="roles-managers">
      <SectionHeader
        id="roles-managers"
        title="Property managers"
        description="Property managers help administer this community."
      />
      {propertyManagers.length === 0 ? (
        <SectionNote>No property managers yet.</SectionNote>
      ) : (
        propertyManagers.map((pm) => {
          const confirming = confirmingId === pm.userId;
          const nameId = `${nameBase}-${pm.userId}`;
          return (
            <SectionRow
              key={pm.userId}
              label={<span id={nameId}>{pm.fullName}</span>}
              description={confirming ? 'Revoke property manager?' : undefined}
              control={
                confirming ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      ref={confirmRef}
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={revoke.isPending}
                      aria-describedby={nameId}
                      onClick={() => {
                        setPendingRevokeId(pm.userId);
                        revoke.mutate(
                          { userId: pm.userId },
                          { onSettled: () => setPendingRevokeId(null) },
                        );
                        setConfirmingId(null);
                      }}
                      data-testid={`pm-revoke-confirm-${pm.userId}`}
                    >
                      Confirm
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-describedby={nameId}
                      onClick={() => setConfirmingId(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button
                    ref={triggerRef(pm.userId)}
                    type="button"
                    variant="outline"
                    size="sm"
                    loading={revoke.isPending && pendingRevokeId === pm.userId}
                    aria-describedby={nameId}
                    onClick={() => setConfirmingId(pm.userId)}
                    data-testid={`pm-revoke-${pm.userId}`}
                  >
                    Revoke
                  </Button>
                )
              }
            />
          );
        })
      )}

      {revoke.isError && (
        <SectionBanner>
          <AlertBanner
            status="danger"
            variant="subtle"
            title="We couldn’t update that property manager"
            description={failureMessage(revoke.error, 'Please try again.')}
          />
        </SectionBanner>
      )}
    </Section>
  );
}

// ── 3. Members ────────────────────────────────────────────────────────────

function MembersSection({
  communityId,
  members,
}: {
  communityId: number;
  members: RosterMember[];
}) {
  const assign = useAssignPropertyManager(communityId);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const nameBase = useId();

  return (
    <Section aria-labelledby="roles-members">
      <SectionHeader
        id="roles-members"
        title="Members"
        description="Promote a member to property manager to give them admin access."
      />
      {members.length === 0 ? (
        <SectionNote>No members to promote yet. Residents appear here once they join this community.</SectionNote>
      ) : (
        members.map((member) => {
          const nameId = `${nameBase}-${member.userId}`;
          return (
          <SectionRow
            key={member.userId}
            label={<span id={nameId}>{member.fullName}</span>}
            control={
              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={assign.isPending && pendingId === member.userId}
                aria-describedby={nameId}
                onClick={() => {
                  setPendingId(member.userId);
                  assign.mutate({ userId: member.userId });
                }}
                data-testid={`member-promote-${member.userId}`}
              >
                Promote to property manager
              </Button>
            }
          />
          );
        })
      )}

      {assign.isError && (
        <SectionBanner>
          {assign.error?.code === ADMIN_LIMIT_REACHED ? (
            // Plan admin cap hit — this is a billing decision, not a failure.
            // Offer the upgrade path (or remove-an-admin) rather than a red error.
            <AlertBanner
              status="warning"
              variant="subtle"
              title={
                assign.error.maxAdmins
                  ? `Your plan includes up to ${assign.error.maxAdmins} administrators`
                  : 'Administrator limit reached'
              }
              description="Remove a property manager above, or upgrade your plan to add another administrator."
              action={
                <Link
                  href={`/settings/billing?communityId=${communityId}`}
                  className="text-sm font-medium text-content-link underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                  data-testid="admin-limit-upgrade-link"
                >
                  View billing &amp; upgrade
                </Link>
              }
              data-testid="admin-limit-banner"
            />
          ) : (
            <AlertBanner
              status="danger"
              variant="subtle"
              title="We couldn’t promote that member"
              description={failureMessage(assign.error, 'Please try again.')}
            />
          )}
        </SectionBanner>
      )}
    </Section>
  );
}

// ── 4. Board designations (condo/HOA only) ────────────────────────────────

// The two board designations the root manager can assign. Defined once so the
// literal strings (the designations API contract values) live in a single
// place rather than being repeated across the section's buttons.
const PRESIDENT: BoardDesignation = 'board_president';
const MEMBER: BoardDesignation = 'board_member';

function BoardSection({
  communityId,
  members,
}: {
  communityId: number;
  members: RosterMember[];
}) {
  const setDesignation = useSetDesignation(communityId);
  // Per-target ack state: when a 409 came back, show the eligibility checkbox.
  // We remember the designation the user originally attempted so the ack
  // re-submit re-sends THAT designation (not a hard-coded one).
  const [ackNeededFor, setAckNeededFor] = useState<string | null>(null);
  const [ackDesignation, setAckDesignation] = useState<BoardDesignation>(MEMBER);
  const [ackChecked, setAckChecked] = useState(false);
  // Per-target inline confirm before assigning president. The roster does not
  // expose existing designations, so we cannot detect whether a president
  // already exists; we conservatively require a confirm step for EVERY
  // president assignment (the safe default for a possibly-reassigning action).
  const [reassignConfirmFor, setReassignConfirmFor] = useState<string | null>(null);
  // Which row's designation is being sent, so only that row shows a spinner.
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const { confirmRef, triggerRef } = useInlineConfirmFocus(reassignConfirmFor);
  const nameBase = useId();
  const busy = setDesignation.isPending;

  async function submit(
    userId: string,
    designation: BoardDesignation,
    acknowledgeNonOwner = false,
  ) {
    setPendingKey(`${userId}:${designation ?? 'clear'}`);
    try {
      const result = await setDesignation.mutateAsync({
        userId,
        designation,
        acknowledgeNonOwner,
      });
      if (!result.ok && result.reason === 'non_owner_requires_ack') {
        setAckNeededFor(userId);
        setAckDesignation(designation);
        setAckChecked(false);
      } else {
        setAckNeededFor(null);
        setAckChecked(false);
        setReassignConfirmFor(null);
      }
    } catch {
      // The failure banner below reads `setDesignation.error`; swallowing the
      // rejection here keeps it from also surfacing as an unhandled rejection.
      // Leave any open confirm where it is so the person can retry.
    } finally {
      setPendingKey(null);
    }
  }

  return (
    <Section aria-labelledby="roles-board">
      <SectionHeader
        id="roles-board"
        title="Board"
        description="Set board designations for members of this community."
      />
      <SectionBanner>
        <AlertBanner
          status="info"
          variant="subtle"
          title="Board eligibility is governed by your bylaws and Florida statute; PropertyPro records the designation you set and does not determine eligibility."
        />
      </SectionBanner>

      {members.length === 0 ? (
        <SectionNote>No members to designate yet. Board designations can be set once members join.</SectionNote>
      ) : (
        members.map((member) => {
          const needsAck = ackNeededFor === member.userId;
          const confirmingReassign = reassignConfirmFor === member.userId;
          const nameId = `${nameBase}-${member.userId}`;
          const sending = (d: BoardDesignation) =>
            busy && pendingKey === `${member.userId}:${d ?? 'clear'}`;
          return (
            <SectionRow
              key={member.userId}
              label={<span id={nameId}>{member.fullName}</span>}
              description={
                confirmingReassign
                  ? 'Assign as president? This replaces any current president.'
                  : undefined
              }
              control={
                <div className="flex flex-wrap items-center gap-2">
                  {confirmingReassign ? (
                    <>
                      <Button
                        ref={confirmRef}
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        loading={sending(PRESIDENT)}
                        aria-describedby={nameId}
                        onClick={() => submit(member.userId, PRESIDENT)}
                        data-testid={`board-president-confirm-${member.userId}`}
                      >
                        Confirm
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        aria-describedby={nameId}
                        onClick={() => setReassignConfirmFor(null)}
                      >
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        ref={triggerRef(member.userId)}
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-describedby={nameId}
                        onClick={() => setReassignConfirmFor(member.userId)}
                        data-testid={`board-president-${member.userId}`}
                      >
                        President
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        loading={sending(MEMBER)}
                        aria-describedby={nameId}
                        onClick={() => submit(member.userId, MEMBER)}
                        data-testid={`board-member-${member.userId}`}
                      >
                        Member
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        loading={sending(null)}
                        aria-describedby={nameId}
                        onClick={() => submit(member.userId, null)}
                        data-testid={`board-clear-${member.userId}`}
                      >
                        Clear
                      </Button>
                    </>
                  )}
                </div>
              }
            >
              {needsAck && (
                <div className="space-y-2 rounded-md border border-status-warning-border bg-status-warning-subtle p-3">
                  <div className="flex items-start gap-2">
                    <Checkbox
                      id={`board-ack-${member.userId}`}
                      checked={ackChecked}
                      onCheckedChange={(v) => setAckChecked(v === true)}
                      className="mt-0.5"
                      data-testid={`board-ack-${member.userId}`}
                    />
                    <Label htmlFor={`board-ack-${member.userId}`}>
                      I confirm this person is eligible per our bylaws.
                    </Label>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!ackChecked}
                    loading={setDesignation.isPending}
                    onClick={() => submit(member.userId, ackDesignation, true)}
                    data-testid={`board-ack-submit-${member.userId}`}
                  >
                    Confirm designation
                  </Button>
                </div>
              )}
            </SectionRow>
          );
        })
      )}

      {setDesignation.isError && (
        <SectionBanner>
          <AlertBanner
            status="danger"
            variant="subtle"
            title="We couldn’t update the designation"
            description={failureMessage(setDesignation.error, 'Please try again.')}
          />
        </SectionBanner>
      )}
    </Section>
  );
}

export default RolesAccessClient;
