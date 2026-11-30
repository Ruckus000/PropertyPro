/**
 * Can this PDF be signed? Answered the same way in the browser (the moment a
 * file is picked) and on the server (before a request is sent or a template is
 * saved), because the signing flow loads it with the same library.
 *
 * pdf-lib is imported on demand so it stays out of the first bundle.
 */
export const PDF_PASSWORD_MESSAGE =
  'This PDF is password-protected or restricted, so it cannot be signed. ' +
  'Save an unprotected copy (for example, print it to a new PDF) and upload that.';

export const PDF_UNREADABLE_MESSAGE =
  'We could not read this PDF. Open it on your computer to check it is not damaged, ' +
  'or save a fresh copy and upload that.';

/** A PDF the signing flow cannot finish; `message` is safe to show anyone. */
export class PdfCheckError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PdfCheckError';
  }
}

export async function checkPdfBytes(bytes: Uint8Array): Promise<{ pageCount: number }> {
  const { PDFDocument, EncryptedPDFError } = await import('pdf-lib');
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    return { pageCount: doc.getPageCount() };
  } catch (err) {
    // pdf-lib is compiled to ES5, where a subclass of Error is not `instanceof`
    // itself, so the message is the dependable signal.
    const encrypted =
      err instanceof EncryptedPDFError || (err instanceof Error && /encrypted/i.test(err.message));
    throw new PdfCheckError(encrypted ? PDF_PASSWORD_MESSAGE : PDF_UNREADABLE_MESSAGE);
  }
}
