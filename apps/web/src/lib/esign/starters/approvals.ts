/**
 * The attorney gate for starter forms.
 *
 * An attorney approves one form's words for one kind of community, identified
 * by the wording fingerprint printed in the form's footer. A form whose current
 * words are not listed here is a draft: it is not offered to a real community,
 * and a send of it is refused. Demo communities see drafts, with "DRAFT:
 * wording not yet reviewed by an attorney" printed in the footer, so prospects
 * see the real thing and the truth about it (owner decision, 2026-12-05).
 *
 * To record an approval, add an entry with the fingerprint the attorney read
 * (from the footer of the PDF they reviewed) and the full hash of those words
 * (`wordingHash`). A test fails when an entry no
 * longer matches the form's words, so an approval can never quietly cover
 * words nobody approved.
 */
import type { CommunityType } from '@propertypro/shared';
import type { StarterDefinition } from './definitions';
import { wordingHash } from './fingerprint';

export interface StarterApproval {
  key: string;
  communityType: CommunityType;
  /** The footer's short fingerprint, as the attorney quoted it. */
  fingerprint: string;
  /** The full SHA-256 of the approved words (`wordingHash`). This is what is checked. */
  wordingHash: string;
  /** Who approved it, as the attorney signed off. */
  approvedBy: string;
  /** `YYYY-MM-DD`. */
  approvedOn: string;
}

/**
 * Empty until an attorney approves a form.
 *
 * ponytail: until then a real community sees no starter forms at all, and the
 * template builder has no way in to them; the "Starter forms" list on the
 * templates page is the only door. Trigger: the first entry added here.
 */
export const STARTER_APPROVALS: readonly StarterApproval[] = [];

/**
 * `approved` the current words are approved for this kind of community.
 * `draft`    not approved, but this is a demo community: offer it, marked as a draft.
 * `unavailable` not approved and not a demo: do not offer it.
 */
export type StarterAvailability = 'approved' | 'draft' | 'unavailable';

export function starterAvailability(
  definition: StarterDefinition,
  communityType: CommunityType,
  isDemo: boolean,
  approvals: readonly StarterApproval[] = STARTER_APPROVALS,
): StarterAvailability {
  if (!definition.types.includes(communityType)) return 'unavailable';
  const hash = wordingHash(definition, communityType);
  const approved = approvals.some(
    (approval) =>
      approval.key === definition.key && approval.communityType === communityType && approval.wordingHash === hash,
  );
  if (approved) return 'approved';
  return isDemo ? 'draft' : 'unavailable';
}
