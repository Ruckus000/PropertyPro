'use client';

/** The PDF as a white page with its fields marked, plus the Change signature and Change initials links. */

import type { EsignFieldDefinition } from '@propertypro/shared';
import { Button } from '@/components/ui/button';
import { PdfViewer } from '@/components/pdf/pdf-viewer';
import { SigningField } from './signing-field';
import { isCrowded, type FieldValues } from './signing-model';

export function SigningDocument({
  pdfUrl,
  currentPage,
  onPageChange,
  onDocumentLoad,
  currentPageFields,
  signedValues,
  boxed,
  onActivate,
  onTextChange,
  hasCachedSignature,
  hasCachedInitials,
  onChangeSignature,
  onChangeInitials,
}: {
  pdfUrl: string;
  currentPage: number;
  onPageChange: (page: number) => void;
  onDocumentLoad: (info: { totalPages: number }) => void;
  currentPageFields: EsignFieldDefinition[];
  signedValues: FieldValues;
  boxed: boolean;
  onActivate: (field: EsignFieldDefinition) => void;
  onTextChange: (field: EsignFieldDefinition, value: string) => void;
  hasCachedSignature: boolean;
  hasCachedInitials: boolean;
  onChangeSignature: () => void;
  onChangeInitials: () => void;
}) {
  return (
    <div className="order-6 mx-auto w-full max-w-4xl py-6 lg:col-start-1 lg:row-start-1 lg:mx-0 lg:py-0">
      <div data-testid="signing-page-frame" className="overflow-hidden border border-edge bg-surface-card">
        <PdfViewer
          pdfUrl={pdfUrl}
          currentPage={currentPage}
          onPageChange={onPageChange}
          onDocumentLoad={onDocumentLoad}
          scale={1}
          fitToWidth
        >
          <div className="absolute inset-0">
            {currentPageFields.map((field) => (
              <SigningField
                key={field.id}
                field={field}
                value={signedValues[field.id]}
                crowded={isCrowded(field, currentPageFields)}
                boxed={boxed}
                onActivate={onActivate}
                onTextChange={onTextChange}
              />
            ))}
          </div>
        </PdfViewer>
      </div>

      {(hasCachedSignature || hasCachedInitials) && (
        <p className="mt-3 flex flex-wrap items-center gap-x-4 text-sm text-content-secondary">
          {hasCachedSignature && (
            <Button
              variant="link"
              // The link colour, not the button coral: coral-600 is 4.28:1 on the page sand.
              className="text-content-link"
              data-field-id="change-signature"
              onClick={onChangeSignature}
            >
              Change signature
            </Button>
          )}
          {hasCachedInitials && (
            <Button
              variant="link"
              className="text-content-link"
              data-field-id="change-initials"
              onClick={onChangeInitials}
            >
              Change initials
            </Button>
          )}
        </p>
      )}
    </div>
  );
}
