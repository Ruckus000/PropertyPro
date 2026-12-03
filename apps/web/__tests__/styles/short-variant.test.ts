/**
 * `short:` is a window at most 32rem (512px) tall: a phone on its side, a laptop
 * at 200% zoom, a desktop at 400%. The signing page un-pins its footer with it,
 * and the signature dialog shrinks its pad with it (E-Sign study C33, C35).
 * Tailwind emits nothing for a variant it does not know, so the class would sit in
 * the markup and do nothing; this compiles the real config to prove it emits. It
 * also pins where it lands: BEFORE `md:`, so where both match the `md:` value
 * wins. A class list must not set one property with both and rely on `short:`.
 */
import postcss from 'postcss';
import tailwind from 'tailwindcss';
import { describe, expect, it } from 'vitest';
import config from '../../tailwind.config';

async function compile(raw: string): Promise<string> {
  const result = await postcss([
    tailwind({ ...config, content: [{ raw, extension: 'html' }], corePlugins: { preflight: false } }),
  ]).process('@tailwind utilities;', { from: undefined });
  return result.css.replace(/\s+/g, ' ');
}

describe('short: variant', () => {
  it('applies under a max-height media query of 32rem', async () => {
    const css = await compile('short:relative');
    expect(css).toMatch(/^@media \(max-height: 32rem\) \{ \.short\\:relative \{ position: relative;? \} \}/);
  });

  it('is emitted before md:, so md: wins on a short window wider than md', async () => {
    const css = await compile('md:h-auto short:h-24');
    const md = css.indexOf('.md\\:h-auto');
    const short = css.indexOf('.short\\:h-24');
    expect(short).toBeGreaterThan(-1);
    expect(md).toBeGreaterThan(short);
  });
});
