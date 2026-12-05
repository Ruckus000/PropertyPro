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

// jsdom implements neither, and the shared Select (Radix) calls both.
Element.prototype.hasPointerCapture = () => false;
Element.prototype.scrollIntoView = () => {};

const {
  useEsignTemplatesMock,
  useEsignTemplateMock,
  useEsignTemplatePdfUrlMock,
  fieldEditorSpy,
  pushMock,
  createSubmissionMock,
  useEsignSubmissionMock,
  updateTemplateMock,
  createTemplateMock,
  toastSuccessMock,
  toastWarningMock,
  checkPdfBytesMock,
} = vi.hoisted(() => ({
  useEsignTemplateMock: vi.fn(),
  useEsignTemplatesMock: vi.fn(),
  useEsignTemplatePdfUrlMock: vi.fn(),
  fieldEditorSpy: vi.fn(),
  pushMock: vi.fn(),
  createSubmissionMock: vi.fn(),
  useEsignSubmissionMock: vi.fn(),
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
  useEsignTemplates: useEsignTemplatesMock,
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
  useEsignSubmission: useEsignSubmissionMock,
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
  useEsignSubmissionMock.mockReturnValue({ data: undefined, isLoading: false, isError: false });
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
    expect(Object.values(props.roleLabels).sort()).toEqual(['Owner', 'Witness']);
  });

  it('ends an edit with Save Changes, not Send', () => {
    render(<EsignBuilder communityId={1} mode="template" templateId={5} isEdit />);

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(screen.getByRole('button', { name: /Save Changes/ })).toBeDefined();
    expect(screen.queryByRole('button', { name: /Send for Signing/ })).toBeNull();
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
    expect(screen.queryByRole('button', { name: /Save Changes/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('button', { name: /Save Changes/ })).toBeDefined();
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
  await user.click(screen.getByRole('button', { name: /Send for Signing/ }));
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
    await user.click(screen.getByRole('button', { name: /Send for Signing/ }));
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
    await user.click(screen.getByRole('button', { name: /Send for Signing/ }));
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
    const send = screen.getByRole('button', { name: /Send for Signing/ });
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
    await user.click(screen.getByLabelText('Order'));
    await user.click(await screen.findByRole('option', { name: 'One after another, in order' }));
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

    await user.click(within(dialog).getByRole('button', { name: 'Go Back' }));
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

    await user.click(within(dialog).getByRole('button', { name: 'Change Document' }));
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
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Change Document' }));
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
    await user.click(screen.getByRole('button', { name: /Send for Signing/ }));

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

    await user.click(screen.getByRole('button', { name: 'Add Role' }));
    await user.click(screen.getByRole('button', { name: 'Remove Owner' }));
    await user.click(screen.getByRole('button', { name: 'Add Role' }));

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
    expect(screen.getByLabelText('Type')).toHaveTextContent('Proxy');
    await user.clear(screen.getByLabelText('Description'));

    await user.click(screen.getByRole('button', { name: 'Place fields' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: /Save Changes/ }));

    await waitFor(() => expect(updateTemplateMock).toHaveBeenCalled());
    const payload = updateTemplateMock.mock.calls[0]![0] as Record<string, unknown>;
    expect(payload).toMatchObject({ templateId: 5, templateType: 'proxy', description: null });
    expect('sourceDocumentPath' in payload).toBe(false);
  });
});


describe('EsignBuilder — the emailed code', () => {
  const ASK = /Ask each signer for a code we email them/;

  it('is off by default, with its own words, and is sent as off', async () => {
    const user = userEvent.setup();
    await seededSend(user);
    expect(screen.getByLabelText(ASK)).not.toBeChecked();
    expect(
      screen.getByText(/A link alone will not open the document\. Each person enters a code sent to their own email address\. You can turn this off, or let one person through, later\./),
    ).toBeDefined();
    await sendIt(user);
    await waitFor(() => expect(createSubmissionMock).toHaveBeenCalled());
    expect((createSubmissionMock.mock.calls[0]![0] as { requireCode: boolean }).requireCode).toBe(false);
  });

  it('is sent as on when ticked, and Review says so under Delivery', async () => {
    const user = userEvent.setup();
    await seededSend(user);
    await user.click(screen.getByLabelText(ASK));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Each recipient enters a code emailed to them')).toBeDefined();
    await user.click(screen.getByRole('button', { name: /Send for Signing/ }));
    await waitFor(() => expect(createSubmissionMock).toHaveBeenCalled());
    expect((createSubmissionMock.mock.calls[0]![0] as { requireCode: boolean }).requireCode).toBe(true);
  });

  it('says codes are still emailed on request when email is off, in Step 2 and in Review', async () => {
    const user = userEvent.setup();
    await seededSend(user);
    await user.click(screen.getByLabelText(/Email each recipient their link/));
    await user.click(screen.getByLabelText(ASK));
    expect(screen.getByText(/Codes are still emailed when a signer asks for one\./)).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(
      screen.getByText('Each recipient enters a code emailed to them. Codes are still emailed when a signer asks for one.'),
    ).toBeDefined();
  });

  it('is not offered when building a template', () => {
    render(<EsignBuilder communityId={1} mode="template" />);
    expect(screen.queryByLabelText(ASK)).toBeNull();
  });
});

describe('EsignBuilder — send again from an earlier request', () => {
  const REQUEST = {
    submission: {
      id: 31,
      sourceDocumentPath: 'communities/1/esign-requests/roof.pdf',
      fieldsSchema: SCHEMA,
      messageSubject: 'Roof proxy',
      messageBody: 'Please sign by Friday.',
      signingOrder: 'sequential',
      sendEmail: false,
      requireCode: true,
    },
    // Out of order on purpose: the people go in signing order.
    signers: [
      { id: 2, name: 'Bob Brown', email: 'bob@example.com', role: 'witness', sortOrder: 1 },
      { id: 1, name: 'Ann Alvarez', email: 'ann@example.com', role: 'owner', sortOrder: 0 },
    ],
    sourcePdfUrl: 'https://signed.example/roof.pdf',
  };

  it('opens on the people step with everything carried over, and waits for the data first', async () => {
    useEsignSubmissionMock.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    const { rerender } = render(<EsignBuilder communityId={1} mode="send" fromRequestId={31} />);
    expect(screen.getByRole('status', { name: 'Loading the earlier request' })).toBeDefined();
    expect(screen.queryByLabelText(/^Name \*/)).toBeNull();

    useEsignSubmissionMock.mockReturnValue({ data: REQUEST, isLoading: false, isError: false });
    rerender(<EsignBuilder communityId={1} mode="send" fromRequestId={31} />);

    expect(screen.getByRole('button', { name: 'Recipients' })).toHaveAttribute('aria-current', 'step');
    expect((screen.getAllByLabelText(/^Name \*/) as HTMLInputElement[]).map((i) => i.value)).toEqual([
      'Ann Alvarez',
      'Bob Brown',
    ]);
    expect((screen.getAllByLabelText(/^Email \*/) as HTMLInputElement[]).map((i) => i.value)).toEqual([
      'ann@example.com',
      'bob@example.com',
    ]);
    expect((screen.getAllByLabelText(/^Role \*/) as HTMLInputElement[]).map((i) => i.value)).toEqual([
      'owner',
      'witness',
    ]);
    expect(screen.getByLabelText('Order')).toHaveTextContent('One after another, in order');
    expect(screen.getByLabelText('Email subject')).toHaveValue('Roof proxy');
    expect(screen.getByLabelText('Message')).toHaveValue('Please sign by Friday.');
    expect(screen.getByLabelText(/Email each recipient their link/)).not.toBeChecked();
    expect(screen.getByLabelText(/Ask each signer for a code we email them/)).toBeChecked();
  });

  it('puts each field with the person who holds its role, and sends the request own document', async () => {
    const user = userEvent.setup();
    useEsignSubmissionMock.mockReturnValue({ data: REQUEST, isLoading: false, isError: false });
    render(<EsignBuilder communityId={1} mode="send" fromRequestId={31} />);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    const editor = editorProps();
    const ann = editor.signerRoles[0]!;
    const bob = editor.signerRoles[1]!;
    expect(editor.fields.find((f) => f.id === 'f-owner')!.signerRole).toBe(ann);
    expect(editor.fields.find((f) => f.id === 'f-witness')!.signerRole).toBe(bob);
    expect((fieldEditorSpy.mock.calls.at(-1)![0] as { pdfUrl: string }).pdfUrl).toBe(
      'https://signed.example/roof.pdf',
    );

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: /Send for Signing/ }));
    await waitFor(() => expect(createSubmissionMock).toHaveBeenCalled());
    const payload = createSubmissionMock.mock.calls[0]![0] as {
      document: { name: string; sourceDocumentPath: string };
      templateId?: number;
      requireCode: boolean;
      signers: Array<{ email: string; sortOrder: number }>;
    };
    expect(payload.document).toMatchObject({
      name: 'Roof proxy',
      sourceDocumentPath: 'communities/1/esign-requests/roof.pdf',
    });
    expect(payload.templateId).toBeUndefined();
    expect(payload.requireCode).toBe(true);
    expect(payload.signers.map((s) => [s.email, s.sortOrder])).toEqual([
      ['ann@example.com', 0],
      ['bob@example.com', 1],
    ]);
  });

  it('seeds once: what the sender types is not overwritten when the request is read again', async () => {
    const user = userEvent.setup();
    useEsignSubmissionMock.mockReturnValue({ data: REQUEST, isLoading: false, isError: false });
    const { rerender } = render(<EsignBuilder communityId={1} mode="send" fromRequestId={31} />);
    const name = screen.getAllByLabelText(/^Name \*/)[0]!;
    await user.clear(name);
    await user.type(name, 'Anne');

    useEsignSubmissionMock.mockReturnValue({
      data: { ...REQUEST, signers: [...REQUEST.signers] },
      isLoading: false,
      isError: false,
    });
    rerender(<EsignBuilder communityId={1} mode="send" fromRequestId={31} />);
    expect(screen.getAllByLabelText(/^Name \*/)[0]).toHaveValue('Anne');
  });

  it('does not warn about leaving until something is changed, and the code setting counts as a change', async () => {
    const user = userEvent.setup();
    const add = vi.spyOn(window, 'addEventListener');
    useEsignSubmissionMock.mockReturnValue({ data: REQUEST, isLoading: false, isError: false });
    render(<EsignBuilder communityId={1} mode="send" fromRequestId={31} />);
    expect(add.mock.calls.some(([type]) => type === 'beforeunload')).toBe(false);
    await user.click(screen.getByLabelText(/Ask each signer for a code we email them/));
    expect(add.mock.calls.some(([type]) => type === 'beforeunload')).toBe(true);
    add.mockRestore();
  });

  it.each([
    ['cannot be read', { data: undefined, isLoading: false, isError: true }, /couldn't load that request/],
    [
      'has no saved layout',
      { data: { ...REQUEST, submission: { ...REQUEST.submission, fieldsSchema: null } }, isLoading: false, isError: false },
      /no saved document layout/,
    ],
    [
      'has no saved document',
      { data: { ...REQUEST, submission: { ...REQUEST.submission, sourceDocumentPath: null } }, isLoading: false, isError: false },
      /no saved document layout/,
    ],
  ])('says so and starts from the first step when the request %s', (_name, query, message) => {
    useEsignSubmissionMock.mockReturnValue(query);
    render(<EsignBuilder communityId={1} mode="send" fromRequestId={31} />);
    expect(screen.getByRole('alert').textContent).toMatch(message);
    expect(screen.getByRole('button', { name: 'Document' })).toHaveAttribute('aria-current', 'step');
    expect(document.querySelector('input[type="file"]')).not.toBeNull();
  });

  it('reads no earlier request when there is no id, or when building a template', () => {
    render(<EsignBuilder communityId={1} mode="send" />);
    expect(useEsignSubmissionMock).toHaveBeenLastCalledWith(1, null);
    useEsignSubmissionMock.mockClear();
    render(<EsignBuilder communityId={1} mode="template" fromRequestId={31} />);
    expect(useEsignSubmissionMock).toHaveBeenLastCalledWith(1, null);
  });
});

describe('EsignBuilder — starting a send from a template', () => {
  const LISTED = [
    { ...TEMPLATE, status: 'active' },
    { ...TEMPLATE, id: 6, name: 'Retired form', status: 'archived' },
    { ...TEMPLATE, id: 7, name: 'No file yet', status: 'active', sourceDocumentPath: null },
    { ...TEMPLATE, id: 8, name: 'No layout yet', status: 'active', fieldsSchema: null },
  ];
  beforeEach(() => {
    useEsignTemplatesMock.mockReturnValue({ data: LISTED, isLoading: false, isError: false, refetch: vi.fn() });
    // The template is read only once one is chosen.
    useEsignTemplateMock.mockImplementation((_c: number, id: number | null) =>
      id === 5 ? { data: TEMPLATE, isLoading: false } : { data: undefined, isLoading: false },
    );
    useEsignTemplatePdfUrlMock.mockImplementation(({ enabled }: { enabled: boolean }) =>
      enabled ? { data: PDF } : { data: undefined },
    );
  });
  const PDF = { pdfUrl: 'https://signed.example/proxy.pdf' };

  async function choose(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('tab', { name: 'Start from a template' }));
    await user.click(screen.getByRole('button', { name: 'Limited proxy' }));
  }

  it('offers the templates that can be sent, on the first step', async () => {
    const user = userEvent.setup();
    render(<EsignBuilder communityId={1} mode="send" />);
    await user.click(screen.getByRole('tab', { name: 'Start from a template' }));

    expect(screen.getByRole('button', { name: 'Limited proxy' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Retired form' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'No file yet' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'No layout yet' })).toBeNull();
  });

  it('fills in the document and fields, opens on the people, and sends as that template', async () => {
    const user = userEvent.setup();
    render(<EsignBuilder communityId={1} mode="send" />);
    await choose(user);

    expect(screen.getByRole('button', { name: 'Recipients' })).toHaveAttribute('aria-current', 'step');
    const names = screen.getAllByLabelText(/^Name \*/);
    const emails = screen.getAllByLabelText(/^Email \*/);
    await user.type(names[0]!, 'Ann Alvarez');
    await user.type(emails[0]!, 'ann@example.com');
    await user.type(names[1]!, 'Bob Brown');
    await user.type(emails[1]!, 'bob@example.com');
    await sendIt(user);

    await waitFor(() => expect(createSubmissionMock).toHaveBeenCalled());
    expect(createSubmissionMock.mock.calls[0]![0]).toMatchObject({ templateId: 5 });
  });

  it('can be chosen again after the document is changed, keeping the people already typed', async () => {
    const user = userEvent.setup();
    render(<EsignBuilder communityId={1} mode="send" />);
    await choose(user);
    for (const [i, who] of ['Ann Alvarez', 'Bob Brown'].entries()) {
      await user.type(screen.getAllByLabelText(/^Name \*/)[i]!, who);
      await user.type(screen.getAllByLabelText(/^Email \*/)[i]!, `p${i}@example.com`);
    }

    await user.click(screen.getByRole('button', { name: 'Document' }));
    await user.click(screen.getByRole('button', { name: 'Change' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Change Document' }));
    await choose(user);

    expect(screen.getByRole('button', { name: 'Recipients' })).toHaveAttribute('aria-current', 'step');
    expect(screen.getAllByLabelText(/^Name \*/)[0]).toHaveValue('Ann Alvarez');
    await user.click(screen.getByRole('button', { name: 'Place fields' }));
    expect(editorProps().fields).toHaveLength(2);
    expect((fieldEditorSpy.mock.calls.at(-1)![0] as { pdfUrl: string | null }).pdfUrl).toBe(PDF.pdfUrl);
  });

  it('says so when the chosen template cannot be opened, and tries again', async () => {
    const refetch = vi.fn();
    useEsignTemplateMock.mockImplementation((_c: number, id: number | null) =>
      id === 5 ? { data: undefined, isLoading: false, isError: true, refetch } : { data: undefined, isLoading: false },
    );
    const user = userEvent.setup();
    render(<EsignBuilder communityId={1} mode="send" />);
    await choose(user);

    expect(screen.getByRole('alert')).toHaveTextContent("We couldn't open that template");
    await user.click(screen.getByRole('button', { name: /Try again/i }));
    expect(refetch).toHaveBeenCalled();
  });

  it('does not replace a file chosen while the picked template was still on its way', async () => {
    let arrived = false;
    useEsignTemplateMock.mockImplementation((_c: number, id: number | null) =>
      id === 5 && arrived ? { data: TEMPLATE, isLoading: false } : { data: undefined, isLoading: id === 5 },
    );
    const user = userEvent.setup();
    const view = render(<EsignBuilder communityId={1} mode="send" />);
    await choose(user);
    await user.click(screen.getByRole('tab', { name: 'Upload a PDF' }));
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['%PDF-'], 'mine.pdf', { type: 'application/pdf' });
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new ArrayBuffer(8) });
    await user.upload(input, file);
    expect(await screen.findByText('mine.pdf')).toBeDefined();

    arrived = true;
    view.rerender(<EsignBuilder communityId={1} mode="send" />);

    expect(screen.getByText('mine.pdf')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Document' })).toHaveAttribute('aria-current', 'step');
  });

  async function typePeopleThenChangeDocument(user: ReturnType<typeof userEvent.setup>) {
    await choose(user);
    // Roles the template does not have, as after sending from an upload.
    for (const [i, who] of ['Ann Alvarez', 'Bob Brown'].entries()) {
      await user.type(screen.getAllByLabelText(/^Name \*/)[i]!, who);
      const role = screen.getAllByLabelText(/^Role \*/)[i]!;
      await user.clear(role);
      await user.type(role, `signer_${i + 2}`);
    }
    await user.click(screen.getByRole('button', { name: 'Document' }));
    await user.click(screen.getByRole('button', { name: 'Change' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Change Document' }));
    await choose(user);
    return screen.findByRole('alertdialog');
  }

  it('asks before a template removes people whose roles it does not have', async () => {
    const user = userEvent.setup();
    render(<EsignBuilder communityId={1} mode="send" />);
    const dialog = await typePeopleThenChangeDocument(user);

    expect(dialog).toHaveTextContent('Ann Alvarez, Bob Brown');
    await user.click(within(dialog).getByRole('button', { name: 'Go Back' }));
    expect(screen.getByRole('button', { name: 'Document' })).toHaveAttribute('aria-current', 'step');
    await choose(user);
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Use Template' }));
    expect(screen.getByRole('button', { name: 'Recipients' })).toHaveAttribute('aria-current', 'step');
    expect(screen.queryByDisplayValue('Ann Alvarez')).toBeNull();
  });

  it('reads a template again when it is picked again after failing', async () => {
    const refetch = vi.fn();
    useEsignTemplateMock.mockImplementation((_c: number, id: number | null) =>
      id === 5 ? { data: undefined, isLoading: false, isError: true, refetch } : { data: undefined, isLoading: false },
    );
    const user = userEvent.setup();
    render(<EsignBuilder communityId={1} mode="send" />);
    await choose(user);
    expect(refetch).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Limited proxy' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('sets a template aside as soon as a file starts being checked, and holds templates meanwhile', async () => {
    let arrived = false;
    useEsignTemplateMock.mockImplementation((_c: number, id: number | null) =>
      id === 5 && arrived ? { data: TEMPLATE, isLoading: false } : { data: undefined, isLoading: id === 5 },
    );
    let checked: (v: unknown) => void = () => {};
    checkPdfBytesMock.mockReturnValue(new Promise((resolve) => (checked = resolve)));
    const user = userEvent.setup();
    const view = render(<EsignBuilder communityId={1} mode="send" />);
    await choose(user);
    await user.click(screen.getByRole('tab', { name: 'Upload a PDF' }));
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['%PDF-'], 'mine.pdf', { type: 'application/pdf' });
    Object.defineProperty(file, 'arrayBuffer', { value: async () => new ArrayBuffer(8) });
    await user.upload(input, file);

    arrived = true;
    view.rerender(<EsignBuilder communityId={1} mode="send" />);
    expect(screen.getByRole('button', { name: 'Document' })).toHaveAttribute('aria-current', 'step');
    await user.click(screen.getByRole('tab', { name: 'Start from a template' }));
    expect(screen.getByRole('button', { name: 'Limited proxy' })).toBeDisabled();

    await act(async () => checked({ pageCount: 2 }));
    expect(await screen.findByText('mine.pdf')).toBeDefined();
  });

  it('calls a template seeded under StrictMode untouched', async () => {
    useEsignTemplatePdfUrlMock.mockReturnValue({ data: PDF });
    const user = userEvent.setup();
    render(<EsignBuilder communityId={1} mode="send" templateId={5} />, { reactStrictMode: true });
    await user.click(screen.getByRole('link', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('is not offered while making a template', () => {
    render(<EsignBuilder communityId={1} mode="template" />);
    expect(screen.queryByRole('tab', { name: 'Start from a template' })).toBeNull();
  });
});

describe('EsignBuilder — editing a template that has not been read', () => {
  it.each([
    ['is still loading', { data: undefined, isLoading: true }],
    ['could not be read', { data: undefined, isLoading: false, isError: true, refetch: vi.fn() }],
  ])('offers no other document while it %s, so saving cannot wipe what it holds', (_name, query) => {
    useEsignTemplateMock.mockReturnValue(query);
    render(<EsignBuilder communityId={1} mode="template" templateId={5} isEdit />);

    expect(screen.queryByRole('button', { name: 'Select PDF' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Upload a PDF' })).toBeNull();
    if ('isError' in query) {
      expect(screen.getByRole('alert')).toHaveTextContent("We couldn't open that template");
      fireEvent.click(screen.getByRole('button', { name: /Try again/i }));
      expect(query.refetch).toHaveBeenCalled();
    } else {
      expect(screen.getByRole('status', { name: 'Loading the template' })).toBeDefined();
    }
  });
});
