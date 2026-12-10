// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ApiRequestError } from '@/lib/api/request-json';

const { createMock, updateMock, deleteMock } = vi.hoisted(() => ({
  createMock: vi.fn(),
  updateMock: vi.fn(),
  deleteMock: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/hooks/use-faq-manage', () => ({
  useCreateFaq: () => ({ mutateAsync: createMock }),
  useUpdateFaq: () => ({ mutateAsync: updateMock }),
  useDeleteFaq: () => ({ mutateAsync: deleteMock }),
}));
vi.mock('@/components/shared/page-header', () => ({
  PageHeader: ({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) => (
    <div>
      <h1>{title}</h1>
      <p>{description}</p>
      {actions}
    </div>
  ),
}));

import { HelpFaqManageClient } from '@/components/help/help-faq-manage-client';

const FAQS = [
  { id: 1, question: 'How do I pay dues?', answer: 'Use the Payments page.', sortOrder: 0 },
  { id: 2, question: 'Where is the gym?', answer: 'Second floor.', sortOrder: 1 },
];

function setup(initial = FAQS) {
  return render(<HelpFaqManageClient communityId={7} initialFaqs={initial} />);
}

describe('HelpFaqManageClient', () => {
  beforeEach(() => {
    createMock.mockReset();
    updateMock.mockReset();
    deleteMock.mockReset();
  });
  afterEach(cleanup);

  it('is a list-template PageLayout with the Manage FAQs header and one filled primary', () => {
    const { container } = setup();
    expect(container.querySelector('[data-page-template="list"]')).not.toBeNull();
    expect(screen.getByRole('heading', { name: 'Manage FAQs' })).toBeTruthy();
    expect(screen.getByText('Review and update the quick-answer help content shown to this community.')).toBeTruthy();
    // Only the header's Add FAQ is filled; row actions are outline.
    const filled = screen.getAllByRole('button').filter((b) => b.className.includes('bg-interactive'));
    expect(filled.map((b) => b.textContent)).toEqual(['Add FAQ']);
  });

  it('opens the form with the question focused; Save is the form’s one filled button', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Edit How do I pay dues?' }));
    const question = screen.getByLabelText('Question') as HTMLInputElement;
    expect(question.value).toBe('How do I pay dues?');
    expect(document.activeElement).toBe(question);
    const region = screen.getByRole('region', { name: 'Edit FAQ' });
    const filled = within(region).getAllByRole('button').filter((b) => b.className.includes('bg-interactive'));
    expect(filled.map((b) => b.textContent)).toEqual(['Save changes']);
    expect(within(region).getByRole('button', { name: 'Cancel' }).className).toContain('border');
  });

  it('asks in an AlertDialog before deleting, and deletes only on confirm', async () => {
    deleteMock.mockResolvedValue(undefined);
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Where is the gym?' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/can’t be undone/)).toBeTruthy();
    expect(deleteMock).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete FAQ' }));
    await waitFor(() => expect(deleteMock).toHaveBeenCalledWith(2));
    await waitFor(() => expect(screen.queryByText('Where is the gym?')).toBeNull());
  });

  it('a failed delete shows the server’s words in the dialog and keeps the FAQ', async () => {
    deleteMock.mockRejectedValue(new ApiRequestError('FAQ is locked', { status: 409 }));
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Where is the gym?' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete FAQ' }));
    expect(await within(dialog).findByText('FAQ is locked')).toBeTruthy();
    expect(screen.getByText('Where is the gym?')).toBeTruthy();
  });

  it('a failed save shows the server’s words and keeps what was typed', async () => {
    updateMock.mockRejectedValue(new ApiRequestError('Answer is too long', { status: 400 }));
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Edit How do I pay dues?' }));
    fireEvent.change(screen.getByLabelText('Answer'), { target: { value: 'My new answer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Answer is too long')).toBeTruthy();
    expect((screen.getByLabelText('Answer') as HTMLTextAreaElement).value).toBe('My new answer');
  });

  it('a request that never got an answer falls back to our sentence', async () => {
    createMock.mockRejectedValue(new TypeError('Failed to fetch'));
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Add FAQ' }));
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'Q?' } });
    fireEvent.change(screen.getByLabelText('Answer'), { target: { value: 'A.' } });
    fireEvent.click(within(screen.getByRole('region', { name: 'Add FAQ' })).getByRole('button', { name: 'Save FAQ' }));
    expect(await screen.findByText('We couldn’t save this FAQ. Please try again.')).toBeTruthy();
    expect((screen.getByLabelText('Question') as HTMLInputElement).value).toBe('Q?');
  });

  it('shows a first-run state with Add FAQ when there are no FAQs', () => {
    setup([]);
    expect(screen.getByText('No FAQs yet')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Add FAQ' }).length).toBe(2);
  });

  it('Add FAQ while adding keeps the typed text and just refocuses Question', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Add FAQ' }));
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'Half typed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add FAQ' }));
    expect((screen.getByLabelText('Question') as HTMLInputElement).value).toBe('Half typed');
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('Add FAQ while editing with unsaved text asks before discarding', async () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Edit How do I pay dues?' }));
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'Changed' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Add FAQ' })[0]!);
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Discard your changes?')).toBeTruthy();
    expect((screen.getByLabelText('Question') as HTMLInputElement).value).toBe('Changed');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect((screen.getByLabelText('Question') as HTMLInputElement).value).toBe('Changed');
  });

  it('Edit on another row with unsaved text asks; Discard switches', async () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Edit How do I pay dues?' }));
    fireEvent.change(screen.getByLabelText('Answer'), { target: { value: 'Typed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Edit Where is the gym?' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect((screen.getByLabelText('Question') as HTMLInputElement).value).toBe('Where is the gym?'));
    expect((screen.getByLabelText('Answer') as HTMLTextAreaElement).value).toBe('Second floor.');
  });

  it('Edit on another row with no typing switches without asking', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Edit How do I pay dues?' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Where is the gym?' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect((screen.getByLabelText('Question') as HTMLInputElement).value).toBe('Where is the gym?');
  });

  it('caps the fields at the contract limits', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Add FAQ' }));
    expect(screen.getByLabelText('Question').getAttribute('maxlength')).toBe('500');
    expect(screen.getByLabelText('Answer').getAttribute('maxlength')).toBe('5000');
  });

  it('Cancel on the delete dialog returns focus to that row’s Delete, leaving an open edit alone', async () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Edit How do I pay dues?' }));
    const del = screen.getByRole('button', { name: 'Delete Where is the gym?' });
    fireEvent.click(del);
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(document.activeElement).toBe(del));
  });

  it('after a delete, focus goes to the next row’s Edit', async () => {
    deleteMock.mockResolvedValue(undefined);
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Delete How do I pay dues?' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete FAQ' }));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit Where is the gym?' })),
    );
  });

  it('a delete that 404s (already removed) drops the row and closes the dialog', async () => {
    deleteMock.mockRejectedValue(new ApiRequestError('FAQ not found', { status: 404 }));
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Where is the gym?' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete FAQ' }));
    await waitFor(() => expect(screen.queryByText('Where is the gym?')).toBeNull());
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });
});
