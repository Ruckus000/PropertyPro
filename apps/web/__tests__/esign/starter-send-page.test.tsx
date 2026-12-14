/**
 * The starter form screens: the list on the Templates tab, and the page that
 * sends one form to one resident.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render as rtlRender, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { ApiRequestError } from '@/lib/api/request-json';
import type { StarterFormSummary } from '@/lib/services/esign/starter-render';
import { STARTER_TERMS, STARTER_TERMS_VERSION } from '@/lib/esign/starters/terms';

const mocks = vi.hoisted(() => ({
  requestJson: vi.fn(),
  push: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
  templates: { data: [] as unknown[], isLoading: false, error: null as Error | null, refetch: vi.fn() },
}));

vi.mock('@/lib/api/request-json', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/request-json')>()),
  requestJson: (...args: unknown[]) => mocks.requestJson(...args),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock('sonner', () => ({ toast: mocks.toast }));
vi.mock('@/components/pdf/pdf-viewer', () => ({
  PdfViewer: (props: { pdfData?: Uint8Array }) => <div data-testid="pdf-viewer" data-bytes={props.pdfData?.length ?? 0} />,
}));
vi.mock('@/hooks/use-esign-templates', () => ({ useEsignTemplates: () => mocks.templates }));

import { StarterSendPage } from '@/components/esign/starter/starter-send-page';
import { TemplatesView } from '@/components/esign/templates-view';

function render(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return rtlRender(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const RULES: StarterFormSummary = {
  key: 'rules-receipt',
  code: 'RR-1',
  name: "Receipt for the association's rules",
  summary: 'The resident confirms they got a copy of the documents you list.',
  homeLabel: 'Unit',
  details: [
    {
      key: 'documents',
      label: 'Documents given',
      kind: 'list',
      maxRows: 3,
      columns: [
        { key: 'name', label: 'Document', max: 60 },
        { key: 'edition', label: 'Edition or date', max: 30, optional: true },
      ],
      defaultValue: JSON.stringify([['Declaration', ''], ['Bylaws', '']]),
    },
    { key: 'givenBy', label: 'Given by', kind: 'text', max: 40, optional: true },
    { key: 'dateGiven', label: 'Date given', kind: 'date' },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.templates = { data: [], isLoading: false, error: null, refetch: vi.fn() };
});

describe('the Templates tab', () => {
  it('lists the starter forms this community can send, each opening its own page, as starting points', () => {
    render(
      <TemplatesView
        communityId={3}
        starterForms={[
          { key: 'rules-receipt', name: RULES.name, summary: RULES.summary },
          { key: 'pet-registration', name: 'Pet registration', summary: 'Pet facts.' },
        ]}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Starter forms' })).toBeDefined();
    expect(screen.getByRole('link', { name: RULES.name })).toHaveAttribute(
      'href',
      '/esign/templates/starter/rules-receipt?communityId=3',
    );
    expect(screen.queryByText('Draft')).toBeNull();
    expect(screen.getByText(/general starting points, not legal advice/)).toBeDefined();
  });

  it('shows no starter section when the community can send none', () => {
    render(<TemplatesView communityId={3} starterForms={[]} />);
    expect(screen.queryByRole('heading', { name: 'Starter forms' })).toBeNull();
  });
});

describe('sending a starter form', () => {
  it('starts from the default list, and names every empty field before asking the server', async () => {
    const user = userEvent.setup();
    render(<StarterSendPage communityId={3} form={RULES} initial={null} />);
    expect(screen.getByLabelText('Row 1, Document')).toHaveValue('Declaration');
    expect(screen.getByLabelText('Row 2, Document')).toHaveValue('Bylaws');

    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByText("Enter the resident's name.")).toBeDefined();
    expect(screen.getByText("Enter the resident's email address.")).toBeDefined();
    expect(screen.getByText('Enter the unit.')).toBeDefined();
    expect(screen.getByText('Enter date given.')).toBeDefined();
    expect(screen.getByLabelText("Resident's name")).toHaveAttribute('aria-invalid', 'true');
    // Nothing to agree to until the form can be sent.
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(mocks.requestJson).not.toHaveBeenCalled();
  });

  async function fillIn(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText("Resident's name"), 'Maria Pena');
    await user.type(screen.getByLabelText("Resident's email"), 'maria@example.com');
    await user.type(screen.getByLabelText('Unit'), '304');
    await user.type(screen.getByLabelText('Date given'), '2026-12-05');
  }

  /** Send, then agree to the starter terms in the pop-up. */
  async function sendAndAgree(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await user.click(await screen.findByRole('button', { name: STARTER_TERMS.agree }));
  }

  it('asks the manager to accept the terms before sending, and Go Back sends nothing', async () => {
    const user = userEvent.setup();
    render(<StarterSendPage communityId={3} form={RULES} initial={null} />);
    await fillIn(user);
    await user.click(screen.getByRole('button', { name: 'Send' }));

    const dialog = await screen.findByRole('alertdialog', { name: STARTER_TERMS.title });
    expect(dialog).toHaveTextContent('not legal advice');
    expect(dialog).toHaveTextContent('PropertyPro is not liable');
    expect(mocks.requestJson).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Go Back' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(mocks.requestJson).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Resident's name")).toHaveValue('Maria Pena');
  });

  it('sends the starter, one resident, and opens the request', async () => {
    const user = userEvent.setup();
    mocks.requestJson.mockResolvedValueOnce({
      submission: { id: 41, sendEmail: true },
      signers: [],
      delivery: { requested: true, sent: 1, waiting: 0, failed: [] },
      replayed: false,
    });
    render(<StarterSendPage communityId={3} form={RULES} initial={null} />);
    await fillIn(user);
    await sendAndAgree(user);

    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith('/esign/submissions/41?communityId=3'));
    const [url, init] = mocks.requestJson.mock.calls[0]!;
    expect(url).toBe('/api/v1/esign/submissions');
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body).toMatchObject({
      communityId: 3,
      starter: { key: 'rules-receipt', termsAccepted: STARTER_TERMS_VERSION, unit: '304', details: { documents: JSON.stringify([['Declaration', ''], ['Bylaws', '']]), givenBy: '', dateGiven: '2026-12-05' } },
      signers: [{ email: 'maria@example.com', name: 'Maria Pena', role: 'resident', sortOrder: 0 }],
      sendEmail: true,
    });
    expect(typeof body.requestKey).toBe('string');
    // Open 14 days, as the builder's default.
    const days = (Date.parse(body.expiresAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(13.9);
    expect(days).toBeLessThanOrEqual(14);
  });

  it('drops a preview that comes back after the values changed', async () => {
    const user = userEvent.setup();
    let answer: (value: unknown) => void = () => {};
    mocks.requestJson.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    render(<StarterSendPage communityId={3} form={RULES} initial={null} />);
    await fillIn(user);
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    await user.type(screen.getByLabelText('Unit'), 'B');
    answer({ pdfBase64: btoa('%PDF-1.7 old'), fingerprint: '1273375E', title: 'x' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Preview' })).not.toBeDisabled());
    expect(screen.queryByTestId('pdf-viewer')).toBeNull();
  });

  it('says the resident is emailed a link', () => {
    render(<StarterSendPage communityId={3} form={RULES} initial={null} />);
    expect(screen.getByText(/We email the resident a link to sign/)).toBeDefined();
  });

  it("shows the server's refusal beside the field it names, and keeps what was typed", async () => {
    const user = userEvent.setup();
    mocks.requestJson.mockRejectedValueOnce(
      new ApiRequestError('The unit can be at most 24 characters.', {
        status: 400,
        details: { fields: [{ field: 'unit', message: 'The unit can be at most 24 characters.' }] },
      }),
    );
    render(<StarterSendPage communityId={3} form={RULES} initial={null} />);
    await fillIn(user);
    await sendAndAgree(user);
    await waitFor(() => expect(screen.getAllByText('The unit can be at most 24 characters.').length).toBeGreaterThan(0));
    expect(screen.getByLabelText('Unit')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText("Resident's name")).toHaveValue('Maria Pena');
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('asks for a reload when the server refuses the terms this page agreed to', async () => {
    const user = userEvent.setup();
    mocks.requestJson.mockRejectedValueOnce(
      new ApiRequestError('Invalid request body', {
        status: 400,
        code: 'VALIDATION_ERROR',
        details: { fields: [{ field: 'starter.termsAccepted', message: 'Agree to the starter form terms before sending.' }] },
      }),
    );
    render(<StarterSendPage communityId={3} form={RULES} initial={null} />);
    await fillIn(user);
    await sendAndAgree(user);
    await waitFor(() => expect(screen.getByText(/The terms for starter forms changed after this page opened/)).toBeDefined());
    expect(screen.queryByText('Invalid request body')).toBeNull();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('previews the form as Send would draw it, and clears the preview on any change', async () => {
    const user = userEvent.setup();
    mocks.requestJson.mockResolvedValueOnce({ pdfBase64: btoa('%PDF-1.7 test'), fingerprint: '1273375E', title: 'x' });
    render(<StarterSendPage communityId={3} form={RULES} initial={null} />);
    await fillIn(user);
    await user.click(screen.getByRole('button', { name: 'Preview' }));

    expect(await screen.findByTestId('pdf-viewer')).toHaveAttribute('data-bytes', String('%PDF-1.7 test'.length));
    expect(mocks.requestJson.mock.calls[0]![0]).toBe('/api/v1/esign/starters/rules-receipt/preview');
    await user.type(screen.getByLabelText('Unit'), 'B');
    expect(screen.queryByTestId('pdf-viewer')).toBeNull();
  });

  it('opens with the values a request was sent with, for Send Again', () => {
    render(
      <StarterSendPage
        communityId={3}
        form={RULES}
        initial={{ key: 'rules-receipt', signerName: 'Maria Pena', signerEmail: 'maria@example.com', unit: '304', details: { documents: JSON.stringify([['Bylaws', '2020'], ['Rules', '']]), givenBy: 'Office', dateGiven: '2026-12-01' } }}
      />,
    );
    expect(screen.getByLabelText("Resident's name")).toHaveValue('Maria Pena');
    expect(screen.getByLabelText('Unit')).toHaveValue('304');
    expect(screen.getByLabelText('Row 1, Document')).toHaveValue('Bylaws');
    expect(screen.getByLabelText('Row 1, Edition or date')).toHaveValue('2020');
    expect(screen.getByLabelText('Row 2, Document')).toHaveValue('Rules');
    expect(screen.getByLabelText(/Given by/)).toHaveValue('Office');
    expect(screen.getByLabelText('Date given')).toHaveValue('2026-12-01');
  });

  describe('the list of rows', () => {
    it('adds a row, stops at the most rows, and says how many are allowed', async () => {
      const user = userEvent.setup();
      render(<StarterSendPage communityId={3} form={RULES} initial={null} />);
      expect(screen.getByText('Up to 3 rows')).toBeDefined();
      const add = screen.getByRole('button', { name: 'Add row' });
      await user.click(add);
      expect(screen.getByLabelText('Row 3, Document')).toHaveValue('');
      expect(add).toBeDisabled();
    });

    it('removes a row, and clears the last one instead of removing it', async () => {
      const user = userEvent.setup();
      render(<StarterSendPage communityId={3} form={RULES} initial={null} />);
      await user.click(screen.getByRole('button', { name: 'Remove row 1' }));
      expect(screen.queryByLabelText('Row 2, Document')).toBeNull();
      expect(screen.getByLabelText('Row 1, Document')).toHaveValue('Bylaws');
      await user.click(screen.getByRole('button', { name: 'Remove row 1' }));
      expect(screen.getByLabelText('Row 1, Document')).toHaveValue('');
      expect(screen.getByRole('button', { name: 'Remove row 1' })).toBeDisabled();
    });

    it('sends what is typed in a row as a JSON string of rows, in the preview and the send', async () => {
      const user = userEvent.setup();
      mocks.requestJson.mockResolvedValueOnce({ pdfBase64: btoa('%PDF-1.7 test'), fingerprint: '1273375E', title: 'x' });
      render(<StarterSendPage communityId={3} form={RULES} initial={null} />);
      await user.type(screen.getByLabelText("Resident's name"), 'Maria Pena');
      await user.type(screen.getByLabelText('Unit'), '304');
      await user.type(screen.getByLabelText('Date given'), '2026-12-05');
      await user.type(screen.getByLabelText('Row 2, Edition or date'), '2019');
      await user.click(screen.getByRole('button', { name: 'Preview' }));
      await screen.findByTestId('pdf-viewer');
      const body = JSON.parse((mocks.requestJson.mock.calls[0]![1] as RequestInit).body as string);
      expect(typeof body.details.documents).toBe('string');
      expect(JSON.parse(body.details.documents)).toEqual([['Declaration', ''], ['Bylaws', '2019']]);
    });

    it('names a row that is missing a required cell before asking the server', async () => {
      const user = userEvent.setup();
      render(<StarterSendPage communityId={3} form={RULES} initial={null} />);
      await user.type(screen.getByLabelText('Row 2, Edition or date'), '2019');
      await user.clear(screen.getByLabelText('Row 2, Document'));
      await user.click(screen.getByRole('button', { name: 'Send' }));
      expect(screen.getByText('Row 2: enter the document.')).toBeDefined();
      expect(mocks.requestJson).not.toHaveBeenCalled();
    });
  });

  it('labels an optional detail optional and sends without it', async () => {
    const user = userEvent.setup();
    mocks.requestJson.mockResolvedValueOnce({
      submission: { id: 42, sendEmail: false },
      signers: [],
      delivery: { requested: false, sent: 0, waiting: 0, failed: [] },
      replayed: false,
    });
    render(<StarterSendPage communityId={3} form={RULES} initial={null} />);
    expect(screen.getByText('(optional)', { selector: 'span' })).toBeDefined();
    await user.type(screen.getByLabelText("Resident's name"), 'Maria Pena');
    await user.type(screen.getByLabelText("Resident's email"), 'maria@example.com');
    await user.type(screen.getByLabelText('Unit'), '304');
    await user.type(screen.getByLabelText('Date given'), '2026-12-05');
    await sendAndAgree(user);
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith('/esign/submissions/42?communityId=3'));
    const body = JSON.parse((mocks.requestJson.mock.calls[0]![1] as RequestInit).body as string);
    expect(body.starter.details.givenBy).toBe('');
  });

  it("shows the server's refusal of a list under it as an alert", async () => {
    const user = userEvent.setup();
    mocks.requestJson.mockRejectedValueOnce(
      new ApiRequestError('Row 1: the document can be at most 60 characters.', {
        status: 400,
        details: { fields: [{ field: 'documents', message: 'Row 1: the document can be at most 60 characters.' }] },
      }),
    );
    render(<StarterSendPage communityId={3} form={RULES} initial={null} />);
    await fillIn(user);
    await sendAndAgree(user);
    expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getAllByText('Row 1: the document can be at most 60 characters.').length).toBeGreaterThan(0));
  });
});
