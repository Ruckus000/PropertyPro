import { describe, expect, it } from 'vitest';
import { mailtoHref, usableAddress } from '../../src/lib/esign/sender-contact';

describe('mailtoHref', () => {
  it('keeps an ordinary address readable and encodes the subject', () => {
    expect(mailtoHref('pat@sunset.example', 'Question about Lease Addendum')).toBe(
      'mailto:pat@sunset.example?subject=Question%20about%20Lease%20Addendum',
    );
  });

  it('cannot add a recipient or a field through a percent sign or a hash in the address', () => {
    const address = 'a%2Cb#c@x.com';
    expect(usableAddress(address)).toBe(address);
    const href = mailtoHref(address, 'Hi');
    expect(href).toBe('mailto:a%252Cb%23c@x.com?subject=Hi');
    // Decoded by a mail client, the recipient is still the one literal address.
    const recipient = decodeURIComponent(href.slice('mailto:'.length, href.indexOf('?')));
    expect(recipient).toBe(address);
  });
});
