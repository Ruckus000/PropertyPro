/**
 * Checks that must pass before a request is sent or a template is saved.
 *
 * Each one refuses something that would otherwise be accepted, emailed to
 * signers and only fail after they had signed: a PDF that cannot be flattened,
 * a field on a page the PDF does not have, a signer with nothing to fill in.
 * They live apart from the service so the routes can run the file checks (one
 * storage read) and the service can run the layout checks (no I/O).
 */
import { EncryptedPDFError } from 'pdf-lib';
import { deleteStorageObject, downloadStorageObject } from '@propertypro/db';
import type { EsignFieldsSchema } from '@propertypro/shared';
import { PDF_PASSWORD_MESSAGE, PDF_UNREADABLE_MESSAGE } from '@/lib/esign/pdf-check';
import { BadRequestError, UnprocessableEntityError, ValidationError } from '@/lib/api/errors';
import { dryRunFinalization } from '../esign-pdf-service';
import { ESIGN_PDF_MAX_BYTES, assertStreamsWithinBudget } from './pdf-streams';
import { formatErrorForLog } from '@propertypro/shared/observability';

/** What a PDF must start with. */
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-

function isPdf(bytes: Uint8Array): boolean {
  return bytes.byteLength >= PDF_MAGIC.length && PDF_MAGIC.every((byte, i) => bytes[i] === byte);
}

/**
 * Page count of a PDF the signing flow will be able to finish, or a refusal
 * that says why not. Finishing is rehearsed: the file is loaded, its form
 * flattened and saved exactly as finalizing will, so what cannot be finished
 * is found now and not after the signers have signed.
 */
export async function inspectPdfBytes(bytes: Uint8Array): Promise<{ pageCount: number }> {
  if (bytes.byteLength > ESIGN_PDF_MAX_BYTES) {
    throw new ValidationError(PDF_UNREADABLE_MESSAGE);
  }
  try {
    assertStreamsWithinBudget(bytes);
    return await dryRunFinalization(bytes);
  } catch (err) {
    // pdf-lib is compiled to ES5, where a subclass of Error is not `instanceof`
    // itself, so the message is the dependable signal.
    const encrypted =
      err instanceof EncryptedPDFError || (err instanceof Error && /encrypted/i.test(err.message));
    throw new ValidationError(encrypted ? PDF_PASSWORD_MESSAGE : PDF_UNREADABLE_MESSAGE);
  }
}

/**
 * Reads the stored file once and checks it: it is a PDF (an object that is not
 * is deleted, so it does not linger in storage) and `inspectPdfBytes` accepts it.
 */
export async function inspectStoredPdf(
  bucket: string,
  path: string,
  options: { deleteIfNotPdf?: boolean } = {},
): Promise<{ pageCount: number }> {
  let bytes: Uint8Array;
  try {
    bytes = await downloadStorageObject(bucket, path);
  } catch {
    throw new ValidationError(PDF_UNREADABLE_MESSAGE);
  }
  if (!isPdf(bytes)) {
    if (options.deleteIfNotPdf) {
      await deleteStorageObject(bucket, path).catch((error: unknown) => {
        console.error('[esign] could not delete an upload that is not a PDF', {
          bucket,
          path,
          error: formatErrorForLog(error),
        });
      });
    }
    throw new ValidationError('Uploaded file is not a valid PDF.');
  }
  return inspectPdfBytes(bytes);
}

/** A field's page is a zero-based index; every one must exist in the file. */
export function assertFieldsOnPages(schema: EsignFieldsSchema, pageCount: number): void {
  const stray = schema.fields.find((f) => f.page >= pageCount);
  if (stray) {
    throw new BadRequestError(
      `A field is placed on page ${stray.page + 1}, but this document has ${pageCount} ` +
        `page${pageCount === 1 ? '' : 's'}. Move or remove that field.`,
    );
  }
}

function normalizeRole(role: string): string {
  return role.trim().toLowerCase();
}

/** Returns the first role that appears twice, ignoring case and surrounding spaces. */
export function findDuplicateRole(roles: readonly string[]): string | null {
  const seen = new Set<string>();
  for (const role of roles) {
    const key = normalizeRole(role);
    if (seen.has(key)) return role.trim();
    seen.add(key);
  }
  return null;
}

export function assertRolesUnique(roles: readonly string[]): void {
  const dup = findDuplicateRole(roles);
  if (dup) {
    throw new BadRequestError(
      `Two signers have the role "${dup}". Give each signer a different role.`,
    );
  }
}

/**
 * A signer needs somewhere to sign. A signer whose role has no field can never
 * complete, and the request waits on them for ever.
 */
export function assertEverySignerHasAField(
  signers: ReadonlyArray<{ role: string; name?: string | null; email?: string }>,
  schema: EsignFieldsSchema,
): void {
  for (const signer of signers) {
    if (!schema.fields.some((f) => f.signerRole === signer.role)) {
      const who = signer.name?.trim() || signer.email || signer.role;
      throw new BadRequestError(`${who} has no field to fill in. Add one, or remove them.`);
    }
  }
}

/**
 * Every role the layout puts a field on needs a signer who holds it, or those
 * fields can never be filled (and a required one would stop the document ever
 * being finished).
 */
export function assertEveryFieldRoleHasASigner(
  signers: ReadonlyArray<{ role: string }>,
  schema: EsignFieldsSchema,
): void {
  const held = new Set(signers.map((signer) => signer.role));
  const orphan = schema.fields.find((field) => !held.has(field.signerRole));
  if (orphan) {
    throw new BadRequestError(
      `The "${orphan.signerRole}" role has fields to fill in but no signer. Add a signer for it, or remove its fields.`,
    );
  }
}

export function assertNotPastExpiry(expiresAt: string | undefined, now: Date = new Date()): void {
  if (expiresAt && new Date(expiresAt).getTime() <= now.getTime()) {
    throw new UnprocessableEntityError('The expiry date has already passed. Choose a later date.');
  }
}
