'use client';

import Link from 'next/link';
import { Maximize2, Pencil } from 'lucide-react';
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { AlertBanner } from '@/components/shared/alert-banner';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import {
  isImageMimeType,
  isPdfMimeType,
  isPreviewableMimeType,
  loadDocumentPreview,
  type DocumentPreviewResult,
} from '@/lib/documents/document-preview-loader';
import type { DocumentRow } from '@/lib/documents/document-state';
import { DocumentViewerModal } from './DocumentViewerModal';
import { ErrorBoundary } from '@/components/ErrorBoundary';

/**
 * Code-split: this is the only route into `lib/pdfjs/browser.ts`, which imports
 * the Sentry SDK at module scope, and it renders only for a PDF whose preview
 * has already resolved (`isPdf && preview.state === 'ready'`). The documents
 * route sits over its hard perf budget and this component is invisible until a
 * PM selects a PDF, so it should not be in the initial payload.
 *
 * pdfjs-dist itself is NOT what is being deferred here — `loadPdfJs()` already
 * fetches `/pdfjs/pdf.mjs` at runtime behind `webpackIgnore`, so the library was
 * never bundled. What moves is the viewer UI and the Sentry-importing config.
 *
 * `loading` reserves the pane's height: the preview area is already sized by the
 * time this resolves, and a zero-height placeholder would collapse it.
 */
const PdfViewer = dynamic(() => import('@/components/pdf/pdf-viewer').then((m) => m.PdfViewer), {
  loading: () => <div className="h-full min-h-96 animate-pulse bg-surface-muted" aria-hidden="true" />,
});

interface DocumentViewerProps {
  communityId: number;
  document: DocumentRow | null;
  onClose?: () => void;
  onViewVersions?: (document: DocumentRow) => void;
  /** When true, an "Edit" CTA appears for authored documents that re-opens
   *  the in-app editor seeded from the published HTML. */
  canEditAuthored?: boolean;
}

export function DocumentViewer(props: DocumentViewerProps) {
  return (
    <ErrorBoundary>
      <DocumentViewerInner {...props} />
    </ErrorBoundary>
  );
}

function DocumentViewerInner({
  communityId,
  document,
  onClose,
  onViewVersions,
  canEditAuthored,
}: DocumentViewerProps) {
  const isAuthored = document?.sourceType === 'authored';
  const showEditAction = Boolean(canEditAuthored && isAuthored);
  const editHref = document
    ? `/communities/${communityId}/documents/author/new?source=${document.id}`
    : '#';
  const [preview, setPreview] = useState<DocumentPreviewResult>({ state: 'idle' });
  const [currentPage, setCurrentPage] = useState(0);
  const [reloadToken, setReloadToken] = useState(0);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const downloadHref = document
    ? `/api/v1/documents/${document.id}/download?communityId=${communityId}&attachment=true`
    : '#';
  const canPreview = document ? isPreviewableMimeType(document.mimeType) : false;
  const isPdf = document ? isPdfMimeType(document.mimeType) : false;
  const isImage = document ? isImageMimeType(document.mimeType) : false;
  const showDownloadAction = Boolean(document) && (!canPreview || preview.state === 'ready');
  const documentTitle = document?.title ?? 'Document preview';

  function retryPreview() {
    setReloadToken((token) => token + 1);
  }

  useEffect(() => {
    if (!document) {
      setPreview({ state: 'idle' });
      return;
    }

    if (!isPreviewableMimeType(document.mimeType)) {
      setPreview({ state: 'unsupported_type' });
      return;
    }

    let cancelled = false;
    setPreview({ state: 'loading' });

    void loadDocumentPreview(document.id, communityId, document.mimeType)
      .then((result) => {
        if (!cancelled) {
          setPreview(result);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPreview({
            state: 'storage_unavailable',
            message: err instanceof Error
              ? err.message
              : 'We could not load the document preview.',
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [document, communityId, reloadToken]);

  useEffect(() => {
    if (!document) {
      return;
    }

    setCurrentPage(0);
    setIsModalOpen(false);
  }, [document?.id]);

  function renderPreviewBody() {
    if (preview.state === 'loading') {
      return (
        <div className="h-full min-h-[320px]">
          <Skeleton className="h-full min-h-[320px] w-full" />
        </div>
      );
    }

    if (preview.state === 'file_missing') {
      return (
        <div className="flex h-full min-h-[320px] flex-col justify-center">
          <AlertBanner
            status="warning"
            title="Preview unavailable"
            description="This document record exists, but the backing file is missing from storage. Re-upload the file if you need it restored."
          />
        </div>
      );
    }

    if (preview.state === 'storage_unavailable') {
      return (
        <div className="flex h-full min-h-[320px] flex-col justify-center">
          <AlertBanner
            status="warning"
            title="Preview unavailable"
            description={preview.message}
            action={(
              <button
                type="button"
                onClick={retryPreview}
                className="rounded-md border border-status-warning px-3 py-1.5 text-sm font-medium"
              >
                Retry
              </button>
            )}
          />
        </div>
      );
    }

    if (preview.state === 'ready') {
      return (
        <>
          {isPdf && (
            <div className="h-full">
              <PdfViewer
                pdfUrl={preview.url}
                currentPage={currentPage}
                onPageChange={setCurrentPage}
                onDocumentLoad={({ totalPages }) => {
                  setCurrentPage((page) => Math.min(page, Math.max(totalPages - 1, 0)));
                }}
                scale={1}
                fitToWidth
              />
            </div>
          )}
          {isImage && (
            <div className="flex h-full min-h-[320px] items-center justify-center">
              <img
                src={preview.url}
                alt={documentTitle}
                className="max-h-full max-w-full object-contain"
                onError={() => {
                  setPreview({
                    state: 'storage_unavailable',
                    message: 'We could not load the image preview. Please try again.',
                  });
                }}
              />
            </div>
          )}
        </>
      );
    }

    if (preview.state === 'unsupported_type') {
      return (
        <div className="flex h-full min-h-[320px] flex-col items-center justify-center">
          <svg
            className="h-16 w-16 text-content-disabled"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1}
              d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
            />
          </svg>
          <p className="mt-4 text-sm text-content-secondary">
            Preview not available for this file type
          </p>
          <p className="text-xs text-content-tertiary">
            Download the file to view its contents
          </p>
        </div>
      );
    }

    return null;
  }

  if (!document) {
    return (
      <div className="flex h-full flex-col items-center justify-center rounded-md border border-edge bg-surface-page p-8">
        <svg
          className="h-16 w-16 text-content-disabled"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1}
            d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
          />
        </svg>
        <p className="mt-4 text-sm text-content-tertiary">
          Select a document to preview
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="flex h-full flex-col rounded-md border border-edge bg-surface-card">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-edge px-4 py-3">
          <div className="min-w-48 flex-1">
            <h3 className="truncate font-medium text-content">{document.title}</h3>
            <p className="truncate text-sm text-content-tertiary" title={document.fileName}>
              {document.fileName}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {showEditAction && (
              <Link
                href={editHref}
                className="inline-flex items-center gap-1.5 rounded-md border border-edge-strong px-3 py-1.5 text-sm text-content-secondary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              >
                <Pencil size={14} aria-hidden="true" />
                Edit
              </Link>
            )}
            {onViewVersions && (
              <button
                type="button"
                onClick={() => onViewVersions(document)}
                className="rounded-md border border-edge-strong px-3 py-1.5 text-sm text-content-secondary hover:bg-surface-hover"
              >
                Version History
              </button>
            )}
            {showDownloadAction && (
              <a
                href={downloadHref}
                className="rounded-md border border-edge-strong px-3 py-1.5 text-sm text-content-secondary hover:bg-surface-hover"
              >
                Download
              </a>
            )}
            {canPreview && (
              <button
                type="button"
                onClick={() => setIsModalOpen(true)}
                className="inline-flex items-center justify-center rounded-md border border-edge-strong p-2 text-content-secondary transition-colors hover:bg-surface-hover hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2"
                aria-label="Expand preview"
                title="Expand preview"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
            )}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="hidden rounded-md border border-edge-strong px-3 py-1.5 text-sm text-content-secondary hover:bg-surface-hover lg:inline-flex"
              >
                Close preview
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-auto p-4">
          {renderPreviewBody()}
        </div>

        {document.description && (
          <div className="border-t border-edge px-4 py-3">
            <p className="text-sm text-content-secondary">{document.description}</p>
          </div>
        )}
      </div>
      <DocumentViewerModal
        open={isModalOpen}
        onOpenChange={setIsModalOpen}
        communityId={communityId}
        documentId={document.id}
        fileName={document.fileName}
      />
    </>
  );
}
