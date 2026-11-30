import { render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }));
vi.unmock('@/components/pdf/pdf-viewer');

import { __setPdfJsRuntimeImportForTests, type PdfJsModule } from '../../src/lib/pdfjs/browser';
import { PdfViewer } from '../../src/components/pdf/pdf-viewer';

function stubPdfJs() {
  const page = {
    getViewport: ({ scale }: { scale: number }) => ({ width: 612 * scale, height: 792 * scale }),
    render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
  };
  const doc = { numPages: 1, getPage: async () => page, destroy: vi.fn(async () => undefined) };
  const getDocument = vi.fn(() => ({ promise: Promise.resolve(doc) }));
  __setPdfJsRuntimeImportForTests(
    vi.fn().mockResolvedValue({ GlobalWorkerOptions: { workerSrc: '' }, getDocument } as unknown as PdfJsModule),
  );
  return { getDocument, doc };
}

describe('PdfViewer onDocumentLoad identity', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    __setPdfJsRuntimeImportForTests(null);
  });

  it('does not reload the document when the parent passes a new onDocumentLoad function', async () => {
    const { getDocument, doc } = stubPdfJs();
    const first = vi.fn();
    const view = render(
      <PdfViewer pdfUrl="https://x/y.pdf" currentPage={0} onPageChange={vi.fn()} onDocumentLoad={first} />,
    );
    await waitFor(() => expect(first).toHaveBeenCalledTimes(1));

    const second = vi.fn();
    view.rerender(
      <PdfViewer pdfUrl="https://x/y.pdf" currentPage={0} onPageChange={vi.fn()} onDocumentLoad={second} />,
    );
    view.rerender(
      <PdfViewer pdfUrl="https://x/y.pdf" currentPage={0} onPageChange={vi.fn()} onDocumentLoad={() => undefined} />,
    );
    await new Promise((r) => setTimeout(r, 20));

    expect(getDocument).toHaveBeenCalledTimes(1);
    expect(doc.destroy).not.toHaveBeenCalled();
  });
});
