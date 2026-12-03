/**
 * Checking a copy of a signed PDF against the hash PropertyPro kept (C23). The
 * file is hashed in the browser; nothing is sent anywhere.
 */
import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CheckCopy } from '@/components/esign/request/check-copy';

const bytes = new TextEncoder().encode('%PDF-1.7 signed bytes');
const hash = crypto.createHash('sha256').update(bytes).digest('hex');

function choose(content: Uint8Array, name = 'copy.pdf') {
  const file = new File([new Uint8Array(content)], name, { type: 'application/pdf' });
  fireEvent.change(screen.getByLabelText('Choose a PDF to compare'), { target: { files: [file] } });
}

afterEach(() => vi.restoreAllMocks());

describe('CheckCopy', () => {
  it('says an unchanged copy is the signed document', async () => {
    render(<CheckCopy documentHash={hash} />);
    choose(bytes);
    expect(await screen.findByText('copy.pdf is the signed document, unchanged.')).toBeDefined();
  });

  it('says a changed copy does not match', async () => {
    render(<CheckCopy documentHash={hash} />);
    choose(new TextEncoder().encode('%PDF-1.7 signed bytes, edited'), 'edited.pdf');
    expect(
      await screen.findByText('edited.pdf does not match. It is a different file, or it was changed after signing.'),
    ).toBeDefined();
  });

  it('uploads nothing', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<CheckCopy documentHash={hash} />);
    choose(bytes);
    await screen.findByText('copy.pdf is the signed document, unchanged.');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
