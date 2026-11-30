/**
 * The checks that refuse a request or template before anyone is emailed.
 * pdf-lib is real here: the point is what it does with an encrypted or damaged
 * file, which no stand-in could tell us.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { PDFDocument, PDFHexString, PDFName } from 'pdf-lib';
import { deflateSync } from 'node:zlib';

const { downloadMock } = vi.hoisted(() => ({ downloadMock: vi.fn() }));
const { deleteMock } = vi.hoisted(() => ({ deleteMock: vi.fn() }));
vi.mock('@propertypro/db', () => ({ downloadStorageObject: downloadMock, deleteStorageObject: deleteMock }));

import {
  assertEveryFieldRoleHasASigner,
  assertEverySignerHasAField,
  assertFieldsOnPages,
  assertNotPastExpiry,
  assertRolesUnique,
  findDuplicateRole,
  inspectPdfBytes,
  inspectStoredPdf,
} from '../../src/lib/services/esign/send-checks';
import type { EsignFieldsSchema } from '@propertypro/shared';

async function pdf(pages: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) doc.addPage();
  return doc.save();
}

/** A file that declares itself encrypted, which is how a password or owner-restricted PDF presents. */
async function encryptedPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage();
  doc.context.trailerInfo.Encrypt = doc.context.register(doc.context.obj({ Filter: 'Standard' }));
  return doc.save();
}

const schema = (pages: number[], roles = ['owner']): EsignFieldsSchema => ({
  version: 1,
  signerRoles: roles,
  fields: pages.map((page, i) => ({
    id: `f${i}`,
    type: 'text',
    signerRole: roles[0]!,
    page,
    x: 1,
    y: 1,
    width: 10,
    height: 5,
    required: true,
  })),
});

beforeEach(() => {
  vi.clearAllMocks();
  deleteMock.mockResolvedValue(undefined);
});

describe('inspectPdfBytes', () => {
  it('reads the page count of a PDF it can flatten', async () => {
    await expect(inspectPdfBytes(await pdf(3))).resolves.toEqual({ pageCount: 3 });
  });

  it('refuses an encrypted PDF and says it is password-protected', async () => {
    await expect(inspectPdfBytes(await encryptedPdf())).rejects.toThrow(/password-protected/);
  });

  it('refuses a damaged file and says it could not be read', async () => {
    await expect(inspectPdfBytes(new TextEncoder().encode('%PDF-1.7 not really'))).rejects.toThrow(
      /We could not read this PDF/,
    );
  });
});

describe('inspectPdfBytes: what finalizing would choke on', () => {
  /** A file shaped like a PDF whose one object stream inflates to `inflated` bytes. */
  const withObjectStream = (inflated: number, extraDict = '/Length 0') => {
    const data = deflateSync(Buffer.alloc(inflated));
    const dict = extraDict === '/Length 0' ? `/Length ${data.length}` : extraDict;
    return Buffer.concat([
      Buffer.from(`%PDF-1.5\n1 0 obj\n<< /Type /ObjStm /N 1 /First 5 /Filter /FlateDecode ${dict} >>\nstream\n`),
      data,
      Buffer.from('\nendstream\nendobj\n%%EOF\n'),
    ]);
  };

  it('refuses an object stream that inflates past the limit, before pdf-lib parses it', async () => {
    const load = vi.spyOn(PDFDocument, 'load');
    await expect(inspectPdfBytes(withObjectStream(70 * 1024 * 1024))).rejects.toThrow(/We could not read this PDF/);
    expect(load).not.toHaveBeenCalled();
    load.mockRestore();
  });

  it('counts every stream against one budget, so many small bombs add up', async () => {
    const one = withObjectStream(30 * 1024 * 1024);
    const three = Buffer.concat([one, one, one]);
    const load = vi.spyOn(PDFDocument, 'load');
    await expect(inspectPdfBytes(three)).rejects.toThrow(/We could not read this PDF/);
    expect(load).not.toHaveBeenCalled();
    load.mockRestore();
  });

  it('finds the stream by its end marker when its length is an indirect reference', async () => {
    const load = vi.spyOn(PDFDocument, 'load');
    await expect(inspectPdfBytes(withObjectStream(70 * 1024 * 1024, '/Length 9 0 R'))).rejects.toThrow(/We could not read this PDF/);
    expect(load).not.toHaveBeenCalled();
    load.mockRestore();
  });

  it('refuses a file over 50 MB without parsing it', async () => {
    const load = vi.spyOn(PDFDocument, 'load');
    await expect(inspectPdfBytes(new Uint8Array(50 * 1024 * 1024 + 1))).rejects.toThrow(/We could not read this PDF/);
    expect(load).not.toHaveBeenCalled();
    load.mockRestore();
  });

  it('accepts a normal PDF saved with object streams', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    await expect(inspectPdfBytes(await doc.save({ useObjectStreams: true }))).resolves.toEqual({ pageCount: 1 });
  });

  it('accepts a form it cannot flatten, because finalizing saves it without redrawing', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    const field = doc.getForm().createTextField('city');
    field.addToPage(page, { x: 50, y: 700, width: 200, height: 20 });
    field.acroField.dict.set(PDFName.of('V'), PDFHexString.fromText('Łódź'));
    for (const widget of field.acroField.getWidgets()) widget.dict.delete(PDFName.of('AP'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(inspectPdfBytes(await doc.save({ updateFieldAppearances: false }))).resolves.toEqual({ pageCount: 1 });
    warn.mockRestore();
  });

  it('refuses a file that loads but cannot be saved, which would fail after everyone had signed', async () => {
    const bytes = await pdf(1);
    const save = vi.spyOn(PDFDocument.prototype, 'save').mockRejectedValue(new Error('cannot save'));
    await expect(inspectPdfBytes(bytes)).rejects.toThrow(/We could not read this PDF/);
    expect(save).toHaveBeenCalledWith({ updateFieldAppearances: false });
    save.mockRestore();
  });
});

describe('inspectStoredPdf', () => {
  it('reads from the bucket and inspects what it finds', async () => {
    downloadMock.mockResolvedValueOnce(await pdf(2));
    await expect(inspectStoredPdf('documents', 'communities/1/esign-templates/a.pdf')).resolves.toEqual({
      pageCount: 2,
    });
    expect(downloadMock).toHaveBeenCalledWith('documents', 'communities/1/esign-templates/a.pdf');
  });

  it('reads the file once, and deletes an upload that is not a PDF when asked to', async () => {
    downloadMock.mockResolvedValueOnce(new TextEncoder().encode('<html>not a pdf</html>'));
    await expect(
      inspectStoredPdf('documents', 'communities/1/esign-templates/a.pdf', { deleteIfNotPdf: true }),
    ).rejects.toThrow('Uploaded file is not a valid PDF.');
    expect(downloadMock).toHaveBeenCalledTimes(1);
    expect(deleteMock).toHaveBeenCalledWith('documents', 'communities/1/esign-templates/a.pdf');
  });

  it('leaves a stored file alone when it was not just uploaded', async () => {
    downloadMock.mockResolvedValueOnce(new TextEncoder().encode('<html>not a pdf</html>'));
    await expect(inspectStoredPdf('documents', 'x')).rejects.toThrow('Uploaded file is not a valid PDF.');
    expect(deleteMock).not.toHaveBeenCalled();
  });

  it('reads a real PDF with a single download', async () => {
    downloadMock.mockResolvedValueOnce(await pdf(1));
    await inspectStoredPdf('documents', 'x', { deleteIfNotPdf: true });
    expect(downloadMock).toHaveBeenCalledTimes(1);
    expect(deleteMock).not.toHaveBeenCalled();
  });

  it('says the file could not be read when storage cannot produce it', async () => {
    downloadMock.mockRejectedValueOnce(new Error('not found'));
    await expect(inspectStoredPdf('documents', 'x')).rejects.toThrow(/We could not read this PDF/);
  });
});

describe('assertFieldsOnPages', () => {
  it('passes fields on pages the file has', () => {
    expect(() => assertFieldsOnPages(schema([0, 1]), 2)).not.toThrow();
  });

  it('refuses a field on a page the file does not have, naming the page and the count', () => {
    expect(() => assertFieldsOnPages(schema([0, 4]), 2)).toThrow(
      'A field is placed on page 5, but this document has 2 pages. Move or remove that field.',
    );
    expect(() => assertFieldsOnPages(schema([1]), 1)).toThrow(/has 1 page\./);
  });
});

describe('roles', () => {
  it('finds a repeated role whatever its case or spacing', () => {
    expect(findDuplicateRole(['owner', 'witness'])).toBeNull();
    expect(findDuplicateRole(['owner', ' Owner '])).toBe('Owner');
  });

  it('refuses two signers with one role, in words a sender can act on', () => {
    expect(() => assertRolesUnique(['signer_2', 'SIGNER_2'])).toThrow(
      'Two signers have the role "SIGNER_2". Give each signer a different role.',
    );
  });
});

describe('assertEverySignerHasAField', () => {
  it('refuses a signer whose role has no field, naming them', () => {
    expect(() =>
      assertEverySignerHasAField(
        [
          { role: 'owner', name: 'Ann', email: 'a@x.com' },
          { role: 'witness', name: 'Bob', email: 'b@x.com' },
        ],
        schema([0], ['owner', 'witness']),
      ),
    ).toThrow('Bob has no field to fill in. Add one, or remove them.');
  });

  it('accepts a signer whose only field is optional: it exists, so they can finish', () => {
    const s = schema([0]);
    s.fields[0]!.required = false;
    expect(() => assertEverySignerHasAField([{ role: 'owner', email: 'a@x.com' }], s)).not.toThrow();
  });
});

describe('assertEveryFieldRoleHasASigner', () => {
  it('refuses a layout with fields for a role no signer holds, naming the role', () => {
    const layout = schema([0, 0], ['owner', 'witness']);
    layout.fields[1]!.signerRole = 'witness';
    expect(() => assertEveryFieldRoleHasASigner([{ role: 'owner' }], layout)).toThrow(
      'The "witness" role has fields to fill in but no signer. Add a signer for it, or remove its fields.',
    );
  });

  it('passes when every role with a field has a signer', () => {
    const layout = schema([0, 0], ['owner', 'witness']);
    layout.fields[1]!.signerRole = 'witness';
    expect(() =>
      assertEveryFieldRoleHasASigner([{ role: 'owner' }, { role: 'witness' }], layout),
    ).not.toThrow();
  });
});

describe('assertNotPastExpiry', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  it('refuses an expiry that has passed', () => {
    expect(() => assertNotPastExpiry('2026-11-30T12:00:00Z', now)).toThrow(/already passed/);
  });
  it('accepts a later one and none at all', () => {
    expect(() => assertNotPastExpiry('2026-12-02T12:00:00Z', now)).not.toThrow();
    expect(() => assertNotPastExpiry(undefined, now)).not.toThrow();
  });
});
