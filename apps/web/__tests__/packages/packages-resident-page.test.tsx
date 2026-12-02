import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'vitest-axe';

const { useMyPackagesMock, refetch } = vi.hoisted(() => ({
  useMyPackagesMock: vi.fn(),
  refetch: vi.fn(),
}));

vi.mock('@/hooks/use-packages', () => ({
  useMyPackages: useMyPackagesMock,
}));

import { PageAsOfProvider, usePageAsOf } from '@/components/layout/page-as-of';
import { PackagesResidentPage } from '@/components/packages/packages-resident-page';
import type { PackageListItem } from '@/hooks/use-packages';

function pkg(id: number, status: PackageListItem['status']): PackageListItem {
  return {
    id,
    communityId: 1,
    unitId: 1,
    unitLabel: 'Unit 1A',
    recipientName: `Resident ${id}`,
    carrier: id === 1 ? 'UPS' : 'FedEx',
    trackingNumber: id === 1 ? '1Z999' : null,
    status,
    receivedByStaffId: null,
    pickedUpAt: null,
    pickedUpByName: null,
    notes: null,
    createdAt: '2026-03-01T10:00:00.000Z',
    updatedAt: '2026-03-01T10:00:00.000Z',
  };
}

function result(over: Record<string, unknown>) {
  return { data: undefined, isLoading: false, isError: false, error: null, refetch, ...over };
}

const two = [pkg(1, 'received'), pkg(2, 'notified')];

describe('PackagesResidentPage', () => {
  beforeEach(() => {
    refetch.mockReset();
    useMyPackagesMock.mockReset();
    useMyPackagesMock.mockReturnValue(result({ data: two }));
  });

  it('draws no panel and no management figures', () => {
    const { container } = render(<PackagesResidentPage communityId={1} />);
    expect(screen.getByRole('heading', { level: 1, name: 'My packages' })).toBeVisible();
    expect(container.querySelector('aside')).toBeNull();
    expect(screen.queryByText(/awaiting pickup/i)).toBeNull();
  });

  it('says Ready to collect for both received and notified packages', () => {
    render(<PackagesResidentPage communityId={1} />);
    const [first, second] = screen.getAllByRole('listitem');
    expect(first).toHaveTextContent(/Ready to collect · Received Mar 1, 2026/);
    expect(second).toHaveTextContent(/Ready to collect · Received Mar 1, 2026/);
    expect(screen.getByText('UPS')).toBeInTheDocument();
    expect(screen.getByText('1Z999')).toBeInTheDocument();
  });

  it('shows the first-run heading and no button when there are no packages', () => {
    useMyPackagesMock.mockReturnValue(result({ data: [] }));
    render(<PackagesResidentPage communityId={1} />);
    expect(screen.getByRole('heading', { level: 2, name: 'No packages waiting for you' })).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('marks the section busy while loading, with the title painted', () => {
    useMyPackagesMock.mockReturnValue(result({ isLoading: true }));
    const { container } = render(<PackagesResidentPage communityId={1} />);
    expect(screen.getByRole('heading', { level: 1, name: 'My packages' })).toBeVisible();
    expect(container.querySelector('section[aria-busy="true"]')).not.toBeNull();
  });

  it('shows an alert with a retry on error', async () => {
    const user = userEvent.setup();
    useMyPackagesMock.mockReturnValue(result({ isError: true, error: new Error('boom') }));
    render(<PackagesResidentPage communityId={1} />);
    expect(screen.getByRole('alert')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('shows the unit-link state, not an error, when the API says no unit is associated', () => {
    useMyPackagesMock.mockReturnValue(
      result({ isError: true, error: Object.assign(new Error('forbidden'), { status: 403, code: 'NO_UNIT_ASSOCIATION' }) }),
    );
    render(<PackagesResidentPage communityId={7} />);
    expect(screen.getByRole('heading', { name: "Your account isn't linked to a unit yet" })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Contact management' })).toHaveAttribute(
      'href',
      '/help/contact?communityId=7',
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('has no axe violations on the empty state', async () => {
    useMyPackagesMock.mockReturnValue(result({ data: [] }));
    const { container } = render(<PackagesResidentPage communityId={1} />);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('has no axe violations', async () => {
    const { container } = render(<PackagesResidentPage communityId={1} />);
    expect(container.querySelectorAll('li')).toHaveLength(2);
    expect(await axe(container)).toHaveNoViolations();
  });
});

function StampProbe() {
  const at = usePageAsOf();
  return <p data-testid="as-of">{at ? at.toISOString() : 'none'}</p>;
}

describe('PackagesResidentPage running head', () => {
  const stamped = (props: Record<string, unknown>) => {
    useMyPackagesMock.mockReturnValue(result(props));
    render(
      <PageAsOfProvider>
        <StampProbe />
        <PackagesResidentPage communityId={1} />
      </PageAsOfProvider>,
    );
  };

  it('stamps the strip with when the list was read', () => {
    stamped({ data: two, dataUpdatedAt: 1_790_000_000_000 });
    expect(screen.getByTestId('as-of')).toHaveTextContent(new Date(1_790_000_000_000).toISOString());
  });

  it('has no stamp after a failed first load', () => {
    stamped({ data: undefined, isError: true, dataUpdatedAt: 0 });
    expect(screen.getByTestId('as-of')).toHaveTextContent('none');
  });

  it('has no stamp when a refetch failed over cached rows', () => {
    stamped({ data: two, isError: true, dataUpdatedAt: 1_790_000_000_000 });
    expect(screen.getByTestId('as-of')).toHaveTextContent('none');
  });
});
