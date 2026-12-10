/**
 * Unit tests for JoinRequestForm (B5 drain #20).
 *
 * Post-drain: the form's POST /api/v1/account/join-requests call lives in the
 * `useCreateJoinRequest` hook. These tests mock that hook (the data boundary)
 * and assert the form's wiring + preserved UI literals.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const mutateMock = vi.fn();
const useCreateJoinRequestMock = vi.fn();

vi.mock('@/hooks/use-join-requests', () => ({
  useCreateJoinRequest: () => useCreateJoinRequestMock(),
}));

import { ApiRequestError } from '../../src/lib/api/request-json';
import { JoinRequestForm } from '../../src/components/join-requests/join-request-form';

interface MutationState {
  isPending?: boolean;
  error?: Error | null;
}

function setMutation(state: MutationState = {}) {
  useCreateJoinRequestMock.mockReturnValue({
    mutate: mutateMock,
    isPending: state.isPending ?? false,
    error: state.error ?? null,
  });
}

function renderForm(overrides?: {
  onDone?: () => void;
  onBack?: () => void;
  communityType?: string;
}) {
  const onDone = overrides?.onDone ?? vi.fn();
  const onBack = overrides?.onBack ?? vi.fn();
  render(
    <JoinRequestForm
      communityId={7}
      communityName="Sunset Condos"
      communityType={overrides?.communityType}
      onDone={onDone}
      onBack={onBack}
    />,
  );
  return { onDone, onBack };
}

describe('JoinRequestForm', () => {
  beforeEach(() => {
    mutateMock.mockReset();
    useCreateJoinRequestMock.mockReset();
  });

  it('disables Submit until a unit identifier is entered', () => {
    setMutation();
    renderForm();
    const submitBtn = screen.getByRole('button', { name: 'Send request' });
    expect(submitBtn).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/Unit identifier/), {
      target: { value: '  Unit 12  ' },
    });
    expect(submitBtn).not.toBeDisabled();
  });

  it('submits the trimmed unit + selected resident type and wires onSuccess', () => {
    setMutation();
    const { onDone } = renderForm();

    fireEvent.change(screen.getByLabelText(/Unit identifier/), {
      target: { value: '  Lot 9  ' },
    });
    fireEvent.change(screen.getByLabelText(/I am a/), {
      target: { value: 'tenant' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));

    expect(mutateMock).toHaveBeenCalledWith(
      { communityId: 7, unitIdentifier: 'Lot 9', residentType: 'tenant' },
      { onSuccess: onDone },
    );
  });

  it('shows the pending label and disables Back while sending', () => {
    setMutation({ isPending: true });
    renderForm();

    expect(screen.getByRole('button', { name: 'Sending…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
  });

  it('renders the error AlertBanner with the thrown message', () => {
    setMutation({
      error: new ApiRequestError("You're already a member of this community.", { status: 409 }),
    });
    renderForm();

    expect(screen.getByText('Request could not be sent')).toBeDefined();
    expect(
      screen.getByText("You're already a member of this community."),
    ).toBeDefined();
  });

  it('says what to do when the request never got an answer', () => {
    setMutation({ error: new TypeError('Failed to fetch') });
    renderForm();

    expect(screen.getByText("We couldn't send your request. Please try again.")).toBeDefined();
    expect(screen.queryByText('Failed to fetch')).toBeNull();
  });

  it('keeps what was typed when the send fails', () => {
    setMutation();
    const { rerender } = render(
      <JoinRequestForm communityId={7} communityName="Sunset Condos" onDone={vi.fn()} onBack={vi.fn()} />,
    );
    fireEvent.change(screen.getByLabelText(/Unit identifier/), { target: { value: 'Unit 4' } });
    setMutation({
      error: new ApiRequestError('You already have a pending request for this community.', { status: 409 }),
    });
    rerender(
      <JoinRequestForm communityId={7} communityName="Sunset Condos" onDone={vi.fn()} onBack={vi.fn()} />,
    );
    expect(screen.getByText('You already have a pending request for this community.')).toBeDefined();
    expect((screen.getByLabelText(/Unit identifier/) as HTMLInputElement).value).toBe('Unit 4');
  });

  it('sends on Enter in the unit field, and marks the unit as required', () => {
    setMutation();
    renderForm();
    const unit = screen.getByLabelText(/Unit identifier/) as HTMLInputElement;
    expect(unit.required).toBe(true);
    fireEvent.change(unit, { target: { value: 'Unit 4' } });
    fireEvent.submit(unit.form!);
    expect(mutateMock).toHaveBeenCalledTimes(1);
  });

  it('does not send from Back', () => {
    setMutation();
    renderForm();
    expect(screen.getByRole('button', { name: 'Back' })).toHaveProperty('type', 'button');
  });

  it('puts focus in the unit field when it opens', () => {
    setMutation();
    renderForm();
    expect(document.activeElement).toBe(screen.getByLabelText(/Unit identifier/));
  });

  it('titles the section with the community name', () => {
    setMutation();
    renderForm();
    expect(screen.getByRole('heading', { name: 'Your details for Sunset Condos' })).toBeDefined();
  });

  // D12: an apartment has no unit owners, so a request to one is tenant-only.
  it('offers no Owner choice for an apartment and submits as a tenant', () => {
    setMutation();
    const { onDone } = renderForm({ communityType: 'apartment' });

    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('option', { name: 'Owner' })).toBeNull();
    expect(screen.getByText('Apartment communities accept tenant requests only.')).toBeDefined();

    fireEvent.change(screen.getByLabelText(/Unit identifier/), {
      target: { value: 'Apt 3B' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));

    expect(mutateMock).toHaveBeenCalledWith(
      { communityId: 7, unitIdentifier: 'Apt 3B', residentType: 'tenant' },
      { onSuccess: onDone },
    );
  });

  it('control: a condo keeps the Owner/Tenant choice, defaulting to Owner', () => {
    setMutation();
    renderForm({ communityType: 'condo_718' });

    expect(screen.getByRole('option', { name: 'Owner' })).toBeDefined();
    expect((screen.getByLabelText(/I am a/) as HTMLSelectElement).value).toBe('owner');
  });

  it('invokes onBack when Back is clicked', () => {
    setMutation();
    const { onBack } = renderForm();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalled();
  });
});
