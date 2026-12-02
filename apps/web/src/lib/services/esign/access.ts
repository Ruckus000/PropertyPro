/**
 * E-sign service: the emailed code.
 *
 * With `requireCode` on, a signing link alone opens nothing. The signer asks for
 * a code, it goes to the address the request names, and the browser that enters
 * it gets a random token whose hash is kept on the signer's row. A link that
 * reached the wrong person, or the manager who can look it up, is then not
 * enough to read or sign as someone else.
 *
 * Guessing is bounded three ways: a code dies after `MAX_TRIES` wrong entries or
 * `ESIGN_CODE_MINUTES`, and a signer is locked out after `MAX_FAILURES` wrong
 * entries or `MAX_SENDS` codes until a manager sends one. So a link holder gets
 * at most 15 guesses at one in a million, however many codes they ask for.
 *
 * One browser at a time: a new verification replaces the last one's token.
 */
import crypto from 'node:crypto';
import { EsignCodeEmail } from '@propertypro/email';
import { createScopedClient, esignEvents, esignSigners } from '@propertypro/db';
import { and, eq } from '@propertypro/db/filters';
import { ESIGN_ACCESS_HOURS, ESIGN_CODE_MINUTES, ESIGN_CODE_RESEND_SECONDS } from '@propertypro/shared';
import { AppError, NotFoundError, UnprocessableEntityError } from '@/lib/api/errors';
import { type EsignSignerRecord, type EsignSubmissionRecord } from './types';
import { cleanSubject, sendWithDeadline } from './notifications';
import { logFailure } from './log';
import { clipUserAgent } from './text';

/** Wrong entries one code survives. */
export const MAX_TRIES = 5;
/** Wrong entries a signer may make, across codes, before only a manager can continue it. */
export const MAX_FAILURES = 15;
/** Codes a signer may ask for before only a manager can continue it. */
export const MAX_SENDS = 10;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

const LOCKED_OUT_MESSAGE =
  'Too many tries. For your security, only the person who sent this request can send you another code.';
const WRONG_CODE_MESSAGE = 'That code is not right. Check the email and try again.';
const DEAD_CODE_MESSAGE = 'That code no longer works. Ask for a new one.';

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
}

/** Bound to the signer, so one person's code is never another's hash. */
function hashCode(signer: Pick<EsignSignerRecord, 'externalId'>, code: string): string {
  return sha256(`esign-code:${signer.externalId}:${code}`);
}

/** Who this is asked of: everyone on the request, less anyone a manager let through. */
export function needsCode(
  submission: Pick<EsignSubmissionRecord, 'requireCode'>,
  signer: Pick<EsignSignerRecord, 'codeWaivedAt'>,
): boolean {
  return submission.requireCode === true && !signer.codeWaivedAt;
}

/** The token this browser holds is the one the right code was exchanged for, and is still good. */
export function hasAccess(
  signer: Pick<EsignSignerRecord, 'accessTokenHash' | 'accessExpiresAt'>,
  token: string | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!token || !signer.accessTokenHash || !signer.accessExpiresAt) return false;
  if (new Date(signer.accessExpiresAt).getTime() <= now.getTime()) return false;
  return sameHash(sha256(token), signer.accessTokenHash);
}

/** This browser may not read or sign: a code is asked for and has not been entered here. */
export function isLockedFor(
  submission: Pick<EsignSubmissionRecord, 'requireCode'>,
  signer: Pick<EsignSignerRecord, 'codeWaivedAt' | 'accessTokenHash' | 'accessExpiresAt'>,
  token: string | null | undefined,
): boolean {
  return needsCode(submission, signer) && !hasAccess(signer, token);
}

export function codeRequiredError(): AppError {
  return new AppError(
    'Enter the code we emailed you, then finish. What you filled in is still here.',
    403,
    'ESIGN_CODE_REQUIRED',
  );
}

/** How the person was identified, kept on their signature's event. */
export function identifiedBy(
  submission: Pick<EsignSubmissionRecord, 'requireCode'>,
  signer: Pick<EsignSignerRecord, 'codeWaivedAt'>,
): 'emailed_code' | 'code_waived' | 'link' {
  if (submission.requireCode !== true) return 'link';
  return signer.codeWaivedAt ? 'code_waived' : 'emailed_code';
}

/** Enough of an address to recognize as your own, not enough to learn it. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '•••';
  const first = at > 1 ? Array.from(email)[0] : '';
  return `${first}•••${email.slice(at)}`;
}

function isLockedOut(signer: Pick<EsignSignerRecord, 'codeFailures' | 'codeSends'>): boolean {
  return (signer.codeFailures ?? 0) >= MAX_FAILURES || (signer.codeSends ?? 0) >= MAX_SENDS;
}

export interface CodeState {
  /** This browser must enter a code before the document, or the signed copy, is shown. */
  required: boolean;
  sentTo: string;
  /** A code is out that could still be entered. */
  codeOut: boolean;
  /** Seconds before another may be asked for. */
  resendIn: number;
  /** Only the sender can continue this now. */
  lockedOut: boolean;
}

export function describeCode(signer: EsignSignerRecord, required: boolean, now: Date = new Date()): CodeState {
  const sentAt = signer.codeSentAt ? new Date(signer.codeSentAt).getTime() : null;
  return {
    required,
    sentTo: maskEmail(signer.email),
    codeOut: codeIsOut(signer, now),
    resendIn: sentAt === null ? 0 : Math.max(0, Math.ceil((sentAt + ESIGN_CODE_RESEND_SECONDS * 1000 - now.getTime()) / 1000)),
    // A code that is out may still be entered after the last send was used up.
    lockedOut:
      (signer.codeFailures ?? 0) >= MAX_FAILURES ||
      ((signer.codeSends ?? 0) >= MAX_SENDS && !codeIsOut(signer, now)),
  };
}

function codeIsOut(signer: EsignSignerRecord, now: Date): boolean {
  return (
    !!signer.codeHash &&
    !!signer.codeExpiresAt &&
    new Date(signer.codeExpiresAt).getTime() > now.getTime() &&
    (signer.codeAttempts ?? 0) < MAX_TRIES
  );
}

/** A code, its access token and its counters, all gone. Written wherever an address or a link changes. */
export const NO_CODE = {
  codeHash: null,
  codeExpiresAt: null,
  codeSentAt: null,
  codeAttempts: 0,
  codeSends: 0,
  codeFailures: 0,
  accessTokenHash: null,
  accessExpiresAt: null,
} as const;

export interface CodeEmailContext {
  communityName: string;
  documentName: string;
}

/** The row, locked, or a refusal when it is gone. */
async function lockSigner(
  tx: Pick<ReturnType<typeof createScopedClient>, 'selectFrom'>,
  signerId: number,
): Promise<EsignSignerRecord> {
  const rows = (await tx.selectFrom(esignSigners, {}, eq(esignSigners.id, signerId)).for('no key update')) as unknown[];
  if (rows.length === 0) throw new NotFoundError('Signer not found');
  return rows[0] as EsignSignerRecord;
}

/**
 * Make a code, store its hash, email it. `by: 'signer'` counts toward the
 * signer's own limit; a manager's resend clears the counters and the lockout,
 * because that is the way back in.
 *
 * The hash is committed before the email goes, so an email never carries a code
 * that does not exist. A code that could not be emailed is withdrawn.
 */
export async function issueCode(
  signer: Pick<EsignSignerRecord, 'id' | 'communityId' | 'submissionId'>,
  context: CodeEmailContext,
  by: { kind: 'signer'; ipAddress: string; userAgent: string } | { kind: 'manager'; userId: string },
  /** Re-checked under the row lock: the caller's read may be stale by then. */
  assertStill: (fresh: EsignSignerRecord) => void = () => undefined,
): Promise<{ sentTo: string }> {
  const scoped = createScopedClient(signer.communityId);
  const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
  const now = new Date();

  const fresh = await scoped.transaction(async (tx) => {
    const row = await lockSigner(tx, signer.id);
    assertStill(row);
    if (by.kind === 'signer' && isLockedOut(row)) {
      throw new AppError(LOCKED_OUT_MESSAGE, 422, 'ESIGN_CODE_LOCKED');
    }
    const { resendIn } = describeCode(row, true, now);
    if (resendIn > 0) {
      throw new AppError(
        `A code was just sent. You can send another in ${resendIn} second${resendIn === 1 ? '' : 's'}.`,
        422,
        'ESIGN_CODE_TOO_SOON',
      );
    }
    await tx.update(
      esignSigners,
      {
        codeHash: hashCode(row, code),
        codeExpiresAt: new Date(now.getTime() + ESIGN_CODE_MINUTES * MINUTE_MS),
        codeSentAt: now,
        codeAttempts: 0,
        ...(by.kind === 'signer' ? { codeSends: (row.codeSends ?? 0) + 1 } : { codeSends: 0, codeFailures: 0 }),
      },
      eq(esignSigners.id, row.id),
    );
    return row;
  });

  const sent = await sendWithDeadline({
    to: fresh.email,
    // Never the code itself: a subject is shown on lock screens and written to logs.
    subject: cleanSubject(`Your code to sign: ${context.documentName}`),
    category: 'transactional',
    react: EsignCodeEmail({
      branding: { communityName: context.communityName },
      signerName: fresh.name?.trim() || fresh.email,
      documentName: context.documentName,
      code,
      minutes: ESIGN_CODE_MINUTES,
    }),
  });

  await scoped
    .insert(esignEvents, {
      communityId: signer.communityId,
      submissionId: signer.submissionId,
      signerId: signer.id,
      eventType: sent ? 'code_sent' : 'code_send_failed',
      eventData: by.kind === 'manager' ? { by: by.userId } : {},
      ipAddress: by.kind === 'signer' ? by.ipAddress : null,
      userAgent: by.kind === 'signer' ? clipUserAgent(by.userAgent) : null,
    })
    .catch((error: unknown) => logFailure('[esign-service] could not record a code email', error));

  if (!sent) {
    await scoped
      .update(
        esignSigners,
        {
          codeHash: null,
          codeExpiresAt: null,
          // codeSentAt stays: it is the 60-second wait, and a slow provider may still deliver
          // this email, so a failure must not let a link holder send another at once.
          // A code nobody received is not one of the signer's.
          ...(by.kind === 'signer' ? { codeSends: fresh.codeSends ?? 0 } : {}),
        },
        and(eq(esignSigners.id, signer.id), eq(esignSigners.codeHash, hashCode(fresh, code))),
      )
      .catch((error: unknown) => logFailure('[esign-service] could not withdraw an unsent code', error));
    throw new AppError('The code could not be emailed. Try again in a minute.', 502, 'ESIGN_CODE_NOT_SENT');
  }
  return { sentTo: maskEmail(fresh.email) };
}

/**
 * Exchange the code for this browser's token. A wrong entry is counted and
 * recorded even though the caller is refused, so the count cannot be undone by
 * the refusal rolling it back.
 */
export async function redeemCode(
  signer: Pick<EsignSignerRecord, 'id' | 'communityId' | 'submissionId'>,
  code: string,
  meta: { ipAddress: string; userAgent: string },
  assertStill: (fresh: EsignSignerRecord) => void = () => undefined,
): Promise<{ token: string; expiresAt: Date }> {
  const scoped = createScopedClient(signer.communityId);
  const now = new Date();
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + ESIGN_ACCESS_HOURS * HOUR_MS);

  const outcome = await scoped.transaction(async (tx): Promise<'ok' | 'wrong' | 'dead' | 'locked'> => {
    const row = await lockSigner(tx, signer.id);
    assertStill(row);
    if ((row.codeFailures ?? 0) >= MAX_FAILURES) return 'locked';
    if (!codeIsOut(row, now)) return 'dead';

    const right = sameHash(hashCode(row, code), row.codeHash as string);
    const event = {
      communityId: signer.communityId,
      submissionId: signer.submissionId,
      signerId: signer.id,
      eventData: {},
      ipAddress: meta.ipAddress,
      userAgent: clipUserAgent(meta.userAgent),
    };
    if (!right) {
      const attempts = (row.codeAttempts ?? 0) + 1;
      const failures = (row.codeFailures ?? 0) + 1;
      await tx.update(
        esignSigners,
        { codeAttempts: attempts, codeFailures: failures },
        eq(esignSigners.id, row.id),
      );
      await tx.insert(esignEvents, { ...event, eventType: 'code_failed' });
      if (failures >= MAX_FAILURES) return 'locked';
      return attempts >= MAX_TRIES ? 'dead' : 'wrong';
    }
    await tx.update(
      esignSigners,
      { ...NO_CODE, accessTokenHash: sha256(token), accessExpiresAt: expiresAt },
      eq(esignSigners.id, row.id),
    );
    await tx.insert(esignEvents, { ...event, eventType: 'code_verified' });
    return 'ok';
  });

  if (outcome === 'locked') throw new AppError(LOCKED_OUT_MESSAGE, 422, 'ESIGN_CODE_LOCKED');
  if (outcome === 'dead') throw new AppError(DEAD_CODE_MESSAGE, 422, 'ESIGN_CODE_DEAD');
  if (outcome === 'wrong') throw new UnprocessableEntityError(WRONG_CODE_MESSAGE);
  return { token, expiresAt };
}
