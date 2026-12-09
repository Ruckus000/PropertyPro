/**
 * Roles & access on the settings template: section skeletons, a failed roster
 * read says so with a retry, an empty list is one line, and the transfer
 * warning never prints a code name.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';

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
  it('draws three section skeletons while the roster loads', () => {
    rosterMock.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() });
    renderClient();
    const loading = screen.getByTestId('roles-access-loading');
    expect(within(loading).getAllByTestId('roles-access-skeleton')).toHaveLength(3);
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
