/**
 * When a request needs a manager to finish it, and what to tell them.
 *
 * Signing and finishing the document are separate steps. The signatures are
 * already saved by the time finishing fails or stalls, so the manager's only
 * move is to run the second step again; this says when that move exists.
 */
const STUCK_AFTER_MS = 2 * 60 * 1000;

/** True when a request can never finish on its own: the finish failed, or has hung past the wait. */
export function isStuckRequest(
  submission: { status: string; effectiveStatus?: string; updatedAt: Date | string },
  now: number = Date.now(),
): boolean {
  const status = submission.effectiveStatus ?? submission.status;
  if (status === 'processing_failed') return true;
  return (
    status === 'processing' && now - new Date(submission.updatedAt).getTime() > STUCK_AFTER_MS
  );
}

export function finalizeReason(
  submission: { status: string; effectiveStatus?: string; updatedAt: Date | string },
  signers: ReadonlyArray<{ status: string }>,
  now: number = Date.now(),
): string | null {
  const status = submission.effectiveStatus ?? submission.status;

  if (status === 'processing_failed') {
    return 'Everyone has signed, but the signed document could not be finished. Their signatures are saved.';
  }
  if (isStuckRequest(submission, now)) {
    return 'The signed document is taking longer than it should to finish. Their signatures are saved.';
  }
  // The stored status decides here: a request whose last signature came in
  // before its expiry date still needs finishing even once the clock has
  // marked it expired.
  if (
    submission.status === 'pending' &&
    signers.length > 0 &&
    signers.every((s) => s.status === 'completed')
  ) {
    return 'Everyone has signed, but the signed document was never finished. Their signatures are saved.';
  }
  return null;
}

/**
 * A completed request whose signed PDF is not in Documents: filing failed, or the
 * request completed before filing existed. Running the finish step again files it.
 */
export function filingReason(submission: { status: string; linkedDocumentId?: number | null }): string | null {
  return submission.status === 'completed' && submission.linkedDocumentId === null
    ? 'Everyone has signed and the signed document is ready, but it is not filed in Documents yet.'
    : null;
}
