'use client';

import type { EsignFieldDefinition } from '@propertypro/shared';
import { cn } from '@/lib/utils';
import {
  fieldActionLabel,
  formatIsoDate,
  isFieldCompleted,
  type FieldValue,
} from './signing-model';

export interface SigningFieldProps {
  field: EsignFieldDefinition;
  value: FieldValue | undefined;
  crowded: boolean;
  /**
   * The field is a printed box with its own label (a starter form): drawn clear,
   * so the label stays readable, and a typed answer sits low in the box as the
   * signed copy prints it.
   */
  boxed?: boolean;
  onActivate: (field: EsignFieldDefinition) => void;
  onTextChange: (field: EsignFieldDefinition, value: string) => void;
}

/** One field laid over the PDF page. Position and size are the template's, untouched. */
export function SigningField({ field, value, crowded, boxed = false, onActivate, onTextChange }: SigningFieldProps) {
  const filled = isFieldCompleted(field, value);
  const action = fieldActionLabel(field);
  const requirement = field.required ? 'required' : 'optional';
  const style = {
    left: `${field.x}%`,
    top: `${field.y}%`,
    width: `${field.width}%`,
    height: `${field.height}%`,
  };
  const tone = boxed
    ? filled
      ? 'border-status-success bg-transparent'
      : 'border-interactive bg-transparent'
    : filled
      ? 'border-status-success bg-status-success-bg'
      : 'border-interactive bg-interactive-subtle';

  if (field.type === 'text' || field.type === 'date_entry') {
    return (
      <div
        className={cn(
          'absolute flex min-h-6 min-w-6 rounded border-2 transition-colors',
          boxed ? 'items-end' : 'items-center',
          tone,
        )}
        style={style}
      >
        <input
          type={field.type === 'date_entry' ? 'date' : 'text'}
          id={`field-${field.id}`}
          data-field-id={field.id}
          aria-label={`${action}, ${requirement}`}
          aria-required={field.required}
          value={value?.value ?? ''}
          onChange={(e) => onTextChange(field, e.target.value)}
          placeholder={field.type === 'text' ? `${action}${field.required ? '' : ' (optional)'}` : undefined}
          // min-h-6: the box's 2px border takes 4px of a 24px field, so without
          // it a small field's input is 20px tall. It centres over the border.
          className={cn(
            'min-h-6 w-full min-w-0 bg-transparent px-1 text-base outline-none focus-visible:ring-2 focus-visible:ring-focus',
            boxed ? 'h-3/5' : 'h-full',
          )}
        />
      </div>
    );
  }

  const isCheckbox = field.type === 'checkbox';
  const isImage = field.type === 'signature' || field.type === 'initials';
  const state = filled ? (isImage ? 'signed, activate to change' : 'done') : requirement;
  const caption = `${action}${field.required ? ' *' : ' (optional)'}`;
  // The default initials caption is long for a small box; a custom label has no short form.
  const shortCaption =
    field.type === 'initials' && !field.label?.trim() ? `Initials${field.required ? ' *' : ' (optional)'}` : null;

  return (
    <button
      type="button"
      id={`field-${field.id}`}
      data-field-id={field.id}
      role={isCheckbox ? 'checkbox' : undefined}
      aria-checked={isCheckbox ? filled : undefined}
      aria-label={`${action}, ${state}`}
      title={`${action}, ${state}`}
      onClick={() => onActivate(field)}
      className={cn(
        // ponytail: the tap area grows by 12px each side only where no neighbour is near. Trigger: two fields reported hard to tap apart.
        // The button is the size container its caption is measured against.
        'absolute flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded border-2 transition-colors [container-type:inline-size] focus-visible:ring-2 focus-visible:ring-focus',
        !crowded && 'before:absolute before:-inset-3',
        tone,
        !filled && 'hover:bg-interactive-subtle-hover',
      )}
      style={style}
    >
      <span className="flex h-full w-full items-center justify-center overflow-hidden">
        {filled && isImage && (
          <img src={value?.value ?? ''} alt="" className="h-full w-full object-contain p-0.5" />
        )}
        {filled && field.type === 'date' && (
          <span className="truncate px-0.5 text-sm leading-none text-content-secondary">
            {formatIsoDate(value?.value ?? '')}
          </span>
        )}
        {filled && isCheckbox && (
          <span aria-hidden="true" className="text-sm leading-none text-status-success">
            {'✓'}
          </span>
        )}
        {!filled && isCheckbox && (
          // A caption that does not fit on the first line wraps onto a second one and is
          // clipped, which leaves the empty box rather than a cut-off word.
          <span
            aria-hidden="true"
            className="flex h-full w-full flex-wrap content-start justify-center overflow-hidden"
          >
            <span className="h-full w-0" />
            <span className="whitespace-nowrap px-0.5 text-sm font-medium leading-none text-content">
              {caption}
            </span>
          </span>
        )}
        {!filled && !isCheckbox && shortCaption && (
          <>
            <span className="hidden truncate px-0.5 text-sm font-medium leading-none text-content [@container(min-width:8rem)]:inline">
              {caption}
            </span>
            <span className="truncate px-0.5 text-sm font-medium leading-none text-content [@container(min-width:8rem)]:hidden">
              {shortCaption}
            </span>
          </>
        )}
        {!filled && !isCheckbox && !shortCaption && (
          <span className="truncate px-0.5 text-sm font-medium leading-none text-content">{caption}</span>
        )}
      </span>
    </button>
  );
}
