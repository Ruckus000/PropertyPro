/**
 * The e-sign builder shell.
 *
 * The state machine is covered without a DOM in `builder-state.test.ts`. What
 * needs a DOM is what this file tests: which step each entry point opens on,
 * what the two modes ask for, and that a seeded flow re-points the template's
 * fields at recipients rather than dropping them.
 */
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { EsignFieldsSchema } from '@propertypro/shared';

const {
  useEsignTemplateMock,
  useEsignTemplatePdfUrlMock,
  fieldEditorSpy,
  pushMock,
  createSubmissionMock,
  updateTemplateMock,
  createTemplateMock,
  toastSuccessMock,
  toastWarningMock,
  checkPdfBytesMock,
} = vi.hoisted(() => ({
  useEsignTemplateMock: vi.fn(),
  useEsignTemplatePdfUrlMock: vi.fn(),
  fieldEditorSpy: vi.fn(),
  pushMock: vi.fn(),
  createSubmissionMock: vi.fn(),
  updateTemplateMock: vi.fn(),
  createTemplateMock: vi.fn(),
  toastSuccessMock: vi.fn(),
  toastWarningMock: vi.fn(),
  checkPdfBytesMock: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: { success: toastSuccessMock, warning: toastWarningMock, error: vi.fn() } }));
vi.mock('@/lib/esign/pdf-check', () => ({ checkPdfBytes: checkPdfBytesMock }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock('@/hooks/use-esign-templates', () => ({
  useEsignTemplate: useEsignTemplateMock,
  useCreateEsignTemplate: () => ({ mutateAsync: createTemplateMock }),
  useUpdateEsignTemplate: () => ({ mutateAsync: updateTemplateMock }),
  usePresignEsignTemplateUpload: () => ({ mutateAsync: vi.fn() }),
  useImportEsignLibraryDocument: () => ({ mutateAsync: vi.fn() }),
}));

vi.mock('@/hooks/use-esign-template-pdf', () => ({
  useEsignTemplatePdfUrl: useEsignTemplatePdfUrlMock,
}));

vi.mock('@/hooks/use-esign-submissions', () => ({
  useCreateEsignSubmission: () => ({ mutateAsync: createSubmissionMock }),
}));

vi.mock('@/hooks/use-documents', () => ({
  useDocuments: () => ({ data: [], isLoading: false }),
}));

// pdfjs-dist crashes outside a browser; the editor's own behaviour is not what
// this file is about. Recording the props is, because they are the contract
// between the builder and step 3.
vi.mock('@/components/esign/template-field-editor', () => ({
  TemplateFieldEditor: (props: Record<string, unknown>) => {
    fieldEditorSpy(props);
    return <div data-testid="field-editor" />;
  },
}));

import { EsignBuilder } from '@/components/esign/builder/esign-builder';

const SCHEMA: EsignFieldsSchema = {
  version: 1,
  signerRoles: ['owner', 'witness'],
  fields: [
    {
      id: 'f-owner',
      type: 'signature',
      signerRole: 'owner',
      page: 0,
      x: 10,
      y: 10,
      width: 20,
      height: 5,
      required: true,
    },
    {
      id: 'f-witness',
      type: 'date',
      signerRole: 'witness',
      page: 0,
      x: 10,
      y: 40,
      width: 15,
      height: 4,
      required: true,
    },
  ],
};

const TEMPLATE = {
  id: 5,
  name: 'Limited proxy',
  description: 'For annual meetings',
  sourceDocumentPath: 'communities/1/esign-templates/proxy.pdf',
  fieldsSchema: SCHEMA,
};

beforeEach(() => {
  vi.clearAllMocks();
  useEsignTemplateMock.mockReturnValue({ data: undefined, isLoading: false });
  useEsignTemplatePdfUrlMock.mockReturnValue({ data: undefined });
  createSubmissionMock.mockResolvedValue({
    submission: { id: 149 },
    signers: [],
    delivery: { requested: true, sent: 2, waiting: 0, failed: [] },
    replayed: false,
  });
  updateTemplateMock.mockResolvedValue({ id: 5 });
  createTemplateMock.mockResolvedValue({ id: 9 });
  checkPdfBytesMock.mockResolvedValue({ pageCount: 2 });
});

describe('EsignBuilder — from scratch', () => {
  it('opens a send on the document step, with nothing else reachable yet', () => {
    render(<EsignBuilder communityId={1} mode="send" />);

    expect(screen.getByRole('button', { name: 'Document' })).toHaveAttribute(
      'aria-current',
      'step',
    );
    expect(screen.getByRole('button', { name: 'Recipients' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    // A disabled Next that says nothing is how a stepped form strands people.
    expect(screen.getByText(/Choose a document to continue/i)).toBeDefined();
  });

  it('asks a template for signer roles where a send asks for recipients', () => {
    render(<EsignBuilder communityId={1} mode="template" />);

    expect(screen.getByRole('button', { name: 'Signer roles' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Recipients' })).toBeNull();
  });

});

describe('EsignBuilder — seeded from a template', () => {
  beforeEach(() => {
    useEsignTemplateMock.mockReturnValue({ data: TEMPLATE, isLoading: false });
    useEsignTemplatePdfUrlMock.mockReturnValue({
      data: { pdfUrl: 'https://signed.example/proxy.pdf' },
    });
  });

  it('opens a send on the recipients step, which is what a template cannot supply', () => {
    render(<EsignBuilder communityId={1} mode="send" templateId={5} />);

    expect(screen.getByRole('button', { name: 'Recipients' })).toHaveAttribute(
      'aria-current',
      'step',
    );
    // One row per role the template declares, waiting for a real person.
    expect(screen.getByDisplayValue('owner')).toBeDefined();
    expect(screen.getByDisplayValue('witness')).toBeDefined();
  });

  it('opens an edit on the fields step, which is what an edit is for', () => {
    render(<EsignBuilder communityId={1} mode="template" templateId={5} isEdit />);

    expect(screen.getByRole('button', { name: 'Place fields' })).toHaveAttribute(
      'aria-current',
      'step',
    );
    expect(screen.getByTestId('field-editor')).toBeDefined();
  });

  it('re-points the template’s fields at recipients, keeping every one', () => {
    // Fields address a recipient, not a role: two recipients may share a role
    // and a role may be renamed, so a field keyed on a role string would end up
    // following the wrong person.
    render(<EsignBuilder communityId={1} mode="template" templateId={5} isEdit />);

    const props = fieldEditorSpy.mock.calls.at(-1)![0] as {
      signerRoles: string[];
      roleLabels: Record<string, string>;
      fields: Array<{ id: string; signerRole: string }>;
    };

    expect(props.fields).toHaveLength(2);
    // Each field now names a recipient id, and every one is a real recipient.
    for (const f of props.fields) {
      expect(props.signerRoles).toContain(f.signerRole);
    }
    // The two fields belong to different recipients, as they did to roles.
    expect(props.fields[0]!.signerRole).not.toBe(props.fields[1]!.signerRole);
    expect(Object.values(props.roleLabels).sort()).toEqual(['owner', 'witness']);
  });

  it('ends an edit with Save changes, not Send', () => {
    render(<EsignBuilder communityId={1} mode="template" templateId={5} isEdit />);

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(screen.getByRole('button', { name: /Save changes/ })).toBeDefined();
    expect(screen.queryByRole('button', { name: /Send for signing/i })).toBeNull();
  });

  it('hands the editor the stored PDF rather than waiting for an upload', () => {
    render(<EsignBuilder communityId={1} mode="template" templateId={5} isEdit />);

    const props = fieldEditorSpy.mock.calls.at(-1)![0] as {
      pdfUrl: string | null;
      pdfData: Uint8Array | null;
    };
    expect(props.pdfUrl).toBe('https://signed.example/proxy.pdf');
    expect(props.pdfData).toBeNull();
  });
});

describe('EsignBuilder — page frame', () => {
  it('has one h1, named for the mode', () => {
    const { unmount } = render(<EsignBuilder communityId={1} mode="send" />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Send for signature' })).toBeDefined();
    unmount();

    render(<EsignBuilder communityId={1} mode="template" />);
    expect(screen.getByRole('heading', { level: 1, name: 'New template' })).toBeDefined();
  });

  it('puts Cancel alone in the header, back to the E-Sign home', () => {
    render(<EsignBuilder communityId={1} mode="send" />);

    const cancel = screen.getByRole('link', { name: 'Cancel' });
    expect(cancel.getAttribute('href')).toBe('/esign?communityId=1');
    // Cancel is the header's only action; Back / Next / commit are in the footer bar.
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDefined();
  });

  it('cancels an edit back to the template it was editing', () => {
    useEsignTemplateMock.mockReturnValue({ data: TEMPLATE, isLoading: false });
    render(<EsignBuilder communityId={1} mode="template" templateId={5} isEdit />);

    expect(screen.getByRole('link', { name: 'Cancel' }).getAttribute('href')).toBe(
      '/esign/templates/5?communityId=1',
    );
  });

  it('holds the commit button back until the Review step', () => {
    useEsignTemplateMock.mockReturnValue({ data: TEMPLATE, isLoading: false });
    useEsignTemplatePdfUrlMock.mockReturnValue({ data: { pdfUrl: 'https://signed.example/p.pdf' } });
    render(<EsignBuilder communityId={1} mode="template" templateId={5} isEdit />);

    // Step 3 of 4: Next, no commit.
    expect(screen.queryByRole('button', { name: /Save changes/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('button', { name: /Save changes/ })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  });

  it('keeps the no-community hint on the page frame', async () => {
    const { EsignBuilderNoCommunity } = await import('@/components/esign/builder/esign-builder');
    render(<EsignBuilderNoCommunity />);
    expect(screen.getByRole('heading', { level: 1, name: 'New Template' })).toBeDefined();
    expect(screen.getByText(/query parameter to create a template/)).toBeDefined();
  });
});


// ---------------------------------------------------------------------------
// What the author does, end to end, with the editor stood in for
// ---------------------------------------------------------------------------

type EditorProps = {
  signerRoles: string[];
  roleLabels: Record<string, string>;
  fields: Array<{ id: string; signerRole: string }>;
  onFieldPlace: (i: { id: string; recipientId: string; type: string; page: number; x: number; y: number }) => void;
};
const editorProps = () => fieldEditorSpy.mock.calls.at(-1)![0] as EditorProps;

/** A send seeded from the two-role template, with both people filled in. */
async function seededSend(user: ReturnType<typeof userEvent.setup>) {
  useEsignTemplateMock.mockReturnValue({ data: TEMPLATE, isLoading: false });
  useEsignTemplatePdfUrlMock.mockReturnValue({ data: { pdfUrl: 'https://signed.example/proxy.pdf' } });
  const view = render(<EsignBuilder communityId={1} mode="send" templateId={5} />);
  const names = screen.getAllByLabelText(/^Name \*/);
  const emails = screen.getAllByLabelText(/^Email \*/);
  await user.type(names[0]!, 'Ann Alvarez');
  await user.type(emails[0]!, 'ann@example.com');
  await user.type(names[1]!, 'Bob Brown');
  await user.type(emails[1]!, 'bob@example.com');
  return view;
}

async function sendIt(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.click(screen.getByRole('button', { name: /Send for signing/ }));
}

const resolved = (delivery: unknown, replayed = false) => ({
  submission: { id: 149 },
  signers: [],
  delivery,
  replayed,
});

describe('EsignBuilder — what the toast claims', () => {
  it('names who is waiting for their turn', async () => {
    const user = userEvent.setup();
    createSubmissionMock.mockResolvedValue(
      resolved({ requested: true, sent: 1, waiting: 1, failed: [] }),
    );
    await seededSend(user);
    await sendIt(user);
    await waitFor(() =>
      expect(toastSuccessMock).toHaveBeenCalledWith(
        'Sent to Ann Alvarez. Bob Brown will be emailed when it is their turn.',
      ),
    );
  });

  it('warns, by name, about anyone who could not be emailed and does not call them sent', async () => {
    const user = userEvent.setup();
    createSubmissionMock.mockResolvedValue(
      resolved({ requested: true, sent: 1, waiting: 0, failed: [{ signerId: 2, name: 'Bob Brown' }] }),
    );
    await seededSend(user);
    await sendIt(user);
    await waitFor(() => expect(toastWarningMock).toHaveBeenCalled());
    const text = toastWarningMock.mock.calls[0]![0] as string;
    expect(text).toContain('Sent to Ann Alvarez.');
    expect(text).toContain('Bob Brown may not have received their link.');
    expect(text).toMatch(/copy their link or send a reminder/);
    expect(text).not.toContain('Sent to Ann Alvarez and Bob Brown');
    expect(toastSuccessMock).not.toHaveBeenCalled();
    expect(pushMock).toHaveBeenCalledWith('/esign/submissions/149?communityId=1');
  });

  it('claims no one was sent to when every send failed', async () => {
    const user = userEvent.setup();
    createSubmissionMock.mockResolvedValue(
      resolved({
        requested: true,
        sent: 0,
        waiting: 0,
        failed: [
          { signerId: 1, name: 'Ann Alvarez' },
          { signerId: 2, name: 'Bob Brown' },
        ],
      }),
    );
    await seededSend(user);
    await sendIt(user);
    await waitFor(() => expect(toastWarningMock).toHaveBeenCalled());
    expect(toastWarningMock.mock.calls[0]![0]).not.toMatch(/Sent to/);
  });

  it('says a replayed request already exists, and claims nothing about its emails', async () => {
    const user = userEvent.setup();
    createSubmissionMock.mockResolvedValue(resolved(null, true));
    await seededSend(user);
    await sendIt(user);
    await waitFor(() =>
      expect(toastWarningMock).toHaveBeenCalledWith(
        'This request was already created. Check below that each signer was emailed.',
      ),
    );
  });
});

describe('EsignBuilder — a replayed request with email off', () => {
  it('tells the sender to copy the links, using what the server returned about the request', async () => {
    const user = userEvent.setup();
    createSubmissionMock.mockResolvedValue({
      ...resolved(null, true),
      submission: { id: 149, sendEmail: false, signingOrder: 'parallel', status: 'pending' },
    });
    await seededSend(user);
    await sendIt(user);
    await waitFor(() =>
      expect(toastWarningMock).toHaveBeenCalledWith(
        'This request was already created. Copy the links to share it.',
      ),
    );
  });
});

describe('EsignBuilder — one request per attempt', () => {
  const keyOf = (call: number) =>
    (createSubmissionMock.mock.calls[call]![0] as { requestKey?: string }).requestKey;

  it('sends a key, and the same key when it is pressed again after a lost response', async () => {
    const user = userEvent.setup();
    createSubmissionMock.mockRejectedValueOnce(new Error('Failed to fetch'));
    await seededSend(user);
    await sendIt(user);
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: /Send for signing/ }));
    await waitFor(() => expect(createSubmissionMock).toHaveBeenCalledTimes(2));
    expect(keyOf(0)).toMatch(/^[0-9a-f-]{36}$/);
    expect(keyOf(1)).toBe(keyOf(0));
  });

  it('sends a new key once anything has been edited', async () => {
    const user = userEvent.setup();
    createSubmissionMock.mockRejectedValueOnce(new Error('Failed to fetch'));
    await seededSend(user);
    await sendIt(user);
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.type(screen.getAllByLabelText(/^Name \*/)[1]!, 'e');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: /Send for signing/ }));
    await waitFor(() => expect(createSubmissionMock).toHaveBeenCalledTimes(2));
    expect(keyOf(1)).not.toBe(keyOf(0));
  });

  it('posts once on a double click', async () => {
    const user = userEvent.setup();
    let release!: (v: unknown) => void;
    createSubmissionMock.mockImplementation(() => new Promise((r) => { release = r; }));
    await seededSend(user);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    const send = screen.getByRole('button', { name: /Send for signing/ });
    fireEvent.click(send);
    fireEvent.click(send);
    await waitFor(() => expect(createSubmissionMock).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(createSubmissionMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      release(resolved({ requested: true, sent: 2, waiting: 0, failed: [] }));
    });
  });
});

describe('EsignBuilder — what the steps say about email', () => {
  it('says each person is emailed when it is their turn, only for one-after-another with email on', async () => {
    const user = userEvent.setup();
    await seededSend(user);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    // Review step, parallel.
    expect(screen.getByText('Each recipient is emailed their link')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.queryByText('Each person is emailed when it is their turn.')).toBeNull();
    await user.selectOptions(screen.getByLabelText('Order'), 'sequential');
    expect(screen.getByText('Each person is emailed when it is their turn.')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Each recipient is emailed when it is their turn')).toBeDefined();
  });

  it('says no signer will be emailed unless the sender sends a reminder, when email is off', async () => {
    const user = userEvent.setup();
    await seededSend(user);
    await user.click(screen.getByLabelText(/Email each recipient their link/));
    expect(screen.getByText(/No signer will be emailed about this request unless you send a reminder\./)).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText(/No signer will be emailed about this request unless you send a reminder\./)).toBeDefined();
    expect(screen.queryByText(/Each recipient is emailed/)).toBeNull();
  });
});

describe('EsignBuilder — recipients step', () => {
  it('hides the internal role when sending a fresh document, and shows the person instead', async () => {
    render(<EsignBuilder communityId={1} mode="send" />);
    // Reach step 2 with a document in hand.
    const user = userEvent.setup();
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['%PDF-'], 'proxy.pdf', { type: 'application/pdf' });
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new ArrayBuffer(8) });
    await user.upload(input, file);
    await user.click(await screen.findByRole('button', { name: 'Recipients' }));

    expect(screen.queryByLabelText(/^Role \*/)).toBeNull();
    await user.type(screen.getByLabelText(/^Name \*/), 'Ann Alvarez');
    expect(screen.getByText('Ann Alvarez')).toBeDefined();
  });

  it('shows the role when it came from a template, because the layout is keyed on it', async () => {
    await seededSend(userEvent.setup());
    expect(screen.getAllByLabelText(/^Role \*/)).toHaveLength(2);
  });

  it('moves a recipient up and down with real buttons', async () => {
    const user = userEvent.setup();
    await seededSend(user);

    expect(screen.getByRole('button', { name: 'Move Ann Alvarez up' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Move Ann Alvarez down' }));
    const names = screen.getAllByLabelText(/^Name \*/) as HTMLInputElement[];
    expect(names.map((n) => n.value)).toEqual(['Bob Brown', 'Ann Alvarez']);
    expect(screen.getByRole('button', { name: 'Move Ann Alvarez down' })).toBeDisabled();
  });

  it('asks before removing a recipient who has fields, and says how many go', async () => {
    const user = userEvent.setup();
    await seededSend(user);

    await user.click(screen.getByRole('button', { name: 'Remove Bob Brown' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/1 field placed for Bob Brown will be removed too/)).toBeDefined();

    await user.click(within(dialog).getByRole('button', { name: 'Go back' }));
    expect(screen.getAllByLabelText(/^Name \*/)).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Remove Bob Brown' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.getAllByLabelText(/^Name \*/)).toHaveLength(1));
  });
});

describe('EsignBuilder — changing the document', () => {
  it('asks first, says how many fields go, and clears them when confirmed', async () => {
    const user = userEvent.setup();
    await seededSend(user);
    await user.click(screen.getByRole('button', { name: 'Document' }));

    await user.click(screen.getByRole('button', { name: 'Change' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/The 2 fields you placed will be removed/)).toBeDefined();
    // Nothing has changed yet.
    expect(screen.queryByRole('button', { name: 'Select PDF' })).toBeNull();

    await user.click(within(dialog).getByRole('button', { name: 'Change document' }));
    expect(await screen.findByRole('button', { name: 'Select PDF' })).toBeDefined();

    // A different file arrives; the old layout does not come with it.
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['%PDF-'], 'shorter.pdf', { type: 'application/pdf' });
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new ArrayBuffer(8) });
    await user.upload(input, file);
    await user.click(await screen.findByRole('button', { name: 'Place fields' }));
    expect(editorProps().fields).toEqual([]);
  });

  it('keeps a document the author swapped in when the old template link arrives late', async () => {
    const user = userEvent.setup();
    const view = await seededSend(user);
    await user.click(screen.getByRole('button', { name: 'Document' }));
    await user.click(screen.getByRole('button', { name: 'Change' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Change document' }));
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['%PDF-'], 'shorter.pdf', { type: 'application/pdf' });
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new ArrayBuffer(8) });
    await user.upload(input, file);
    await user.click(await screen.findByRole('button', { name: 'Place fields' }));

    // The template's refreshed link lands after the swap.
    useEsignTemplatePdfUrlMock.mockReturnValue({ data: { pdfUrl: 'https://signed.example/late.pdf' } });
    view.rerender(<EsignBuilder communityId={1} mode="send" templateId={5} />);

    const props = fieldEditorSpy.mock.calls.at(-1)![0] as { pdfUrl: string | null };
    expect(props.pdfUrl).not.toBe('https://signed.example/late.pdf');
  });

  it('refuses a protected PDF where it is picked, with the reason', async () => {
    checkPdfBytesMock.mockRejectedValueOnce(
      new Error('This PDF is password-protected or restricted, so it cannot be signed.'),
    );
    render(<EsignBuilder communityId={1} mode="send" />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['%PDF-'], 'locked.pdf', { type: 'application/pdf' });
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new ArrayBuffer(8) });
    await userEvent.setup().upload(input, file);

    expect((await screen.findByRole('alert')).textContent).toContain('password-protected');
    expect(screen.getByRole('button', { name: 'Select PDF' })).toBeDefined();
  });
});

describe('EsignBuilder — leaving with work in hand', () => {
  it('lets Cancel through when nothing has been entered', async () => {
    render(<EsignBuilder communityId={1} mode="send" />);
    const cancel = screen.getByRole('link', { name: 'Cancel' });
    const notPrevented = fireEvent.click(cancel);
    expect(notPrevented).toBe(true);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('warns before the tab is closed while there is unsaved work, and not before', async () => {
    const user = userEvent.setup();
    useEsignTemplateMock.mockReturnValue({ data: TEMPLATE, isLoading: false });
    render(<EsignBuilder communityId={1} mode="send" templateId={5} />);

    const clean = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);

    await user.type(screen.getAllByLabelText(/^Name \*/)[0]!, 'Ann');
    const dirty = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });

  it('asks on Cancel once something is entered', async () => {
    const user = userEvent.setup();
    useEsignTemplateMock.mockReturnValue({ data: TEMPLATE, isLoading: false });
    render(<EsignBuilder communityId={1} mode="send" templateId={5} />);
    await user.type(screen.getAllByLabelText(/^Name \*/)[0]!, 'Ann');

    await user.click(screen.getByRole('link', { name: 'Cancel' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Leave without saving?')).toBeDefined();
    expect(pushMock).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Leave' }));
    expect(pushMock).toHaveBeenCalledWith('/esign?communityId=1');
  });
});

describe('EsignBuilder — sending', () => {
  it('says who it went to and lands on the new request', async () => {
    const user = userEvent.setup();
    await seededSend(user);
    await sendIt(user);

    await waitFor(() => expect(createSubmissionMock).toHaveBeenCalledTimes(1));
    expect(toastSuccessMock).toHaveBeenCalledWith('Sent to Ann Alvarez and Bob Brown.');
    expect(pushMock).toHaveBeenCalledWith('/esign/submissions/149?communityId=1');
  });

  it('says to copy the links when no email goes out', async () => {
    const user = userEvent.setup();
    await seededSend(user);
    await user.click(screen.getByLabelText(/Email each recipient their link/));
    createSubmissionMock.mockResolvedValue({
      submission: { id: 149 },
      signers: [],
      delivery: { requested: false, sent: 0, waiting: 0, failed: [] },
      replayed: false,
    });
    await sendIt(user);

    await waitFor(() => expect(toastSuccessMock).toHaveBeenCalled());
    expect(toastSuccessMock).toHaveBeenCalledWith('Created. Copy the links to share it.');
  });

  it('keeps the template link for an untouched layout even when its keys come back reordered', async () => {
    const user = userEvent.setup();
    // The database returns jsonb with its own key order.
    useEsignTemplateMock.mockReturnValue({
      data: {
        ...TEMPLATE,
        fieldsSchema: {
          signerRoles: ['witness', 'owner'],
          fields: [...SCHEMA.fields].reverse().map((f) => Object.fromEntries(Object.entries(f).reverse())),
          version: 1,
        },
      },
      isLoading: false,
    });
    useEsignTemplatePdfUrlMock.mockReturnValue({ data: { pdfUrl: 'https://signed.example/proxy.pdf' } });
    render(<EsignBuilder communityId={1} mode="send" templateId={5} />);
    await user.type(screen.getAllByLabelText(/^Name \*/)[0]!, 'Ann Alvarez');
    await user.type(screen.getAllByLabelText(/^Email \*/)[0]!, 'ann@example.com');
    await user.type(screen.getAllByLabelText(/^Name \*/)[1]!, 'Bob Brown');
    await user.type(screen.getAllByLabelText(/^Email \*/)[1]!, 'bob@example.com');
    await sendIt(user);

    await waitFor(() => expect(createSubmissionMock).toHaveBeenCalled());
    const payload = createSubmissionMock.mock.calls[0]![0] as Record<string, unknown>;
    expect(payload.templateId).toBe(5);
    expect(payload.document).toBeUndefined();
  });

  it('sends its own document once a field has been removed', async () => {
    const user = userEvent.setup();
    await seededSend(user);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    // Remove the witness's field through the editor's own callback.
    act(() => {
      const p = fieldEditorSpy.mock.calls.at(-1)![0] as {
        fields: Array<{ id: string }>;
        onFieldsChange: (n: unknown[]) => void;
      };
      p.onFieldsChange(p.fields.filter((f) => f.id !== 'f-witness'));
    });
    // The witness now has nothing to fill in, so the gate holds: give them a field back.
    act(() => {
      const p = editorProps();
      p.onFieldPlace({ id: 'new', recipientId: p.signerRoles[1]!, type: 'text', page: 0, x: 50, y: 50 });
    });
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: /Send for signing/ }));

    await waitFor(() => expect(createSubmissionMock).toHaveBeenCalled());
    const payload = createSubmissionMock.mock.calls[0]![0] as { templateId?: number; document?: { name: string } };
    expect(payload.templateId).toBeUndefined();
    expect(payload.document?.name).toBe('Limited proxy');
  });

  it('gives every recipient a different role, even after one is removed and another added', async () => {
    const user = userEvent.setup();
    render(<EsignBuilder communityId={1} mode="template" />);
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['%PDF-'], 'proxy.pdf', { type: 'application/pdf' });
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new ArrayBuffer(8) });
    await user.upload(input, file);
    await user.click(await screen.findByRole('button', { name: 'Signer roles' }));

    await user.click(screen.getByRole('button', { name: 'Add a role' }));
    await user.click(screen.getByRole('button', { name: 'Remove owner' }));
    await user.click(screen.getByRole('button', { name: 'Add a role' }));

    const roles = (screen.getAllByLabelText(/^Role \*/) as HTMLInputElement[]).map((r) => r.value);
    expect(roles).toEqual(['signer_2', 'signer_3']);
  });
});

describe('EsignBuilder — saving an edited template', () => {
  beforeEach(() => {
    useEsignTemplateMock.mockReturnValue({
      data: { ...TEMPLATE, templateType: 'proxy', description: 'For annual meetings' },
      isLoading: false,
    });
    useEsignTemplatePdfUrlMock.mockReturnValue({ data: { pdfUrl: 'https://signed.example/p.pdf' } });
  });

  it('carries the type, and a cleared description as null, but not an unchanged file', async () => {
    const user = userEvent.setup();
    render(<EsignBuilder communityId={1} mode="template" templateId={5} isEdit />);
    // The seeded type is loaded, not reset to custom.
    await user.click(screen.getByRole('button', { name: 'Signer roles' }));
    expect(screen.getByLabelText('Type')).toHaveValue('proxy');
    await user.clear(screen.getByLabelText('Description'));

    await user.click(screen.getByRole('button', { name: 'Place fields' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: /Save changes/ }));

    await waitFor(() => expect(updateTemplateMock).toHaveBeenCalled());
    const payload = updateTemplateMock.mock.calls[0]![0] as Record<string, unknown>;
    expect(payload).toMatchObject({ templateId: 5, templateType: 'proxy', description: null });
    expect('sourceDocumentPath' in payload).toBe(false);
  });
});
