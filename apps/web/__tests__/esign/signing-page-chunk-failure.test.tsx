/**
 * The signature dialog is fetched apart from the signing page. When that fetch
 * fails (a phone that lost its signal), the signer must be told, not thrown
 * onto the app's error page.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }));
vi.mock('next/navigation', () => ({
  useParams: () => ({ submissionExternalId: 'sub-1', slug: 'abc' }),
}));
vi.unmock('@/components/pdf/pdf-viewer');
vi.mock('@/components/esign/signature-capture', () => {
  throw new Error('Loading chunk failed');
});

import { __setPdfJsRuntimeImportForTests, type PdfJsModule } from '../../src/lib/pdfjs/browser';
import SigningPage from '../../src/app/sign/[submissionExternalId]/[slug]/page';

const CONTEXT = {
  signer: { id: 1, externalId: 's1', email: 'ana@example.com', name: 'Ana Ruiz', role: 'owner', status: 'pending' },
  submission: { externalId: 'sub-1', status: 'pending', effectiveStatus: 'pending', messageSubject: null, messageBody: null, expiresAt: null },
  template: { name: 'Lease', description: null },
  fields: [{ id: 'sig', type: 'signature', signerRole: 'owner', label: 'Owner Signature', page: 0, x: 10, y: 10, width: 30, height: 5, required: true }],
  isWaiting: false,
  waitingFor: null,
  pdfUrl: 'https://x/y.pdf',
  community: { name: 'Sunset Condos', timeZone: 'America/New_York' },
  sender: { name: 'Pat Manager', email: null, isRequester: true },
  documentName: 'Lease Addendum',
  copy: { state: 'none', until: null, emailed: false, willEmail: true },
};

describe('when the signature dialog cannot be fetched', () => {
  it('says so and offers to reload, and can be closed', async () => {
    const page = {
      getViewport: () => ({ width: 612, height: 792 }),
      render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
    };
    const doc = { numPages: 1, getPage: async () => page, destroy: async () => undefined };
    __setPdfJsRuntimeImportForTests(async () =>
      ({ GlobalWorkerOptions: { workerSrc: '' }, getDocument: () => ({ promise: Promise.resolve(doc) }) }) as unknown as PdfJsModule,
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: CONTEXT }), { headers: { 'content-type': 'application/json' } })));
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SigningPage />
      </QueryClientProvider>,
    );

    await user.click(await screen.findByRole('button', { name: /Owner Signature/ }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent("We couldn't open the signature box");
    expect(screen.getByRole('button', { name: 'Reload page' })).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Close this box' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    __setPdfJsRuntimeImportForTests(null);
  });
});
