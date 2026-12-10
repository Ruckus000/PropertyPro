'use client';

import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { toast } from 'sonner';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { MEETING_AGENDA_MAX_LENGTH } from '@/lib/meetings/agenda';
import { Card, CardHeader, CardDescription, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { useCreateMeeting, useMeeting, useUpdateMeeting } from '@/hooks/use-meetings';
import { buildMeetingNoticeWarning } from '@/lib/meetings/notice-warning';
import {
  utcDateToWallClockValue,
  wallClockValueToUtcIso,
} from '@/lib/utils/zoned-datetime';
import type { CommunityType } from '@propertypro/shared';

export type MeetingTypeOption = 'board' | 'annual' | 'special' | 'budget' | 'committee';

interface FormState {
  title: string;
  meetingType: MeetingTypeOption;
  startsAt: string;
  endsAt: string;
  location: string;
  agenda: string;
  /** Show the agenda on the public website (the portal always shows it). */
  agendaPublished: boolean;
  /** Either one makes the notice 14 days, even for a board meeting. */
  considersSpecialAssessment: boolean;
  considersUseRuleChange: boolean;
}

interface MeetingFormProps {
  communityId: number;
  communityTimezone: string;
  /** Drives the notice lead time — condos and HOAs are noticed differently. */
  communityType: CommunityType;
  meetingId?: number | null;
  /** New meetings only: the type to start on (the setup guide's per-type slots). */
  initialMeetingType?: MeetingTypeOption;
  onClose: () => void;
  onSuccess?: () => void;
}

const EMPTY_FORM: FormState = {
  title: '',
  meetingType: 'board',
  startsAt: '',
  endsAt: '',
  location: '',
  agenda: '',
  agendaPublished: true,
  considersSpecialAssessment: false,
  considersUseRuleChange: false,
};

function buildDefaultStart(): string {
  const nextHour = new Date();
  nextHour.setMinutes(0, 0, 0);
  nextHour.setHours(nextHour.getHours() + 1);
  const year = nextHour.getFullYear();
  const month = String(nextHour.getMonth() + 1).padStart(2, '0');
  const day = String(nextHour.getDate()).padStart(2, '0');
  const hour = String(nextHour.getHours()).padStart(2, '0');
  return `${year}-${month}-${day}T${hour}:00`;
}

const ONE_HOUR_MS = 60 * 60 * 1000;

/**
 * A `datetime-local` value as wall-clock milliseconds. Parsed as UTC on
 * purpose: the value is a time in the COMMUNITY's zone, so arithmetic on it must
 * not pass through the browser's zone and its DST jumps.
 */
function wallClockMs(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) {
    return null;
  }
  const [, year, month, day, hour, minute] = match.map(Number) as number[];
  return Date.UTC(year!, month! - 1, day!, hour!, minute!);
}

function formatWallClock(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16);
}

function addOneHour(value: string): string {
  const ms = wallClockMs(value);
  return ms === null ? '' : formatWallClock(ms + ONE_HOUR_MS);
}

/**
 * Where End goes when Start moves: it keeps the meeting's length, so moving a
 * meeting a week later moves its end a week later too. Without this, End stayed
 * on the old date and saving failed with "End time must be after the start
 * time". A missing or non-positive length falls back to one hour; a start that
 * does not parse yet (half-typed) leaves End alone.
 */
function followStart(previousStart: string, previousEnd: string, nextStart: string): string {
  const next = wallClockMs(nextStart);
  if (next === null) {
    return previousEnd;
  }
  const start = wallClockMs(previousStart);
  const end = wallClockMs(previousEnd);
  const length = start !== null && end !== null && end > start ? end - start : ONE_HOUR_MS;
  return formatWallClock(next + length);
}

function validateForm(state: FormState, isEditing: boolean): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!state.title.trim()) {
    errors.title = 'Title is required.';
  }
  if (!state.location.trim()) {
    errors.location = 'Location is required.';
  }
  if (!state.startsAt) {
    errors.startsAt = 'Start time is required.';
  }
  if (state.startsAt && !isEditing) {
    const startsAt = new Date(`${state.startsAt}:00`);
    if (!Number.isNaN(startsAt.getTime()) && startsAt.getTime() < Date.now()) {
      errors.startsAt = 'New meetings must start in the future.';
    }
  }
  if (state.endsAt && state.startsAt) {
    const startsAt = new Date(`${state.startsAt}:00`);
    const endsAt = new Date(`${state.endsAt}:00`);
    if (endsAt.getTime() <= startsAt.getTime()) {
      errors.endsAt = 'End time must be after the start time.';
    }
  }

  return errors;
}

/**
 * `null` for an incomplete or unparseable start — the field-level validator
 * owns those, and a half-typed date must not produce a compliance claim.
 */
function buildLiveNoticeWarning(
  state: FormState,
  communityTimezone: string,
  communityType: CommunityType,
) {
  if (!state.startsAt) {
    return null;
  }
  try {
    const startsAt = new Date(wallClockValueToUtcIso(state.startsAt, communityTimezone));
    if (Number.isNaN(startsAt.getTime())) {
      return null;
    }
    return buildMeetingNoticeWarning({
      startsAt,
      meetingType: state.meetingType,
      communityType,
      flags: state,
      now: new Date(),
    });
  } catch {
    return null;
  }
}

export function MeetingForm({
  communityId,
  communityTimezone,
  communityType,
  meetingId,
  initialMeetingType,
  onClose,
  onSuccess,
}: MeetingFormProps) {
  const isEditing = meetingId !== null && meetingId !== undefined;
  const detailQuery = useMeeting(communityId, meetingId ?? null);
  const createMutation = useCreateMeeting(communityId);
  const updateMutation = useUpdateMeeting(communityId);

  const [formState, setFormState] = useState<FormState>(() => {
    const startsAt = buildDefaultStart();
    return {
      ...EMPTY_FORM,
      meetingType: initialMeetingType ?? EMPTY_FORM.meetingType,
      startsAt,
      endsAt: addOneHour(startsAt),
    };
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [loadedMeetingId, setLoadedMeetingId] = useState<number | null>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!detailQuery.data || !isEditing || detailQuery.data.id === loadedMeetingId) {
      return;
    }

    const startsAt = utcDateToWallClockValue(
      new Date(detailQuery.data.startsAt),
      communityTimezone,
    );
    const endsAt = detailQuery.data.endsAt
      ? utcDateToWallClockValue(new Date(detailQuery.data.endsAt), communityTimezone)
      : addOneHour(startsAt);

    setFormState({
      title: detailQuery.data.title,
      meetingType: detailQuery.data.meetingType as MeetingTypeOption,
      startsAt,
      endsAt,
      location: detailQuery.data.location,
      agenda: detailQuery.data.agenda ?? '',
      agendaPublished: detailQuery.data.agendaPublished,
      considersSpecialAssessment: detailQuery.data.considersSpecialAssessment,
      considersUseRuleChange: detailQuery.data.considersUseRuleChange,
    });
    setLoadedMeetingId(detailQuery.data.id);
  }, [communityTimezone, detailQuery.data, isEditing, loadedMeetingId]);

  const isSubmitting = createMutation.isPending || updateMutation.isPending;

  /**
   * The same warning the API returns, computed live so it is readable.
   *
   * Not a second copy of the rule — `buildMeetingNoticeWarning` is the one the
   * route calls, so the two can never disagree. It runs here as well because
   * the API's copy arrives with the success response, and this form closes
   * 400ms later; a warning nobody can finish reading is not a warning. Shown
   * while the date is still being chosen, it is something the board can act on.
   */
  const noticeWarning = buildLiveNoticeWarning(
    formState,
    communityTimezone,
    communityType,
  );

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setSuccessMessage(null);

    const nextErrors = validateForm(formState, isEditing);
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    const payload = {
      title: formState.title.trim(),
      meetingType: formState.meetingType,
      startsAt: wallClockValueToUtcIso(formState.startsAt, communityTimezone),
      endsAt: formState.endsAt
        ? wallClockValueToUtcIso(formState.endsAt, communityTimezone)
        : null,
      location: formState.location.trim(),
      // Blank sends null, which clears a saved agenda on edit.
      agenda: formState.agenda.trim() || null,
      agendaPublished: formState.agendaPublished,
      considersSpecialAssessment: formState.considersSpecialAssessment,
      considersUseRuleChange: formState.considersUseRuleChange,
    };

    try {
      const verb = isEditing && meetingId ? 'updated' : 'created';
      const result =
        isEditing && meetingId
          ? await updateMutation.mutateAsync({ id: meetingId, ...payload })
          : await createMutation.mutateAsync(payload);

      setSuccessMessage(`Meeting ${verb}.`);
      if (result.warnings.length > 0) {
        // The form is about to close, so this has to outlive it. Long-lived and
        // dismiss-only: a compliance warning that auto-hides in four seconds is
        // one the board can honestly say it never saw.
        toast.warning(`Meeting ${verb} — notice window missed`, {
          description: result.warnings.map((warning) => warning.message).join(' '),
          duration: Infinity,
          closeButton: true,
        });
      } else {
        toast.success(`Meeting ${verb}.`);
      }

      window.setTimeout(() => {
        onSuccess?.();
        onClose();
      }, 400);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Unable to save meeting.');
    }
  }

  function updateField<Key extends keyof FormState>(key: Key, value: FormState[Key]) {
    setFormState((current) => {
      const nextState = { ...current, [key]: value };

      if (key === 'startsAt') {
        nextState.endsAt = followStart(current.startsAt, current.endsAt, String(value));
      }

      return nextState;
    });
    setFieldErrors((current) => {
      if (!current[key]) {
        return current;
      }

      const nextErrors = { ...current };
      delete nextErrors[key];
      return nextErrors;
    });
  }

  return (
    <Dialog.Root
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isSubmitting) {
          onClose();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 px-4 py-6 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        {/*
          Scrolls, and centres with `my-auto` on the card rather than
          `items-center`. A flex-centred box taller than the window overflows
          upward, past the top, where no scroll can reach it: on a 720px-high
          screen the Title field was unreachable once the form grew.
        */}
        <Dialog.Content
          className={cn(
            'fixed inset-0 z-50 flex justify-center overflow-y-auto px-4 py-6 outline-none focus:outline-none',
            'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
          )}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            titleInputRef.current?.focus();
          }}
          onPointerDownOutside={(event) => {
            if (isSubmitting) {
              event.preventDefault();
            }
          }}
          onEscapeKeyDown={(event) => {
            if (isSubmitting) {
              event.preventDefault();
            }
          }}
        >
      <Card
        className="my-auto h-fit w-full max-w-2xl overflow-hidden bg-[var(--surface-card)] shadow-[var(--elevation-e3)]"
      >
        <CardHeader className="flex-row items-center justify-between space-y-0 border-b border-edge-subtle">
          <div className="flex items-center justify-between gap-4">
            <div>
              {/*
                Renders Radix's default <h2>. It previously used
                `asChild` + <CardTitle>, and CardTitle renders a <div> — which
                silently downgraded the dialog title out of the heading tree, so
                the modal had no heading at all. The canonical `ui/dialog.tsx`
                DialogTitle renders the primitive directly for exactly this
                reason; these hand-rolled Radix dialogs were the only two
                exceptions in the app. Classes are CardTitle's verbatim, so this
                is a semantics-only change with no visual difference (Tailwind
                preflight already zeroes heading margin/size).
              */}
              <Dialog.Title className="font-semibold leading-none tracking-tight">
                {isEditing ? 'Edit Meeting' : 'Create Meeting'}
              </Dialog.Title>
              <Dialog.Description asChild>
                <CardDescription>
                  Meetings are stored in UTC and shown in {communityTimezone}.
                </CardDescription>
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-[var(--radius-sm)] p-2 text-[var(--text-tertiary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-secondary)]"
                disabled={isSubmitting}
              >
                <X size={18} />
              </button>
            </Dialog.Close>
          </div>
        </CardHeader>
        <CardContent>
          {isEditing && detailQuery.isLoading ? (
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-4 py-8 text-center text-sm text-[var(--text-secondary)]">
              Loading meeting details...
            </div>
          ) : (
            <form className="space-y-5" onSubmit={handleSubmit}>
              <div className="grid gap-5 md:grid-cols-2">
                <label className="flex flex-col gap-2">
                  <span className="text-sm font-medium text-[var(--text-primary)]">Title</span>
                  <input
                    ref={titleInputRef}
                    type="text"
                    value={formState.title}
                    onChange={(event) => updateField('title', event.target.value)}
                    className="h-10 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--surface-page)] px-3 text-sm text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--focus-ring-color)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring-color)]/20"
                    maxLength={200}
                  />
                  {fieldErrors.title ? (
                    <span className="text-xs text-[var(--status-danger)]">{fieldErrors.title}</span>
                  ) : null}
                </label>

                <label className="flex flex-col gap-2">
                  <span className="text-sm font-medium text-[var(--text-primary)]">Meeting Type</span>
                  <select
                    value={formState.meetingType}
                    onChange={(event) => updateField('meetingType', event.target.value as MeetingTypeOption)}
                    className="h-10 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--surface-page)] px-3 text-sm text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--focus-ring-color)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring-color)]/20"
                  >
                    <option value="board">Board</option>
                    <option value="annual">Annual</option>
                    <option value="special">Special</option>
                    <option value="budget">Budget</option>
                    <option value="committee">Committee</option>
                  </select>
                </label>

                <label className="flex flex-col gap-2">
                  <span className="text-sm font-medium text-[var(--text-primary)]">Start</span>
                  <input
                    type="datetime-local"
                    value={formState.startsAt}
                    onChange={(event) => updateField('startsAt', event.target.value)}
                    className="h-10 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--surface-page)] px-3 text-sm text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--focus-ring-color)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring-color)]/20"
                  />
                  {fieldErrors.startsAt ? (
                    <span className="text-xs text-[var(--status-danger)]">{fieldErrors.startsAt}</span>
                  ) : null}
                </label>

                <label className="flex flex-col gap-2">
                  <span className="text-sm font-medium text-[var(--text-primary)]">End</span>
                  <input
                    type="datetime-local"
                    value={formState.endsAt}
                    onChange={(event) => updateField('endsAt', event.target.value)}
                    className="h-10 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--surface-page)] px-3 text-sm text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--focus-ring-color)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring-color)]/20"
                  />
                  {fieldErrors.endsAt ? (
                    <span className="text-xs text-[var(--status-danger)]">{fieldErrors.endsAt}</span>
                  ) : (
                    <span className="text-xs text-[var(--text-tertiary)]">Optional. Moves with the start, keeping the meeting&apos;s length.</span>
                  )}
                </label>
              </div>

              {/*
                Placed after the grid rather than under the Start field: the
                warning depends on the start time AND the meeting type (a board
                meeting gets 48 hours where an annual meeting gets 14 days), and
                a full-width block inside a two-column grid would push End onto
                its own row.

                `role="status"`, not `role="alert"` — it appears while the user
                is still typing a date. An assertive live region would interrupt
                a screen-reader user mid-field on every keystroke.
              */}
              {/*
                Before the notice warning on purpose: ticking either box turns
                a 48-hour board meeting into a 14-day one, and the warning just
                below updates with it. Apartments have no statutory notice.
              */}
              {communityType === 'apartment' ? null : (
                <fieldset className="flex flex-col gap-1">
                  <legend className="mb-1 text-sm font-medium text-content">This meeting will consider</legend>
                  <label
                    htmlFor="meeting-considers-special-assessment"
                    className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-content md:min-h-0"
                  >
                    <Checkbox
                      id="meeting-considers-special-assessment"
                      aria-describedby="meeting-flags-hint"
                      checked={formState.considersSpecialAssessment}
                      onCheckedChange={(checked) => updateField('considersSpecialAssessment', checked === true)}
                    />
                    A special assessment
                  </label>
                  <label
                    htmlFor="meeting-considers-use-rule-change"
                    className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-content md:min-h-0"
                  >
                    <Checkbox
                      id="meeting-considers-use-rule-change"
                      aria-describedby="meeting-flags-hint"
                      checked={formState.considersUseRuleChange}
                      onCheckedChange={(checked) => updateField('considersUseRuleChange', checked === true)}
                    />
                    {communityType === 'hoa_720'
                      ? 'A change to the rules on how lots are used'
                      : 'A change to the rules on how units are used'}
                  </label>
                  <span id="meeting-flags-hint" className="text-xs text-content-tertiary">
                    Either one needs 14 days&apos; notice, even at a board meeting, sent to every owner as well as
                    posted.
                    {formState.considersSpecialAssessment
                      ? ' The notice must also say that assessments will be considered, what they are for, and their estimated cost. Put that in the agenda.'
                      : null}
                  </span>
                </fieldset>
              )}

              {noticeWarning ? (
                <div
                  role="status"
                  data-testid="meeting-notice-window-warning"
                  className="rounded-[var(--radius-md)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3 py-2 text-sm text-[var(--status-warning)]"
                >
                  {noticeWarning.message}
                </div>
              ) : null}

              <label className="flex flex-col gap-2">
                <span className="text-sm font-medium text-[var(--text-primary)]">Location</span>
                <input
                  type="text"
                  value={formState.location}
                  onChange={(event) => updateField('location', event.target.value)}
                  className="h-10 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--surface-page)] px-3 text-sm text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--focus-ring-color)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring-color)]/20"
                  maxLength={200}
                />
                {fieldErrors.location ? (
                  <span className="text-xs text-[var(--status-danger)]">{fieldErrors.location}</span>
                ) : null}
              </label>

              <div className="flex flex-col gap-2">
                <label htmlFor="meeting-agenda" className="text-sm font-medium text-content">
                  Agenda
                </label>
                <Textarea
                  id="meeting-agenda"
                  aria-describedby="meeting-agenda-hint"
                  value={formState.agenda}
                  onChange={(event) => updateField('agenda', event.target.value)}
                  maxLength={MEETING_AGENDA_MAX_LENGTH}
                  rows={5}
                  placeholder={'1. Call to order\n2. Approve prior minutes\n3. ...'}
                />
                <span id="meeting-agenda-hint" className="text-xs text-content-tertiary">
                  Optional. Shown with this meeting in the portal, and on your website unless you turn that
                  off below.
                  {communityType === 'apartment'
                    ? null
                    : ' Florida law requires the agenda to be posted with the notice.'}
                </span>
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="meeting-agenda-published"
                  className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium text-content md:min-h-0"
                >
                  <Checkbox
                    id="meeting-agenda-published"
                    aria-describedby="meeting-agenda-published-hint"
                    checked={formState.agendaPublished}
                    onCheckedChange={(checked) => updateField('agendaPublished', checked === true)}
                  />
                  Show the agenda on the public website
                </label>
                <span id="meeting-agenda-published-hint" className="text-xs text-content-tertiary">
                  {formState.agendaPublished
                    ? 'Anyone can read it, and search engines can find it.'
                    : 'Only people signed in to the portal, owners and tenants, see this agenda. The meeting itself is still listed on the website.'}
                </span>
              </div>

              {formError ? (
                <div className="rounded-[var(--radius-md)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-sm text-[var(--status-danger)]">
                  {formError}
                </div>
              ) : null}

              {successMessage ? (
                <div className="rounded-[var(--radius-md)] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-3 py-2 text-sm text-[var(--status-success)]">
                  {successMessage}
                </div>
              ) : null}

              <div className="flex flex-col gap-3 border-t border-[var(--border-subtle)] pt-4 sm:flex-row sm:justify-end">
                <Button type="button" variant="ghost" onClick={onClose} disabled={isSubmitting}>
                  Cancel
                </Button>
                <Button type="submit" loading={isSubmitting}>
                  {isEditing ? 'Save Changes' : 'Create Meeting'}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
