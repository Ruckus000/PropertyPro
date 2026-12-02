import { render } from '@react-email/components';
import { describe, expect, it } from 'vitest';
import { EsignCodeEmail } from '../src';

const props = {
  branding: { communityName: 'Sunset Condos' },
  signerName: 'Ann Alvarez',
  documentName: 'Balcony agreement',
  code: '048213',
  minutes: 10,
};

describe('signing code email', () => {
  it('shows the code, how long it works and what it opens, and warns never to share it', async () => {
    const text = (await render(<EsignCodeEmail {...props} />, { plainText: true })).replace(/\s+/g, ' ');
    expect(text).toContain('048213');
    expect(text).toContain('Works for 10 minutes');
    expect(text).toContain('Balcony agreement');
    expect(text).toContain('Never give this code to anyone');
  });

  it('carries no link to the document, so there is nothing to press for someone who did not ask', async () => {
    expect(await render(<EsignCodeEmail {...props} />)).not.toContain('/sign/');
  });

  it('keeps the code out of the preview line a locked phone shows', async () => {
    const html = await render(<EsignCodeEmail {...props} />);
    expect(html.split('048213')).toHaveLength(2);
  });

  it('escapes what the sender typed', async () => {
    const html = await render(<EsignCodeEmail {...props} documentName={'<script>x</script>'} />);
    expect(html).not.toContain('<script>x');
  });
});
