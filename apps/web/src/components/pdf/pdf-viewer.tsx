'use client';

/**
 * PdfViewer — Renders PDF pages via pdfjs-dist to canvas with HiDPI support.
 *
 * Provides a slot (`children`) for overlaying field markers on top of the
 * rendered page.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist/build/pdf.mjs';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import {
  createPdfViewerUiError,
  isPdfRenderCancellation,
  loadPdfJs,
  reportPdfViewerError,
  type PdfJsModule,
  type PdfViewerUiError,
} from '@/lib/pdfjs/browser';
import { Skeleton } from '@/components/ui/skeleton';

interface PageDimension {
  width: number;
  height: number;
}

interface DocumentMeta {
  totalPages: number;
  pageDimensions: PageDimension[];
}

export interface PdfViewerProps {
  /** URL to fetch the PDF from (presigned URL or API endpoint). */
  pdfUrl?: string;
  /** Raw PDF bytes — avoids blob URLs and CSP issues for local file previews. */
  pdfData?: Uint8Array;
  currentPage: number;
  onPageChange: (page: number) => void;
  onDocumentLoad: (meta: DocumentMeta) => void;
  /**
   * Maximum render scale. With `fitToWidth` the page may render smaller.
   */
  scale?: number;
  /**
   * Scale the page down when it is wider than the space available, never up.
   *
   * Off by default: callers that convert pixel drag deltas with the page's
   * intrinsic width (the template field editor, via FieldOverlay) require the
   * canvas to stay at exactly `scale`.
   */
  fitToWidth?: boolean;
  className?: string;
  children?: ReactNode;
}

export function PdfViewer({
  pdfUrl,
  pdfData,
  currentPage,
  onPageChange,
  onDocumentLoad,
  scale = 1,
  fitToWidth = false,
  className,
  children,
}: PdfViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fitRef = useRef<HTMLDivElement>(null);
  const loadAttemptRef = useRef(0);
  const renderTaskRef = useRef<ReturnType<
    Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']
  > | null>(null);
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  // Held in a ref so a parent that passes a new function on every render does
  // not reload the document (which unmounts anything the parent put on top).
  const onDocumentLoadRef = useRef(onDocumentLoad);
  onDocumentLoadRef.current = onDocumentLoad;

  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<PdfViewerUiError | null>(null);
  const [canvasDimensions, setCanvasDimensions] = useState<PageDimension>({
    width: 0,
    height: 0,
  });
  const [availableWidth, setAvailableWidth] = useState(0);

  const loadDocument = useCallback(async () => {
    if (!pdfUrl && !pdfData) {
      return;
    }

    setLoading(true);
    setError(null);
    setTotalPages(0);
    setCanvasDimensions({ width: 0, height: 0 });

    if (renderTaskRef.current) {
      renderTaskRef.current.cancel();
      renderTaskRef.current = null;
    }

    if (pdfDocRef.current) {
      await pdfDocRef.current.destroy();
      pdfDocRef.current = null;
    }

    loadAttemptRef.current += 1;
    const loadAttemptKey = String(loadAttemptRef.current);

    let pdfjs: PdfJsModule;
    try {
      pdfjs = await loadPdfJs(loadAttemptKey);
    } catch (err) {
      const nextError = createPdfViewerUiError(err, 'module_import');
      reportPdfViewerError(err, {
        stage: nextError.stage,
        pdfUrl,
        hasPdfData: Boolean(pdfData),
      });
      setError(nextError);
      setLoading(false);
      return;
    }

    try {
      const source = pdfData ? { data: pdfData.slice() } : pdfUrl!;
      const loadingTask = pdfjs.getDocument(source);
      const pdf = await loadingTask.promise;
      pdfDocRef.current = pdf;
      setTotalPages(pdf.numPages);

      const dimensions: PageDimension[] = [];
      for (let i = 1; i <= pdf.numPages; i += 1) {
        const page = await pdf.getPage(i);
        const viewport = page.getViewport({ scale: 1 });
        dimensions.push({ width: viewport.width, height: viewport.height });
      }

      onDocumentLoadRef.current({ totalPages: pdf.numPages, pageDimensions: dimensions });
      setLoading(false);
    } catch (err) {
      const nextError = createPdfViewerUiError(err, 'document_load');
      reportPdfViewerError(err, {
        stage: nextError.stage,
        pdfUrl,
        hasPdfData: Boolean(pdfData),
      });
      setError(nextError);
      setLoading(false);
    }
  }, [pdfUrl, pdfData]);

  useEffect(() => {
    void loadDocument();
    return () => {
      if (pdfDocRef.current) {
        void pdfDocRef.current.destroy();
        pdfDocRef.current = null;
      }
    };
  }, [loadDocument]);

  useEffect(() => {
    if (!fitToWidth) return;
    const el = fitRef.current;
    if (!el) return;

    const measure = () => setAvailableWidth(el.clientWidth);
    measure();
    // A window listener, not a ResizeObserver: the width that moves is the
    // viewport's. The one container that can change width on its own — the
    // authenticated shell's collapsible rail — only ever leaves room to spare,
    // where the fit already resolves to `scale`.
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [fitToWidth]);

  useEffect(() => {
    if (!pdfDocRef.current || !canvasRef.current || loading || error) return;

    let cancelled = false;

    async function renderPage() {
      const pdf = pdfDocRef.current;
      const canvas = canvasRef.current;
      if (!pdf || !canvas) return;

      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }

      try {
        const page = await pdf.getPage(currentPage + 1);

        // `availableWidth` is measured only while fitToWidth is on, so that flag
        // is gated in exactly one place — the effect above.
        let effectiveScale = scale;
        if (availableWidth > 0) {
          const intrinsic = page.getViewport({ scale: 1 });
          effectiveScale = Math.min(scale, availableWidth / intrinsic.width);
        }

        const viewport = page.getViewport({ scale: effectiveScale });
        const dpr = typeof window !== 'undefined' ? window.devicePixelRatio : 1;
        const canvasContext = canvas.getContext('2d');

        if (!canvasContext) {
          throw new Error('PDF preview could not acquire a rendering context');
        }

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;

        setCanvasDimensions({
          width: viewport.width,
          height: viewport.height,
        });

        const task = page.render({
          canvasContext,
          viewport,
          ...(dpr !== 1
            ? { transform: [dpr, 0, 0, dpr, 0, 0] as const }
            : {}),
        });
        renderTaskRef.current = task;
        await task.promise;

        if (!cancelled) {
          renderTaskRef.current = null;
        }
      } catch (err) {
        if (isPdfRenderCancellation(err)) {
          return;
        }

        if (!cancelled) {
          const nextError = createPdfViewerUiError(err, 'page_render');
          reportPdfViewerError(err, {
            stage: nextError.stage,
            pdfUrl,
            hasPdfData: Boolean(pdfData),
          });
          setError(nextError);
        }
      }
    }

    void renderPage();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
        renderTaskRef.current = null;
      }
    };
  }, [currentPage, scale, availableWidth, loading, error, pdfUrl, pdfData]);

  // One always-rendered wrapper carries `fitRef`, so the available width is
  // measured before the document has loaded and stays measured across states.
  const body = (() => {
    if (error) {
      return (
        <div
          className={`flex flex-col items-center justify-center gap-4 rounded-lg border border-edge-subtle bg-surface-card p-12 ${className ?? ''}`}
        >
          <p className="text-sm text-status-danger">{error.message}</p>
          <button
            type="button"
            onClick={() => void loadDocument()}
            className="inline-flex items-center gap-2 rounded-md bg-interactive px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-interactive-hover"
          >
            <RefreshCw className="size-4" />
            Retry
          </button>
        </div>
      );
    }

    if (loading) {
      return (
        <div
          className={`rounded-lg border border-edge-subtle bg-surface-card p-4 ${className ?? ''}`}
        >
          <Skeleton className="aspect-[8.5/11] w-full rounded-sm" />
        </div>
      );
    }

    return (
      <div className={`flex flex-col items-center gap-3 ${className ?? ''}`}>
        <div ref={containerRef} className="relative inline-block">
          <canvas
            ref={canvasRef}
            className="rounded-sm shadow-e1"
          />
          {children && canvasDimensions.width > 0 && (
            <div
              className="absolute inset-0"
              style={{
                width: canvasDimensions.width,
                height: canvasDimensions.height,
              }}
            >
              {children}
            </div>
          )}
        </div>

        {totalPages > 1 && (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onPageChange(Math.max(0, currentPage - 1))}
              disabled={currentPage === 0}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-edge-subtle bg-surface-card p-1.5 md:min-h-0 md:min-w-0 text-content-secondary transition-colors hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Previous page"
            >
              <ChevronLeft className="size-4" />
            </button>
            <span className="tabular-nums text-sm text-content-secondary">
              Page {currentPage + 1} of {totalPages}
            </span>
            <button
              type="button"
              onClick={() => onPageChange(Math.min(totalPages - 1, currentPage + 1))}
              disabled={currentPage >= totalPages - 1}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-edge-subtle bg-surface-card p-1.5 md:min-h-0 md:min-w-0 text-content-secondary transition-colors hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Next page"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
        )}
      </div>
    );
  })();

  return <div ref={fitRef}>{body}</div>;
}
