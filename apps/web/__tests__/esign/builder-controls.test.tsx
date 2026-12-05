/**
 * The builder's recipient step uses the app's own controls, which are 44px on a
 * phone and 32px from md up, and its recipient colours never read as a status.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ESIGN_FIELD_COLORS } from '@/components/esign/esign-field-colors';
import { StepRecipients } from '@/components/esign/builder/step-recipients';
import { createBuilderState, type BuilderMode } from '@/lib/esign/builder-state';

function renderStep(mode: BuilderMode) {
  return render(
    <StepRecipients
      state={createBuilderState(mode)}
      showRole
      onChange={vi.fn()}
      onAdd={vi.fn()}
      onRemove={vi.fn()}
      onMove={vi.fn()}
      onUpdate={vi.fn()}
    />,
  );
}

describe.each(['send', 'template'] as const)('the recipients step (%s)', (mode) => {
  it('draws every control with the shared primitives', () => {
    const { container } = renderStep(mode);
    // The shared Select and Checkbox are buttons: no native ones are left.
    expect(container.querySelectorAll('select')).toHaveLength(0);
    expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);

    const inputs = [...container.querySelectorAll('input')];
    expect(inputs.length).toBeGreaterThan(1);
    for (const input of inputs) expect(input.className).toContain('md:h-8');
    for (const area of container.querySelectorAll('textarea')) {
      expect(area.className).toContain('min-h-[60px]');
    }
    const choices = screen.getAllByRole('combobox');
    expect(choices).toHaveLength(mode === 'send' ? 2 : 1);
    for (const choice of choices) expect(choice.className).toContain('md:h-8');
  });
});

/** Hue in degrees and saturation 0-1 of a #rrggbb colour. */
function hsl(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return { hue: 0, saturation: 0 };
  const hue = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { hue: hue * 60, saturation: d / (1 - Math.abs(max + min - 1)) };
}

describe('recipient colours', () => {
  it('uses no colour that reads as danger, warning or success', () => {
    for (const colour of ESIGN_FIELD_COLORS) {
      const { hue, saturation } = hsl(colour);
      // Greys carry no hue to misread. Red, orange, amber and green run from 345 through 175.
      const readsAsStatus = saturation > 0.3 && (hue >= 345 || hue < 175);
      expect(readsAsStatus, `${colour} (hue ${Math.round(hue)})`).toBe(false);
    }
  });

  it('gives each of the first eight recipients their own', () => {
    expect(new Set(ESIGN_FIELD_COLORS).size).toBe(ESIGN_FIELD_COLORS.length);
    expect(ESIGN_FIELD_COLORS.length).toBeGreaterThanOrEqual(8);
  });
});
