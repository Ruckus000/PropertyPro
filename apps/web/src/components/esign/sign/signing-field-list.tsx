'use client';

/** The margin's field list: one in-page link per field, with its state as a glyph and a word. */

import type { EsignFieldDefinition } from '@propertypro/shared';
import { StatusGlyph } from '@propertypro/ui/components/shared/status-glyph';
import {
  fieldActionLabel,
  isFieldCompleted,
  sortFields,
  type FieldValues,
} from './signing-model';

export function SigningFieldList({
  fields,
  signedValues,
  pageCount,
  onGoToField,
}: {
  fields: EsignFieldDefinition[];
  signedValues: FieldValues;
  pageCount: number;
  onGoToField: (field: EsignFieldDefinition) => void;
}) {
  if (fields.length === 0) return null;
  return (
    <section className="order-3 border-t border-edge py-4">
      <h2 className="text-sm font-semibold text-content">
        Fields
      </h2>
      <ul aria-label="Fields to complete" className="mt-2 divide-y divide-edge">
        {sortFields(fields).map((field) => {
          const done = isFieldCompleted(field, signedValues[field.id]);
          const word = done ? 'Done' : field.required ? 'To do' : 'Optional';
          return (
            <li key={field.id}>
              <a
                href={`#field-${field.id}`}
                onClick={(event) => {
                  event.preventDefault();
                  onGoToField(field);
                }}
                className="flex min-h-11 items-center gap-3 py-2 text-sm text-content hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus md:min-h-0"
              >
                <StatusGlyph
                  kind={done ? 'done' : 'not-started'}
                  label={word}
                  className="shrink-0 whitespace-nowrap"
                />
                <span className="min-w-0 break-words">
                  {fieldActionLabel(field)}
                  {field.required ? '' : ' (optional)'}
                </span>
                {pageCount > 1 && (
                  <span className="ml-auto shrink-0 text-content-tertiary">p. {field.page + 1}</span>
                )}
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
