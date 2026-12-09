/**
 * Roles & access on the settings template: section skeletons, a failed roster
 * read says so with a retry, an empty list is one line, and the transfer
 * warning never prints a code name.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';

const { rosterMock, assignMock, revokeMock, transferMock, designationMock } = vi.hoisted(() => ({
  rosterMock: vi.fn(),
  assignMock: vi.fn(),
  revokeMock: vi.fn(),
  transferMock: vi.fn(),
  designationMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/hooks/use-role-management', () => ({
  useCommunityRoster: rosterMock,
  useAssignPropertyManager: assignMock,
  useRevokePropertyManager: revokeMock,
  useTransferRoot: transferMock,
  useSetDesignation: designationMock,
  ADMIN_LIMIT_REACHED: 'ADMIN_LIMIT_REACHED',
}));

import { RolesAccessClient } from '@/components/settings/RolesAccessClient';

const stub = (o: Record<string, unknown> = {}) => ({
  mutate: vi.fn(),
  mutateAsync: vi.fn().mockResolvedValue({ ok: true }),
  isPending: false,
  isSuccess: false,
  isError: false,
  error: undefined,
  ...o,
});

const ROOT = { userId: 'root1', fullName: 'Root Rita', role: 'root_manager' };
const PM = { userId: 'pm1', fullName: 'PM Pat', role: 'property_manager' };
const RES = { userId: 'res1', fullName: 'Resident Rey', role: 'resident' };

function renderClient() {
  return render(
    <RolesAccessClient
      communityId={42}
      communityType="condo_718"
      currentRootUserId="root1"
      communityName="Sunset Condos"
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  rosterMock.mockReturnValue({ data: [ROOT, PM, RES], isLoading: false, isError: false, refetch: vi.fn() });
  assignMock.mockReturnValue(stub());
  revokeMock.mockReturnValue(stub());
  transferMock.mockReturnValue(stub());
  designationMock.mockReturnValue(stub());
});

describe('RolesAccessClient on the settings template', () => {
  it('draws four section skeletons for a condo while the roster loads, and announces it', () => {
    rosterMock.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() });
    renderClient();
    const loading = screen.getByTestId('roles-access-loading');
    expect(within(loading).getAllByTestId('roles-access-skeleton')).toHaveLength(4);
    expect(within(loading).getByRole('status')).toHaveTextContent('Loading roles…');
  });

  it('draws three section skeletons for an apartment (no Board section)', () => {
    rosterMock.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() });
    render(
      <RolesAccessClient communityId={42} communityType="apartment" currentRootUserId="root1" />,
    );
    const loading = screen.getByTestId('roles-access-loading');
    expect(within(loading).getAllByTestId('roles-access-skeleton')).toHaveLength(3);
  });

  it('keeps the roster and offers Try again when a refresh fails but data exists', () => {
    const refetch = vi.fn();
    rosterMock.mockReturnValue({
      data: [ROOT, PM, RES],
      isLoading: false,
      isError: true,
      error: new Error('boom'),
      refetch,
    });
    renderClient();
    expect(screen.getByTestId('member-promote-res1')).toBeInTheDocument();
    const alert = screen.getByText(/couldn’t refresh the roster/i).closest('[role="alert"]') as HTMLElement;
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('names the error-state section "Community roster", not the page title', () => {
    rosterMock.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: new Error('boom'),
      refetch: vi.fn(),
    });
    renderClient();
    expect(screen.getByRole('heading', { name: 'Community roster' })).toBeInTheDocument();
  });

  it('moves focus to the transfer select on open and back to the trigger on Cancel', () => {
    renderClient();
    fireEvent.click(screen.getByTestId('transfer-root-open'));
    expect(screen.getByTestId('transfer-root-select')).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByTestId('transfer-root-open')).toHaveFocus();
  });

  it('focuses Confirm when a revoke confirm opens and returns to Revoke on Cancel', () => {
    renderClient();
    fireEvent.click(screen.getByTestId('pm-revoke-pm1'));
    expect(screen.getByTestId('pm-revoke-confirm-pm1')).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByTestId('pm-revoke-pm1')).toHaveFocus();
  });

  it('keeps the president prompt out of the control box, so the name keeps its width', () => {
    renderClient();
    fireEvent.click(screen.getByTestId('board-president-res1'));
    const prompt = screen.getByText('Assign as president? This replaces any current president.');
    const confirm = screen.getByTestId('board-president-confirm-res1');
    expect(confirm).toHaveFocus();
    expect(confirm.parentElement).not.toContainElement(prompt);
    fireEvent.click(within(confirm.parentElement as HTMLElement).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByTestId('board-president-res1')).toHaveFocus();
  });

  it('points each row action at that row\'s name', () => {
    renderClient();
    const button = screen.getByTestId('member-promote-res1');
    const target = document.getElementById(button.getAttribute('aria-describedby') ?? '');
    expect(target).toHaveTextContent('Resident Rey');
  });

  it('disables the board buttons while a designation is being sent', () => {
    designationMock.mockReturnValue(stub({ isPending: true }));
    renderClient();
    expect(screen.getByTestId('board-member-res1')).toBeDisabled();
    expect(screen.getByTestId('board-clear-res1')).toBeDisabled();
  });

  it('swallows a rejected designation send instead of leaving an unhandled rejection', async () => {
    let reject!: (e: Error) => void;
    const mutateAsync = vi.fn().mockReturnValue(new Promise((_, r) => (reject = r)));
    designationMock.mockReturnValue(stub({ mutateAsync }));
    renderClient();
    // A rejected send must not escape as an unhandled rejection.
    designationMock.mockReturnValue(stub({ mutateAsync, isPending: false }));
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    fireEvent.click(screen.getByTestId('board-member-res1'));
    reject(new Error('nope'));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 10));
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('says the roster did not load, and Try again refetches it', () => {
    const refetch = vi.fn();
    rosterMock.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: new Error('boom'),
      refetch,
    });
    renderClient();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/couldn’t load the community roster/i);
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Promote to property manager')).not.toBeInTheDocument();
  });

  it('draws one plain line, not an illustration, when there are no property managers', () => {
    rosterMock.mockReturnValue({ data: [ROOT, RES], isLoading: false, isError: false, refetch: vi.fn() });
    renderClient();
    const line = screen.getByText('No property managers yet.');
    expect(line.tagName).toBe('P');
    expect(line).toHaveClass('text-sm', 'text-content-secondary');
    expect(screen.queryByText('No property managers yet')).not.toBeInTheDocument();
  });

  it('warns "You will become a property manager." with no code name in view', () => {
    renderClient();
    fireEvent.click(screen.getByTestId('transfer-root-open'));
    const modal = screen.getByTestId('transfer-root-modal');
    expect(within(modal).getByText('You will become a property manager.')).toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(/[a-z]+_[a-z]+/);
  });
});
