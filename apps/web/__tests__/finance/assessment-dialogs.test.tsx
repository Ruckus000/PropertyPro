/**
 * Create and Edit Assessment as dialogs: name, keyboard, and where focus goes on
 * close, including when the control that opened one is gone by then.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'vitest-axe';
import { AssessmentManager } from '@/components/finance/assessment-manager';

type Callbacks = { onSuccess?: () => void; onError?: (e: unknown) => void };

const h = vi.hoisted(() => ({
  assessments: [] as Array<Record<string, unknown>>,
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  pending: false,
}));

vi.mock('@/hooks/use-finance', () => ({
  useAssessments: () => ({ data: h.assessments, isLoading: false, isError: false }),
  useAssessmentLineItems: () => ({ data: [], isLoading: false }),
  useCreateAssessment: () => ({ mutate: h.create, isPending: h.pending }),
  useUpdateAssessment: () => ({ mutate: h.update, isPending: h.pending }),
  useDeleteAssessment: () => ({ mutate: h.remove, isPending: false }),
}));
vi.mock('@/components/finance/assessments-empty', () => ({
  AssessmentsFirstRun: ({ onCreate }: { onCreate: (e: React.MouseEvent<HTMLElement>) => void }) => (
    <button data-hero onClick={onCreate}>Create Assessment</button>
  ),
}));

const DUES = {
  id: 1, communityId: 42, title: 'Monthly dues', description: null, amountCents: 35000, frequency: 'monthly',
  dueDay: 1, lateFeeAmountCents: 2500, lateFeeDaysGrace: 15, startDate: null, endDate: null, isActive: true,
  createdAt: '2026-01-01T00:00:00Z',
};

const ui = () => (
  <>
    <button>Behind</button>
    <AssessmentManager communityId={42} communityType="condo_718" userId="u" userRole="root_manager" timeZone="America/New_York" />
  </>
);

const CASES = [
  ['Create Assessment', 'Create Assessment'],
  ['Edit Assessment', 'Edit'],
] as const;

async function open(title: string, opener: string) {
  const view = render(ui());
  const button = await screen.findByRole('button', { name: opener });
  await userEvent.click(button);
  return { ...view, button, dialog: await screen.findByRole('dialog', { name: title }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  h.assessments = [DUES];
  h.pending = false;
});

describe.each(CASES)('%s dialog', (title, opener) => {
  it('is one named dialog with a heading and a named close button', async () => {
    const { dialog } = await open(title, opener);
    expect(screen.getAllByRole('dialog')).toEqual([dialog]);
    expect(within(dialog).getByRole('heading', { name: title })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });

  it('names every field', async () => {
    const { dialog } = await open(title, opener);
    for (const name of ['Title', 'Description (optional)', 'Amount ($)', 'Frequency', 'Due Day', 'Late Fee ($)', 'Grace Days']) {
      expect(within(dialog).getByLabelText(name)).toBeInTheDocument();
    }
  });

  it('starts on the first field and keeps Tab inside', async () => {
    const { dialog } = await open(title, opener);
    expect(within(dialog).getByLabelText('Title')).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(within(dialog).getByRole('button', { name: 'Close' })).toHaveFocus();
    await userEvent.tab();
    expect(within(dialog).getByLabelText('Title')).toHaveFocus();
  });

  it.each([
    ['Escape', () => userEvent.keyboard('{Escape}')],
    ['Close', () => userEvent.click(screen.getByRole('button', { name: 'Close' }))],
    ['Cancel', () => userEvent.click(screen.getByRole('button', { name: 'Cancel' }))],
  ])('closes on %s and gives focus back to the button that opened it', async (_how, close) => {
    const { button } = await open(title, opener);
    act(() => (document.activeElement as HTMLElement).blur());
    await close();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('keeps what was typed when someone clicks outside', async () => {
    const { dialog } = await open(title, opener);
    await userEvent.click(dialog.previousElementSibling as HTMLElement);
    expect(dialog).toBeInTheDocument();
  });

  it('ignores Escape while a save is on its way, so its error is not lost', async () => {
    h.pending = true;
    const { dialog } = await open(title, opener);
    await userEvent.keyboard('{Escape}');
    expect(dialog).toBeInTheDocument();
  });

  it('announces a validation error', async () => {
    const { dialog } = await open(title, opener);
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: ' ' } });
    fireEvent.submit(dialog.querySelector('form')!);
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Title is required');
  });
});

describe('focus when the opener does not survive', () => {
  const succeed = (mock: typeof h.create) =>
    mock.mockImplementation((_payload: unknown, cb: Callbacks) => cb.onSuccess?.());

  it('goes to the new Create Assessment button once the first assessment replaces the empty state', async () => {
    h.assessments = [];
    succeed(h.create);
    const { dialog, rerender } = await open('Create Assessment', 'Create Assessment');
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Dues');
    await userEvent.type(within(dialog).getByLabelText('Amount ($)'), '350');
    fireEvent.submit(dialog.querySelector('form')!);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(document.querySelector('[data-hero]')).toHaveFocus());

    // The list is refetched after the dialog has closed.
    h.assessments = [DUES];
    rerender(ui());
    const button = screen.getByRole('button', { name: 'Create Assessment' });
    expect(button).not.toHaveAttribute('data-hero');
    expect(button).toHaveFocus();
  });

  it('goes to Create Assessment after the edited assessment is deleted', async () => {
    h.assessments = [DUES, { ...DUES, id: 2, title: 'Roof' }];
    succeed(h.remove);
    const { rerender } = render(ui());
    await userEvent.click((await screen.findAllByRole('button', { name: 'Edit' }))[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Edit Assessment' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm Delete' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Edit' })[0]).toHaveFocus());

    h.assessments = [{ ...DUES, id: 2, title: 'Roof' }];
    rerender(ui());
    expect(screen.getByRole('button', { name: 'Create Assessment' })).toHaveFocus();
  });

  it('does not move focus the person has already put somewhere else', async () => {
    h.assessments = [];
    succeed(h.create);
    const { dialog, rerender } = await open('Create Assessment', 'Create Assessment');
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Dues');
    await userEvent.type(within(dialog).getByLabelText('Amount ($)'), '350');
    fireEvent.submit(dialog.querySelector('form')!);
    await waitFor(() => expect(document.querySelector('[data-hero]')).toHaveFocus());
    act(() => screen.getByRole('button', { name: 'Behind' }).focus());
    h.assessments = [DUES];
    rerender(ui());
    expect(screen.getByRole('button', { name: 'Behind' })).toHaveFocus();
  });
});

describe('an assessment card', () => {
  it('holds two sibling buttons, not one inside the other', async () => {
    const { container } = render(ui());
    const card = screen.getByRole('button', { name: 'Monthly dues' });
    expect(card).toHaveAttribute('aria-pressed', 'false');
    expect(card).not.toContainElement(screen.getByRole('button', { name: 'Edit' }));
    expect(await axe(container)).toHaveNoViolations();
  });

  it('opens its line items from the keyboard', async () => {
    render(ui());
    screen.getByRole('button', { name: 'Monthly dues' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('heading', { name: /Monthly dues — Line Items/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Monthly dues' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('Enter on Edit opens the editor and nothing else', async () => {
    render(ui());
    screen.getByRole('button', { name: 'Edit' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('dialog', { name: 'Edit Assessment' })).toBeInTheDocument();
    expect(screen.queryByText(/Line Items/)).not.toBeInTheDocument();
  });

  it('is clickable anywhere, with Edit above the stretched button', () => {
    render(ui());
    expect(screen.getByRole('button', { name: 'Monthly dues' })).toHaveClass('after:absolute', 'after:inset-0');
    expect(screen.getByRole('button', { name: 'Edit' })).toHaveClass('relative');
  });

  it('keeps the list description in the header, which wraps on a phone', () => {
    render(ui());
    const text = screen.getByText('Create and manage community assessments and dues.');
    expect(text.parentElement).toBe(screen.getByRole('heading', { level: 2, name: 'Assessments' }).parentElement);
  });
});
