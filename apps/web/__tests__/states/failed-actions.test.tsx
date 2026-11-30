/**
 * An action that failed must say so. The app has no global mutation error
 * handler, so each of these did nothing visible when its request was refused.
 * Real hooks; only `fetch` is stubbed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const { toastMock, pushMock } = vi.hoisted(() => ({
  toastMock: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
  pushMock: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: toastMock }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: pushMock }) }));

import { PackageLogForm } from '@/components/packages/PackageLogForm';
import { PackagePickupDialog } from '@/components/packages/PackagePickupDialog';
import { DeniedVisitorForm } from '@/components/visitors/DeniedVisitorForm';
import { DeniedVisitorsTab } from '@/components/visitors/DeniedVisitorsTab';
import { useVisitorStaffActions } from '@/components/visitors/use-visitor-staff-actions';
import { ChecklistDetailView } from '@/components/move-checklists/ChecklistDetailView';
import { BroadcastComposer } from '@/components/emergency/BroadcastComposer';
import { WorkOrderCreateSheet } from '@/components/operations/WorkOrderCreateSheet';
import { ReservationCreateSheet } from '@/components/operations/ReservationCreateSheet';
import type { PackageListItem } from '@/hooks/use-packages';
import type { VisitorListItem } from '@/hooks/use-visitors';

type Call = { url: string; method: string; body: Record<string, unknown> | null };
let calls: Call[];
/** First match wins. Anything unmatched is an empty success. */
let routes: Array<{ match: (c: Call) => boolean; status: number; body: unknown }>;

const refusal = (message: string) => ({ error: { code: 'CONFLICT', message } });

function mount(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  calls = [];
  routes = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = {
      url: String(input),
      method: init?.method ?? 'GET',
      body: init?.body ? JSON.parse(String(init.body)) : null,
    };
    calls.push(call);
    const route = routes.find((r) => r.match(call));
    return new Response(JSON.stringify(route?.body ?? { data: [] }), {
      status: route?.status ?? 200,
      headers: { 'content-type': 'application/json' },
    });
  });
});
afterEach(() => vi.unstubAllGlobals());

const on = (method: string, part: string, status: number, body: unknown) =>
  routes.push({ match: (c) => c.method === method && c.url.includes(part), status, body });

const PACKAGE = {
  id: 5, communityId: 42, unitId: 1, recipientName: 'Sam', carrier: 'UPS', trackingNumber: null,
  status: 'received', receivedByStaffId: null, pickedUpAt: null, pickedUpByName: null, notes: null,
  createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
} as PackageListItem;

describe('log a package', () => {
  async function fill(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText('Unit'), '4B');
    await user.type(screen.getByLabelText('Recipient Name'), 'Sam');
  }

  it('saves the whole name typed for "Other", and the box survives typing', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    mount(<PackageLogForm communityId={42} open onOpenChange={onOpenChange} />);
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'Other' }));
    await user.type(screen.getByLabelText('Carrier name'), 'OnTrac');
    expect(screen.getByLabelText('Carrier name')).toHaveValue('OnTrac');
    await user.click(screen.getByRole('button', { name: 'Log Package' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ carrier: 'OnTrac' });
  });

  it.each([
    ['no carrier', false, 'Choose a carrier.'],
    ['"Other" with no name', true, "Enter the carrier's name."],
  ])('says what is missing: %s', async (_label, other, message) => {
    const user = userEvent.setup();
    mount(<PackageLogForm communityId={42} open onOpenChange={vi.fn()} />);
    await fill(user);
    if (other) await user.click(screen.getByRole('button', { name: 'Other' }));
    await user.click(screen.getByRole('button', { name: 'Log Package' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
  });

  it('control: a listed carrier is saved as it is', async () => {
    const user = userEvent.setup();
    mount(<PackageLogForm communityId={42} open onOpenChange={vi.fn()} />);
    await fill(user);
    await user.click(screen.getByRole('button', { name: 'FedEx' }));
    await user.click(screen.getByRole('button', { name: 'Log Package' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ carrier: 'FedEx' }),
    );
  });
});

it('a refused pickup keeps the dialog open and says why', async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  routes.push({ match: (c) => c.method !== 'GET', status: 409, body: refusal('Already picked up.') });
  mount(<PackagePickupDialog communityId={42} pkg={PACKAGE} onClose={onClose} />);
  await user.type(screen.getByLabelText('Picked Up By'), 'Sam');
  await user.click(screen.getByRole('button', { name: 'Confirm Pickup' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Already picked up.');
  expect(onClose).not.toHaveBeenCalled();
});

describe('denied list', () => {
  it('a refused entry keeps the form open and says why', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    on('POST', '/visitors/denied', 409, refusal('Already on the list.'));
    mount(<DeniedVisitorForm communityId={42} open onOpenChange={onOpenChange} />);
    await user.type(screen.getByLabelText('Full Name'), 'Pat');
    await user.type(screen.getByLabelText('Reason'), 'Trespass');
    await user.click(screen.getByRole('button', { name: 'Add Entry' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Already on the list.');
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('a refused Deactivate, and a refused Delete, say so', async () => {
    const user = userEvent.setup();
    const entry = {
      id: 9, communityId: 42, fullName: 'Pat', reason: 'Trespass', deniedByUserId: null, vehiclePlate: null,
      isActive: true, notes: null, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
    };
    on('GET', '/visitors/denied', 200, {
      data: { data: [entry], pagination: { nextCursor: null, hasMore: false, pageSize: 50 } },
    });
    routes.push({ match: (c) => c.method !== 'GET', status: 409, body: refusal('Refused.') });
    mount(<DeniedVisitorsTab communityId={42} />);
    await user.click(await screen.findByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click((await screen.findAllByRole('button', { name: 'Delete' })).at(-1)!);
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledTimes(2));
  });
});

describe('gate actions', () => {
  const visitor = { id: 3, visitorName: 'Lee', vehiclePlate: null } as VisitorListItem;
  function Gate() {
    const { actions, dialogs } = useVisitorStaffActions(42);
    return (
      <>
        <button type="button" onClick={() => void actions.onCheckIn(visitor)}>in</button>
        <button type="button" onClick={() => actions.onRevoke(visitor)}>revoke</button>
        {dialogs}
      </>
    );
  }

  it('warns when the denied list could not be checked', async () => {
    on('GET', '/visitors/denied/match', 500, refusal('boom'));
    mount(<Gate />);
    fireEvent.click(screen.getByText('in'));
    await waitFor(() => expect(toastMock.warning).toHaveBeenCalledTimes(1));
    expect(toastMock.warning.mock.calls[0]![0]).toContain('Lee');
  });

  it('control: no warning when the check ran and matched nobody', async () => {
    mount(<Gate />);
    fireEvent.click(screen.getByText('in'));
    await waitFor(() => expect(calls.some((c) => c.method !== 'GET')).toBe(true));
    expect(toastMock.warning).not.toHaveBeenCalled();
  });

  it('a refused revoke says why and keeps the reason', async () => {
    const user = userEvent.setup();
    routes.push({ match: (c) => c.method !== 'GET', status: 409, body: refusal('Already used.') });
    mount(<Gate />);
    await user.click(screen.getByText('revoke'));
    await user.type(screen.getByPlaceholderText('Required reason'), 'lost');
    await user.click(screen.getByRole('button', { name: 'Revoke Pass' }));
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith('Already used.'));
    expect(screen.getByPlaceholderText('Required reason')).toHaveValue('lost');
  });
});

it('an earlier step that failed is still reported after a later one was sent', async () => {
  on('GET', '/move-checklists/', 200, {
    data: {
      id: 1, communityId: 42, leaseId: 1, unitId: 1, unitLabel: 'Unit 1', residentId: 'r', type: 'move_in',
      checklistData: {}, completedAt: null, completedBy: null,
      createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
    },
  });
  let patches = 0;
  routes.push({ match: (c) => c.method === 'PATCH' && ++patches === 1, status: 409, body: refusal('First refused.') });
  on('PATCH', '/steps/', 200, { data: {} });
  mount(<ChecklistDetailView communityId={42} checklistId={1} onBack={vi.fn()} />);
  const boxes = await screen.findAllByRole('checkbox');
  fireEvent.click(boxes[0]!);
  fireEvent.click(boxes[1]!);
  await waitFor(() =>
    expect(toastMock.error).toHaveBeenCalledWith('First refused.', { id: 'move-checklist-step' }),
  );
});

it('a move-in step that did not save says so', async () => {
  on('GET', '/move-checklists/', 200, {
    data: {
      id: 1, communityId: 42, leaseId: 1, unitId: 1, unitLabel: 'Unit 1', residentId: 'r', type: 'move_in',
      checklistData: {}, completedAt: null, completedBy: null,
      createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
    },
  });
  on('PATCH', '/steps/', 409, refusal('Checklist is closed.'));
  mount(<ChecklistDetailView communityId={42} checklistId={1} onBack={vi.fn()} />);
  fireEvent.click((await screen.findAllByRole('checkbox'))[0]!);
  await waitFor(() =>
    expect(toastMock.error).toHaveBeenCalledWith('Checklist is closed.', { id: 'move-checklist-step' }),
  );
});

describe('emergency alert', () => {
  const composer = () => (
    <BroadcastComposer
      communityId={42} communityName="Sunset" communityType="condo_718" smsEnabled={false}
      timeZone="America/New_York"
    />
  );

  it('says the alert was not prepared, on the step where it failed', async () => {
    const user = userEvent.setup();
    on('POST', '/emergency-broadcasts', 500, refusal('Try later.'));
    mount(composer());
    await user.click(screen.getByRole('button', { name: 'Start from scratch' }));
    const [title] = screen.getAllByRole('textbox');
    await user.type(title!, 'Gas leak');
    await user.type(screen.getAllByRole('textbox')[1]!, 'Leave now');
    await user.click(screen.getByRole('button', { name: 'Next: Recipients' }));
    await user.click(screen.getByRole('button', { name: 'Next: Confirm' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Nothing has been sent.');
    expect(alert).toHaveTextContent('Try later.');
    expect(screen.getByRole('heading', { name: 'Select Recipients' })).toBeVisible();
  });

  it('says the templates did not load', async () => {
    on('GET', '/emergency-broadcasts', 500, refusal('boom'));
    mount(composer());
    expect(await screen.findByRole('alert')).toHaveTextContent("Templates didn't load");
    expect(screen.getByRole('button', { name: 'Start from scratch' })).toBeVisible();
  });
});

it('a work order is filed against the unit picked by its number', async () => {
  const user = userEvent.setup();
  // The id and the number are different on purpose: typing "101" into the old
  // "Unit ID" box would have filed this against unit id 101.
  on('GET', '/api/v1/units', 200, { data: [{ id: 7, communityId: 42, unitNumber: '101', building: null }] });
  mount(<WorkOrderCreateSheet open onClose={vi.fn()} communityId={42} />);
  await user.type(screen.getByLabelText('Title'), 'Fix pump');
  await screen.findByRole('option', { name: 'Unit 101' });
  await user.selectOptions(screen.getByRole('combobox', { name: /^Unit/ }), 'Unit 101');
  await user.click(screen.getByRole('button', { name: 'Dispatch Work Order' }));
  await waitFor(() =>
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ unitId: 7 }),
  );
});

it('a request that never got an answer is described in plain words, not the browser\'s', async () => {
  const user = userEvent.setup();
  vi.stubGlobal('fetch', async () => {
    throw new TypeError('Failed to fetch');
  });
  mount(<PackagePickupDialog communityId={42} pkg={PACKAGE} onClose={vi.fn()} />);
  await user.type(screen.getByLabelText('Picked Up By'), 'Sam');
  await user.click(screen.getByRole('button', { name: 'Confirm Pickup' }));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent("We couldn't record this pickup. Please try again.");
  expect(alert).not.toHaveTextContent('Failed to fetch');
});

describe('a reservation', () => {
  beforeEach(() => {
    on('GET', '/api/v1/units', 200, { data: [{ id: 7, communityId: 42, unitNumber: '101', building: null }] });
    on('GET', '/amenities', 200, {
      data: {
        data: [{ id: 9, name: 'Pool', description: null, location: null, capacity: null, isBookable: true, bookingRules: {} }],
        pagination: { nextCursor: null, hasMore: false, pageSize: 50 },
      },
    });
  });
  const sheet = (isAdmin: boolean) => (
    <ReservationCreateSheet open onClose={vi.fn()} communityId={42} communityTimezone="America/New_York" isAdmin={isAdmin} />
  );

  it('a manager books for the unit picked by its number', async () => {
    const user = userEvent.setup();
    mount(sheet(true));
    await screen.findByRole('option', { name: 'Unit 101' });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Amenity' }), 'Pool');
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '10:00' } });
    fireEvent.change(screen.getByLabelText('End time'), { target: { value: '11:00' } });
    await user.selectOptions(screen.getByRole('combobox', { name: /^Unit/ }), 'Unit 101');
    await user.click(screen.getByRole('button', { name: 'Reserve' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ unitId: 7 }),
    );
  });

  it('does not read every unit in the community for a resident', async () => {
    mount(sheet(false));
    await screen.findByRole('option', { name: 'Pool' });
    expect(calls.filter((c) => c.url.includes('/api/v1/units'))).toEqual([]);
  });
});
