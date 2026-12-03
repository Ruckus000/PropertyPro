/**
 * C23: the certificate page appended to a signed PDF, by the REAL flattener
 * (only storage is stubbed). What the page says is read from the text pdf-lib
 * is asked to draw, so CI needs nothing installed; where poppler is installed
 * the rendered file is read back with pdftotext as well.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument, PDFPage } from 'pdf-lib';
import type { EsignFieldsSchema } from '@propertypro/shared';
import { solidPngDataUrl } from './helpers/solid-png';

const { createAdminClientMock } = vi.hoisted(() => ({ createAdminClientMock: vi.fn() }));
vi.mock('@propertypro/db/supabase/admin', () => ({ createAdminClient: createAdminClientMock }));

import { flattenSignedPdf, type CertificateFacts } from '../../src/lib/services/esign-pdf-service';

const hasPdftotext = spawnSync('pdftotext', ['-v']).error === undefined;

const SCHEMA: EsignFieldsSchema = {
  version: 1,
  signerRoles: ['owner'],
  fields: [{ id: 'sig', type: 'signature', signerRole: 'owner', page: 0, x: 10, y: 10, width: 30, height: 8, required: true }],
};
const SIGNERS = [
  {
    role: 'owner',
    signed_values: {
      sig: { fieldId: 'sig', type: 'signature', value: solidPngDataUrl(40, 10, [0, 0, 0]), signedAt: '2026-12-02T15:00:00.000Z' },
    },
  },
];
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

function facts(overrides: Partial<CertificateFacts> = {}): CertificateFacts {
  return {
    documentName: '2027 Proxy for Unit 204B',
    association: 'Sunset Condos',
    timeZone: 'America/New_York',
    requestId: 'req-abc123',
    sentAt: new Date('2026-12-01T14:00:00.000Z'),
    completedAt: new Date('2026-12-02T15:00:05.000Z'),
    signers: [
      {
        name: 'Ana Ruiz',
        email: 'a•••@example.com',
        signedAt: new Date('2026-12-02T15:00:00.000Z'),
        userAgent: IPHONE,
        identifiedBy: 'emailed_code',
        waivedBy: null,
        consentText: 'I agree to sign it electronically.',
        consentVersion: '2026-12-02',
        disclosure: [{ heading: 'You can sign on paper instead', body: 'Choose "Sign on paper instead".' }],
      },
      {
        name: 'Ben Ortiz',
        email: 'b•••@example.com',
        signedAt: new Date('2026-12-02T14:00:00.000Z'),
        userAgent: null,
        identifiedBy: 'code_waived',
        waivedBy: 'Pat Lee',
        consentText: 'I agree to sign it electronically.',
        consentVersion: '2026-12-02',
        disclosure: null,
      },
    ],
    ...overrides,
  };
}

let sourceBytes: Uint8Array;
let drawn: string[];

beforeEach(async () => {
  const source = await PDFDocument.create();
  source.addPage([612, 792]);
  sourceBytes = await source.save();
  createAdminClientMock.mockReturnValue({
    storage: { from: () => ({ download: async () => ({ data: new Blob([Buffer.from(sourceBytes)]), error: null }) }) },
  });
  drawn = [];
  const original = PDFPage.prototype.drawText;
  vi.spyOn(PDFPage.prototype, 'drawText').mockImplementation(function (this: PDFPage, text, options) {
    drawn.push(text);
    return original.call(this, text, options);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const sha256 = (bytes: Uint8Array) => crypto.createHash('sha256').update(bytes).digest('hex');

describe('the certificate page', () => {
  it('is added after the document, and says who signed, when, on what device, how they were identified and what they agreed to', async () => {
    const bytes = await flattenSignedPdf('doc.pdf', SIGNERS, SCHEMA, facts());
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(2);

    const text = drawn.join('\n');
    for (const expected of [
      'Certificate of signing',
      'Name: 2027 Proxy for Unit 204B',
      'Association: Sunset Condos',
      'Request: req-abc123',
      'Ana Ruiz <a•••@example.com>',
      'Device: Safari on iPhone',
      'Entered a code emailed to the address above.',
      'No code: let through by Pat Lee.',
      'Device: Not recorded',
      'yes, wording version 2026-12-02',
      'Consent wording, version 2026-12-02',
      'I agree to sign it electronically.',
      'You can sign on paper instead.',
      'It is not a cryptographic seal or a digital signature.',
    ]) {
      expect(text).toContain(expected);
    }
    // Every signer gets this file: no IP address or raw browser string on it.
    expect(text).not.toMatch(/IP address:|Browser reported|AppleWebKit/);
    expect(text).toContain("full email address, IP address and browser are kept in the request's history");
    // In the association's time zone, with the exact instant beside it.
    expect(text).toMatch(/Signed: Dec 2, 2026, 10:00:00\s?AM EST \(2026-12-02T15:00:00\.000Z\)/);
  });

  it('prints the SHA-256 of the PDF that was sent, which is what was downloaded and signed', async () => {
    await flattenSignedPdf('doc.pdf', SIGNERS, SCHEMA, facts());
    expect(drawn).toContain(sha256(sourceBytes));
  });

  it('prints each consent wording once, however many signers agreed to it', async () => {
    await flattenSignedPdf('doc.pdf', SIGNERS, SCHEMA, facts());
    expect(drawn.filter((line) => line.startsWith('Consent wording')).length).toBe(1);
  });

  it('says what was not recorded instead of inventing it (rows from before versions and identification were kept)', async () => {
    const old = facts();
    old.signers = [{ ...old.signers[0]!, identifiedBy: null, consentVersion: null, disclosure: null }];
    await flattenSignedPdf('doc.pdf', SIGNERS, SCHEMA, old);
    const text = drawn.join('\n');
    expect(text).toContain('How they were identified: Not recorded.');
    expect(text).toContain('yes, wording version not recorded (given before versions were kept)');
  });

  it('prints "?" for characters the font cannot draw, and still finishes the document', async () => {
    const odd = facts();
    odd.signers = [{ ...odd.signers[0]!, name: '王小明 שלום Ana' }];
    const bytes = await flattenSignedPdf('doc.pdf', SIGNERS, SCHEMA, odd);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(2);
    expect(drawn.join('\n')).toContain('??? ???? Ana <a•••@example.com>');
  });

  it('runs onto more pages when there are many signers', async () => {
    const many = facts();
    many.signers = Array.from({ length: 30 }, (_, i) => ({ ...many.signers[0]!, name: `Signer ${i}`, email: `s${i}@example.com` }));
    const bytes = await flattenSignedPdf('doc.pdf', SIGNERS, SCHEMA, many);
    const pages = (await PDFDocument.load(bytes)).getPageCount();
    expect(pages).toBeGreaterThan(2);
    expect(drawn.filter((line) => line === 'Certificate of signing, continued')).toHaveLength(pages - 2);
    expect(drawn).toContain('Signer 29 <s29@example.com>');
  });

  it('is not added when no certificate is given (the dry run at send time)', async () => {
    const bytes = await flattenSignedPdf('doc.pdf', SIGNERS, SCHEMA);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });

  it.skipIf(!hasPdftotext)('reads back from the rendered file (pdftotext)', async () => {
    const bytes = await flattenSignedPdf('doc.pdf', SIGNERS, SCHEMA, facts());
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'esign-cert-'));
    try {
      const file = path.join(dir, 'signed.pdf');
      fs.writeFileSync(file, bytes);
      const text = execFileSync('pdftotext', ['-f', '2', '-l', '2', '-layout', file, '-'], { encoding: 'utf8' });
      expect(text).toContain('Certificate of signing');
      expect(text).toContain('Ana Ruiz <a•••@example.com>');
      expect(text).toContain(sha256(sourceBytes));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
