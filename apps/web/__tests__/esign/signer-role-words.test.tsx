/**
 * A signer's role is stored as a key (`co_owner`, `signer_2`). Nobody reading
 * the builder should see the key.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StepReview } from '@/components/esign/builder/step-review';
import { createBuilderState, recipientLabel, updateRecipient } from '@/lib/esign/builder-state';

function templateWithRole(role: string) {
  const state = createBuilderState('template');
  return updateRecipient(state, state.recipients[0]!.id, { role });
}

describe('a template role in the builder', () => {
  it('is reviewed in words', () => {
    render(<StepReview state={templateWithRole('signer_2')} />);
    expect(screen.getByText('Signer 2')).toBeDefined();
    expect(screen.queryByText('signer_2')).toBeNull();
  });

  it('is what the field editor and its dialogs call the recipient', () => {
    const state = templateWithRole('co_owner');
    expect(recipientLabel(state, state.recipients[0]!, 0)).toBe('Co owner');
  });
});
