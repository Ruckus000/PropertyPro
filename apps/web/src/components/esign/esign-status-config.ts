/**
 * E-sign status ICONS + event icons. Labels/variants come from the canonical
 * domain map in @/lib/constants/status (ESIGN_STATUS_CONFIG).
 */

import { ESIGN_STATUS_CONFIG } from '@/lib/constants/status';
import {
  Clock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Eye,
  Loader2,
  Ban,
  FileSignature,
  Send,
  Download,
  FolderCheck,
  Mail,
  MailX,
  KeyRound,
  ShieldCheck,
  ShieldOff,
  Pencil,
  CalendarClock,
  Link2,
} from 'lucide-react';

const STATUS_ICONS: Record<keyof typeof ESIGN_STATUS_CONFIG, typeof Clock> = {
  pending: Clock,
  processing: Loader2,
  processing_failed: AlertTriangle,
  opened: Eye,
  completed: CheckCircle2,
  declined: XCircle,
  expired: AlertTriangle,
  cancelled: Ban,
};

export interface EsignStatusConfigEntry {
  label: string;
  variant: (typeof ESIGN_STATUS_CONFIG)[keyof typeof ESIGN_STATUS_CONFIG]['variant'];
  icon: typeof Clock;
}

export const ESIGN_STATUS_DISPLAY: Record<string, EsignStatusConfigEntry> =
  Object.fromEntries(
    Object.entries(ESIGN_STATUS_CONFIG).map(([k, v]) => [
      k,
      { ...v, icon: STATUS_ICONS[k as keyof typeof ESIGN_STATUS_CONFIG] },
    ]),
  );

export const EVENT_ICONS: Record<string, typeof Clock> = {
  created: FileSignature,
  sent: Send,
  opened: Eye,
  signed: FileSignature,
  completed: CheckCircle2,
  declined: XCircle,
  expired: AlertTriangle,
  cancelled: Ban,
  reminder_sent: Send,
  signer_completed: CheckCircle2,
  submission_completed: CheckCircle2,
  submission_processing_failed: AlertTriangle,
  consent_given: CheckCircle2,
  verified: CheckCircle2,
  downloaded: Download,
  invitation_sent: Mail,
  invitation_failed: MailX,
  notice_sent: Mail,
  notice_failed: MailX,
  signed_copy_downloaded: Download,
  code_required: KeyRound,
  code_not_required: ShieldOff,
  code_sent: Mail,
  code_send_failed: MailX,
  code_failed: AlertTriangle,
  code_verified: ShieldCheck,
  code_waived: ShieldOff,
  code_waiver_removed: KeyRound,
  signer_corrected: Pencil,
  expiry_changed: CalendarClock,
  link_revealed: Link2,
  filed_in_documents: FolderCheck,
  filing_failed: AlertTriangle,
};

/**
 * Look up a status safely.
 *
 * `ESIGN_STATUS_DISPLAY` is built with `Object.fromEntries`, so it inherits
 * from `Object.prototype`. Every call site reads it as
 * `ESIGN_STATUS_DISPLAY[status] ?? DEFAULT` — and for a status of
 * `'constructor'`, `'toString'` or `'valueOf'` that lookup returns a truthy
 * INHERITED value, `??` never fires, `config.icon` is undefined, and rendering
 * `<Icon />` throws "Element type is invalid", blanking the subtree.
 *
 * `status` is a bare `string` off the API, and the signer row is about to
 * become a third caller. The same hazard was already fixed in
 * `packages/ui/src/constants/status.ts`; this mirrors it.
 */
export function esignStatusDisplay(status: string): EsignStatusConfigEntry {
  const own = Object.prototype.hasOwnProperty.call(ESIGN_STATUS_DISPLAY, status)
    ? ESIGN_STATUS_DISPLAY[status]
    : undefined;
  return own ?? (ESIGN_STATUS_DISPLAY['pending'] as EsignStatusConfigEntry);
}

export type EsignGlyphKind = 'not-started' | 'in-progress' | 'attention' | 'overdue' | 'done';

const REQUEST_GLYPH: Record<string, EsignGlyphKind> = {
  pending: 'in-progress',
  processing: 'in-progress',
  completed: 'done',
  cancelled: 'not-started',
  expired: 'overdue',
  declined: 'overdue',
  processing_failed: 'attention',
};

// A signer who has not acted yet has not started; one who opened it is under way.
const SIGNER_GLYPH: Record<string, EsignGlyphKind> = {
  pending: 'not-started',
  opened: 'in-progress',
  completed: 'done',
  declined: 'overdue',
};

const own = (table: Record<string, EsignGlyphKind>, key: string) =>
  Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;

/**
 * The status as a `StatusGlyph` reading: a kind plus its word in sentence case.
 * An unknown status keeps its raw word (and the neutral kind) rather than being
 * reported as something it is not.
 */
export function esignStatusGlyph(
  status: string,
  scope: 'request' | 'signer' = 'request',
): { kind: EsignGlyphKind; label: string } {
  const kind = own(scope === 'signer' ? SIGNER_GLYPH : REQUEST_GLYPH, status);
  if (!kind) return { kind: 'not-started', label: status };
  const label = Object.prototype.hasOwnProperty.call(ESIGN_STATUS_CONFIG, status)
    ? ESIGN_STATUS_CONFIG[status as keyof typeof ESIGN_STATUS_CONFIG].label
    : status;
  const words = label.replace(/_/g, ' ').toLowerCase();
  return { kind, label: words.charAt(0).toUpperCase() + words.slice(1) };
}

/**
 * A signer's word on a request. Once the request is closed, a signer who never
 * acted did not "wait": "Pending" would say something is still owed.
 */
export function esignSignerGlyph(
  requestStatus: string,
  signerStatus: string,
): { kind: EsignGlyphKind; label: string } {
  const closed = ['declined', 'cancelled', 'expired', 'completed'].includes(requestStatus);
  if (closed && (signerStatus === 'pending' || signerStatus === 'opened')) {
    return { kind: 'not-started', label: 'Not signed' };
  }
  return esignStatusGlyph(signerStatus, 'signer');
}
