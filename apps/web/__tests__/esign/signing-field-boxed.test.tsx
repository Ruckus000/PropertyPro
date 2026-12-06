/**
 * On a starter form every field is a printed box with its label in the corner.
 * The signing page draws such a field clear, so the label shows through; on any
 * other document the tinted box is what tells the signer where to act.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { EsignFieldDefinition } from '@propertypro/shared';
import { SigningField } from '../../src/components/esign/sign/signing-field';

const field = (type: EsignFieldDefinition['type']): EsignFieldDefinition => ({
  id: `f-${type}`,
  type,
  signerRole: 'resident',
  page: 0,
  x: 10,
  y: 10,
  width: 20,
  height: 6,
  required: true,
  label: 'Kind of pet',
});

function draw(type: EsignFieldDefinition['type'], boxed: boolean) {
  render(
    <SigningField field={field(type)} value={undefined} crowded={false} boxed={boxed} onActivate={vi.fn()} onTextChange={vi.fn()} />,
  );
  const control = screen.getByRole(type === 'checkbox' ? 'checkbox' : type === 'text' ? 'textbox' : 'button');
  return type === 'text' ? control.parentElement! : control;
}

describe('a signing field on a boxed form', () => {
  it.each(['text', 'checkbox', 'signature'] as const)('draws a %s field clear on a starter form', (type) => {
    const box = draw(type, true);
    expect(box.className).toContain('bg-transparent');
    expect(box.className).not.toMatch(/(^|\s)bg-interactive-subtle(\s|$)/);
    expect(box.className).toContain('border-interactive');
  });

  it.each(['text', 'checkbox', 'signature'] as const)('keeps the tinted %s box on any other document', (type) => {
    const box = draw(type, false);
    expect(box.className).toMatch(/(^|\s)bg-interactive-subtle(\s|$)/);
  });

  it('sets a typed answer low in a starter box, as the signed copy prints it', () => {
    const box = draw('text', true);
    expect(box.className).toMatch(/\bitems-end\b/);
  });
});
