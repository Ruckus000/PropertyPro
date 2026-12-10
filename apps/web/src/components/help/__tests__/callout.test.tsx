import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Callout } from '@/components/help/mdx-components';

describe('Callout', () => {
  it('is an icon, a leading word and a left rule, with no tinted box', () => {
    const out = renderToStaticMarkup(<Callout type="warning" title="Heads up">Body</Callout>);
    expect(out).toContain('border-l-2');
    expect(out).toContain('border-status-warning');
    expect(out).toContain('<svg');
    expect(out).toContain('aria-hidden="true"');
    expect(out).toContain('Heads up');
    expect(out).not.toMatch(/\bbg-/);
    expect(out).not.toMatch(/rounded/);
    expect(out).not.toContain('⚠');
  });

  it('note and tip use the neutral rule, and the note says Note', () => {
    for (const type of ['info', 'tip']) {
      const out = renderToStaticMarkup(<Callout type={type}>Body</Callout>);
      expect(out).toContain('border-edge-strong');
      expect(out).not.toMatch(/\bbg-/);
    }
    expect(renderToStaticMarkup(<Callout>Body</Callout>)).toContain('Note');
  });

  it('shows the variant label when no title is given (no color-only status)', () => {
    const out = renderToStaticMarkup(<Callout type="tip">Body</Callout>);
    expect(out).toContain('Tip');
  });
});
