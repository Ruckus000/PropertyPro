/**
 * Unit tests for TemplateDetailClient (B5 batch 4C drain).
 *
 * The direct `fetch` for the presigned PDF URL moved into the
 * `useEsignTemplatePdfUrl` hook. These tests mock that hook (and the
 * template-data / mutation hooks) and assert the component renders the
 * loading / error / success / no-document branches off the hook state,
 * and that Retry calls the hook's `refetch`.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';

// next/dynamic → resolve the importer eagerly so PdfViewer renders inline.
vi.mock('next/dynamic', () => ({
  __esModule: true,
  default: () => {
    function MockPdfViewer({
      pdfUrl,
      fitToWidth,
      children,
    }: {
      pdfUrl: string;
      fitToWidth?: boolean;
      children?: ReactNode;
    }) {
      return (
        <div data-testid="pdf-viewer" data-pdf-url={pdfUrl} data-fit-to-width={String(Boolean(fitToWidth))}>
          {children}
        </div>
      );
    }
    return MockPdfViewer;
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('@/components/esign/field-overlay', () => ({
  FieldOverlay: () => <div data-testid="field-overlay" />,
}));

const useEsignTemplateMock = vi.fn();
const useArchiveMock = vi.fn();
const useCloneMock = vi.fn();
const useRestoreMock = vi.fn();
vi.mock('@/hooks/use-esign-templates', () => ({
  useRestoreEsignTemplate: (...a: unknown[]) => useRestoreMock(...a),
  useEsignTemplate: (...a: unknown[]) => useEsignTemplateMock(...a),
  useArchiveEsignTemplate: (...a: unknown[]) => useArchiveMock(...a),
  useCloneEsignTemplate: (...a: unknown[]) => useCloneMock(...a),
}));

const usePdfMock = vi.fn();
vi.mock('@/hooks/use-esign-template-pdf', () => ({
  useEsignTemplatePdfUrl: (...a: unknown[]) => usePdfMock(...a),
}));

import { TemplateDetailClient, TemplateDetailInvalid } from '../../src/app/(authenticated)/esign/templates/[id]/template-detail-client';

function baseTemplate(overrides: Record<string, unknown> = {}) {
  return {
    id: 5,
    name: 'Proxy Form',
    description: 'A proxy template',
    status: 'active',
    templateType: 'proxy',
    sourceDocumentPath: 'communities/1/esign/proxy.pdf',
    fieldsSchema: { fields: [], signerRoles: [] },
    createdAt: '2026-01-15T00:00:00Z',
    ...overrides,
  };
}

function setPdf(state: Record<string, unknown>) {
  usePdfMock.mockReturnValue({
    data: undefined,
    isError: false,
    isLoading: false,
    isFetching: false,
    refetch: vi.fn(),
    ...state,
  });
}

describe('TemplateDetailClient', () => {
  beforeEach(() => {
    useEsignTemplateMock.mockReset();
    useArchiveMock.mockReset();
    useCloneMock.mockReset();
    useRestoreMock.mockReset();
    usePdfMock.mockReset();
    useRestoreMock.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
    useArchiveMock.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
    useCloneMock.mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
      error: null,
    });
    useEsignTemplateMock.mockReturnValue({
      data: baseTemplate(),
      isLoading: false,
      error: null,
    });
  });

  it('renders the loading PDF state while the hook is loading', () => {
    setPdf({ isLoading: true });
    render(<TemplateDetailClient communityId={1} templateId={5} />);
    expect(screen.getByTestId('pdf-preview-loading')).toBeDefined();
    expect(screen.getByRole('status', { name: 'Loading PDF preview' })).toBeDefined();
  });

  it('renders the loading PDF state while the hook is refetching', () => {
    setPdf({ isFetching: true });
    render(<TemplateDetailClient communityId={1} templateId={5} />);
    expect(screen.getByTestId('pdf-preview-loading')).toBeDefined();
    expect(screen.getByRole('status', { name: 'Loading PDF preview' })).toBeDefined();
  });

  it('renders the exact error fallback literal and Retry triggers refetch', () => {
    const refetch = vi.fn();
    setPdf({ isError: true, refetch });
    render(<TemplateDetailClient communityId={1} templateId={5} />);

    expect(
      screen.getByText("We couldn't load the PDF preview. Please try again."),
    ).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('renders the error fallback when the hook returns no url (settled, no data)', () => {
    setPdf({ data: undefined, isError: false });
    render(<TemplateDetailClient communityId={1} templateId={5} />);
    expect(
      screen.getByText("We couldn't load the PDF preview. Please try again."),
    ).toBeDefined();
  });

  it('scales the page down to its frame on a phone, instead of letting it escape both sides', () => {
    setPdf({ data: { pdfUrl: 'https://signed.example/proxy.pdf' } });
    render(<TemplateDetailClient communityId={1} templateId={5} />);
    expect(screen.getByTestId('pdf-viewer')).toHaveAttribute('data-fit-to-width', 'true');
  });

  it('renders the PdfViewer on success', () => {
    setPdf({ data: { pdfUrl: 'https://signed.example/proxy.pdf' } });
    render(<TemplateDetailClient communityId={1} templateId={5} />);
    const viewer = screen.getByTestId('pdf-viewer');
    expect(viewer).toBeDefined();
    expect(viewer.getAttribute('data-pdf-url')).toBe(
      'https://signed.example/proxy.pdf',
    );
  });

  // -------------------------------------------------------------------
  // Header actions. Both of these links pointed at
  // `/esign/templates/new?communityId=…` — the blank builder, with no
  // template id — and nothing asserted either, so the two verbs a manager
  // reaches for silently did nothing useful.
  // -------------------------------------------------------------------

  it('sends for signing through the submissions form, with the template preselected', () => {
    setPdf({ data: { pdfUrl: 'https://signed.example/proxy.pdf' } });
    render(<TemplateDetailClient communityId={1} templateId={5} />);

    expect(
      screen.getByRole('link', { name: /Send for Signing/i }).getAttribute('href'),
    ).toBe('/esign/submissions/new?communityId=1&templateId=5');
  });

  it('offers no Send link when the template has no source PDF', () => {
    useEsignTemplateMock.mockReturnValue({
      data: baseTemplate({ sourceDocumentPath: null }),
      isLoading: false,
      error: null,
    });
    setPdf({});
    render(<TemplateDetailClient communityId={1} templateId={5} />);

    expect(screen.queryByRole('link', { name: /Send for Signing/i })).toBeNull();
  });

  it('sends Edit Fields to the builder seeded from THIS template', () => {
    // The link was removed in #1020 because the only destination that existed
    // was the blank new-template builder. It is back now that the stepped
    // builder can be seeded — and it must never point at `/templates/new`,
    // which would silently discard the layout it claims to edit.
    setPdf({ data: { pdfUrl: 'https://signed.example/proxy.pdf' } });
    render(<TemplateDetailClient communityId={1} templateId={5} />);

    const href = screen
      .getByRole('link', { name: /Edit Fields/i })
      .getAttribute('href');

    expect(href).toBe('/esign/templates/5/edit?communityId=1');
    expect(href).not.toContain('/esign/templates/new');
  });

  it('offers no Edit Fields link when the template has no PDF to place fields on', () => {
    useEsignTemplateMock.mockReturnValue({
      data: baseTemplate({ sourceDocumentPath: null }),
      isLoading: false,
      error: null,
    });
    setPdf({});
    render(<TemplateDetailClient communityId={1} templateId={5} />);

    expect(screen.queryByRole('link', { name: /Edit Fields/i })).toBeNull();
  });

  it('renders the "no PDF document uploaded" branch when sourceDocumentPath is null', () => {
    useEsignTemplateMock.mockReturnValue({
      data: baseTemplate({ sourceDocumentPath: null }),
      isLoading: false,
      error: null,
    });
    setPdf({});
    render(<TemplateDetailClient communityId={1} templateId={5} />);
    expect(
      screen.getByText('No PDF document uploaded for this template.'),
    ).toBeDefined();
  });

  // -------------------------------------------------------------------
  // Page frame
  // -------------------------------------------------------------------

  it('titles the page with the template name, one h1, and shows the status word', () => {
    setPdf({ data: { pdfUrl: 'https://signed.example/proxy.pdf' } });
    render(<TemplateDetailClient communityId={1} templateId={5} />);

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Proxy Form' })).toBeDefined();
    expect(screen.getByText('Active')).toBeDefined();
  });

  it('makes Send for Signing the only filled action', () => {
    setPdf({ data: { pdfUrl: 'https://signed.example/proxy.pdf' } });
    render(<TemplateDetailClient communityId={1} templateId={5} />);

    const filled = (el: HTMLElement) => el.className.includes('bg-interactive');
    expect(filled(screen.getByRole('link', { name: /Send for Signing/i }))).toBe(true);
    expect(filled(screen.getByRole('link', { name: /Edit Fields/i }))).toBe(false);
    expect(filled(screen.getByRole('button', { name: 'More actions' }))).toBe(false);
    // Clone and Archive live in the menu, not the header row.
    expect(screen.queryByRole('button', { name: /^Clone/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Archive/ })).toBeNull();
  });

  it('opens Clone and Archive from the More actions menu', () => {
    setPdf({ data: { pdfUrl: 'https://signed.example/proxy.pdf' } });
    render(<TemplateDetailClient communityId={1} templateId={5} />);

    fireEvent.keyDown(screen.getByRole('button', { name: 'More actions' }), { key: 'Enter' });
    expect(screen.getByRole('menuitem', { name: 'Archive' })).toBeDefined();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Clone' }));
    expect(screen.getByRole('heading', { name: 'Clone Template' })).toBeDefined();
  });

  it('opens Clone as a dialog with focus in the name field, and Escape returns focus to More', async () => {
    setPdf({ data: { pdfUrl: 'https://signed.example/proxy.pdf' } });
    render(<TemplateDetailClient communityId={1} templateId={5} />);

    const more = screen.getByRole('button', { name: 'More actions' });
    fireEvent.keyDown(more, { key: 'Enter' });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Clone' }));

    expect(screen.getByRole('dialog')).toBeDefined();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Template name')));

    fireEvent.keyDown(screen.getByLabelText('Template name'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(more));
  });

  it('keeps the page header while the template loads', () => {
    useEsignTemplateMock.mockReturnValue({ data: undefined, isLoading: true, error: null });
    setPdf({});
    render(<TemplateDetailClient communityId={1} templateId={5} />);

    expect(screen.getByRole('heading', { level: 1 })).toBeDefined();
    expect(screen.getByRole('status', { name: 'Loading template' })).toBeDefined();
  });

  it('keeps the page header when the template cannot be loaded', () => {
    useEsignTemplateMock.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new Error('Boom'),
    });
    setPdf({});
    render(<TemplateDetailClient communityId={1} templateId={5} />);

    expect(screen.getByRole('heading', { level: 1 })).toBeDefined();
    expect(screen.getByRole('alert').textContent).toContain('Boom');
    expect(screen.getByRole('link', { name: 'Back to Templates' })).toBeDefined();
  });

  it('keeps the page header for an invalid id', () => {
    render(<TemplateDetailInvalid />);
    expect(screen.getByRole('heading', { level: 1, name: 'Template Detail' })).toBeDefined();
    expect(
      screen.getByText('Invalid template ID or missing community context.'),
    ).toBeDefined();
  });
});

describe('TemplateDetailClient — archived templates', () => {
  beforeEach(() => {
    useEsignTemplateMock.mockReset();
    useArchiveMock.mockReset();
    useCloneMock.mockReset();
    useRestoreMock.mockReset();
    usePdfMock.mockReset();
    useCloneMock.mockReturnValue({ mutateAsync: vi.fn(), isPending: false, error: null });
    useRestoreMock.mockReturnValue({ mutateAsync: vi.fn().mockResolvedValue({}), isPending: false });
    useArchiveMock.mockReturnValue({ mutateAsync: vi.fn().mockResolvedValue({}), isPending: false });
    setPdf({ data: { pdfUrl: 'https://signed.example/proxy.pdf' } });
  });

  it('offers no Send and no Edit on an archived template, but a way back', () => {
    useEsignTemplateMock.mockReturnValue({
      data: baseTemplate({ status: 'archived' }),
      isLoading: false,
      error: null,
    });
    render(<TemplateDetailClient communityId={1} templateId={5} />);

    expect(screen.queryByRole('link', { name: /Send for Signing/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /Edit Fields/i })).toBeNull();
    expect(screen.getByRole('button', { name: 'Restore' })).toBeDefined();
  });

  it('restores an archived template', async () => {
    const mutateAsync = vi.fn().mockResolvedValue({});
    useRestoreMock.mockReturnValue({ mutateAsync, isPending: false });
    useEsignTemplateMock.mockReturnValue({
      data: baseTemplate({ status: 'archived' }),
      isLoading: false,
      error: null,
    });
    render(<TemplateDetailClient communityId={1} templateId={5} />);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Restore' }));

    expect(mutateAsync).toHaveBeenCalledWith(5);
  });

  it('asks in a dialog before archiving, and archives only when told to', async () => {
    const mutateAsync = vi.fn().mockResolvedValue({});
    useArchiveMock.mockReturnValue({ mutateAsync, isPending: false });
    useEsignTemplateMock.mockReturnValue({ data: baseTemplate(), isLoading: false, error: null });
    const confirmSpy = vi.spyOn(window, 'confirm');
    render(<TemplateDetailClient communityId={1} templateId={5} />);
    const user = userEvent.setup();

    fireEvent.keyDown(screen.getByRole('button', { name: 'More actions' }), { key: 'Enter' });
    await user.click(screen.getByRole('menuitem', { name: 'Archive' }));

    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Archive this template?')).toBeDefined();
    expect(mutateAsync).not.toHaveBeenCalled();
    // The browser's own confirm box is gone.
    expect(confirmSpy).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledWith(5));
  });
});
