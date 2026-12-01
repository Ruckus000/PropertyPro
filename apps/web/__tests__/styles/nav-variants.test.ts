/**
 * `nav-full:` and `nav-rail:` decide the sidebar's form by CSS alone, from two
 * attributes on the sidebar's root: `data-form` (auto | rail | drawer) and
 * `data-expanded` (the saved choice). `auto` is the rail below 1280px and the
 * saved choice from 1280px. The two variants must be exact complements, or an
 * element would be in both forms at once or in neither; no JavaScript and no
 * `matchMedia` decides it, so the server's HTML is already right.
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

/** Every `selector` the variant's rule is written against, grouped by media query. */
function rulesFor(css: string, cls: string): { media: string | null; selector: string }[] {
  const out: { media: string | null; selector: string }[] = [];
  const escaped = cls.replace(/[:[\]]/g, (c) => `\\${c}`);
  const mediaRe = /@media ([^{]+)\{((?:[^{}]|\{[^}]*\})*)\}/g;
  const inMedia = new Set<string>();
  for (const m of css.matchAll(mediaRe)) {
    for (const r of m[2]!.matchAll(/([^{}]+)\{[^}]*\}/g)) {
      if (r[1]!.includes(escaped)) out.push({ media: m[1]!.trim(), selector: r[1]!.trim() });
    }
    inMedia.add(m[0]);
  }
  let rest = css;
  for (const block of inMedia) rest = rest.replace(block, '');
  for (const r of rest.matchAll(/([^{}]+)\{[^}]*\}/g)) {
    if (r[1]!.includes(escaped)) out.push({ media: null, selector: r[1]!.trim() });
  }
  return out;
}

describe('nav-full / nav-rail variants', () => {
  it('nav-full is the drawer, or auto with the saved choice expanded from 1280px', async () => {
    const rules = rulesFor(await compile('nav-full:flex'), 'nav-full:flex');
    const plain = rules.filter((r) => r.media === null).map((r) => r.selector);
    const wide = rules.filter((r) => r.media === '(min-width: 1280px)').map((r) => r.selector);
    expect(plain.join(' | ')).toContain('[data-form="drawer"]');
    expect(plain.join(' | ')).not.toContain('auto');
    expect(wide.join(' | ')).toContain('[data-form="auto"][data-expanded="true"]');
    expect(rules.every((r) => r.media === null || r.media === '(min-width: 1280px)')).toBe(true);
  });

  it('nav-rail is the exact complement', async () => {
    const rules = rulesFor(await compile('nav-rail:flex'), 'nav-rail:flex');
    const plain = rules.filter((r) => r.media === null).map((r) => r.selector).join(' | ');
    const narrow = rules
      .filter((r) => r.media === 'not all and (min-width: 1280px)')
      .map((r) => r.selector)
      .join(' | ');
    expect(plain).toContain('[data-form="rail"]');
    expect(plain).toContain('[data-form="auto"][data-expanded="false"]');
    expect(narrow).toContain('[data-form="auto"]');
    expect(narrow).not.toContain('data-expanded');
    // The drawer is never a rail.
    expect(plain + narrow).not.toContain('drawer');
  });

  it('both reach the root itself and everything inside it', async () => {
    for (const cls of ['nav-full:flex', 'nav-rail:flex']) {
      const selectors = rulesFor(await compile(cls), cls).map((r) => r.selector);
      expect(selectors.some((s) => s.startsWith('.') && /\[data-form[^\]]*\]/.test(s))).toBe(true); // on the root
      expect(selectors.some((s) => s.startsWith('[data-form'))).toBe(true); // below it
    }
  });
});
