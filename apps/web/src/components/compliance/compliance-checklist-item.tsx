import type { ChecklistClock, ComplianceStatus } from "@/lib/utils/compliance-calculator";
import type { MeetingNoticeSummary } from "@/lib/compliance/meeting-notice-status";
import type { MeetingMinutesSummary } from "@/lib/compliance/meeting-minutes-status";

export interface ChecklistItemData {
  id: number;
  templateKey: string;
  title: string;
  description?: string | null;
  category: string;
  statuteReference?: string | null;
  documentId?: number | null;
  documentPostedAt?: string | null; // ISO string
  /** The linked file's state; see `withDerivedStatus` in the compliance route. */
  documentState?: 'posted' | 'draft' | 'deleted' | null;
  deadline?: string | null; // ISO string
  rollingWindow?: { months: number } | null;
  isConditional?: boolean;
  isApplicable?: boolean;
  /**
   * Why the item was marked "doesn't apply", in the manager's words (1-200
   * characters). Null for an applicable item and for any item marked before
   * reasons were recorded.
   */
  notApplicableReason?: string | null;
  /**
   * The document automatic linking attached, if it ever did. The item counts as
   * auto-linked only while `documentId` equals it: a later manual relink or
   * unlink moves `documentId` and leaves this behind. Check that it is non-null
   * first, because two nulls are equal.
   */
  autoLinkedDocumentId?: number | null;
  /**
   * Meeting-notice rows only: the per-meeting result that decided `status`
   * (see `meeting-notice-status.ts`). Absent when the meetings said nothing
   * yet and the row kept its document-based status.
   */
  meetingNotices?: MeetingNoticeSummary | null;
  /**
   * Minutes rows only: the per-board-meeting result that decided `status`
   * (see `meeting-minutes-status.ts`). Absent when no board meeting was held
   * in the window and the row kept its document-based status.
   */
  meetingMinutes?: MeetingMinutesSummary | null;
  /** The item's clock in the closed state set; see `calculateComplianceClock`. */
  clock?: ChecklistClock;
  status: ComplianceStatus;
}
