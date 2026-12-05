'use client';

/**
 * FieldOverlay — Renders field markers over the PDF canvas.
 *
 * Supports three modes:
 *  - edit: draggable fields; click or Tab selects one, arrow keys nudge it,
 *          Delete, Backspace, X or the Remove button take it away. The selected
 *          field has a corner to drag it larger or smaller; the keyboard sets
 *          the same size in the field panel
 *  - view: static colored badges with type icon + role label
 *  - sign: clickable fields, unfilled pulse, filled show checkmark
 */

import {
  useCallback,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  DndContext,
  PointerSensor,
  useDraggable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  PenTool,
  Type,
  Calendar,
  CalendarDays,
  TextCursorInput,
  CheckSquare,
  Check,
  X,
} from 'lucide-react';
import type { EsignFieldDefinition, EsignFieldType } from '@propertypro/shared';
import { MIN_FIELD_PERCENT } from '@/lib/esign/builder-state';
import { clientPointToPagePercent, pixelDeltaToPagePercent } from '@/lib/esign/placement';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface FieldOverlayProps {
  fields: EsignFieldDefinition[];
  /**
   * Intrinsic page size. Not used for geometry any more: placement and drag
   * maths measure the overlay's own box, which is the page as displayed.
   */
  pageDimensions?: { width: number; height: number };
  currentPage: number;
  mode: 'edit' | 'view' | 'sign';
  selectedFieldId?: string | null;
  onFieldSelect?: (fieldId: string) => void;
  onFieldUpdate?: (
    fieldId: string,
    update: Partial<Pick<EsignFieldDefinition, 'x' | 'y' | 'width' | 'height'>>,
  ) => void;
  onFieldRemove?: (fieldId: string) => void;
  filledFieldIds?: Set<string>;
  onFieldClick?: (field: EsignFieldDefinition) => void;
  signerRoleColors: Record<string, string>;
  /** Field `signerRole` token → the name to read out and show. */
  signerLabels?: Record<string, string>;
  /**
   * Edit mode: when set, a click on the empty page reports where, as a
   * percentage of the page box, instead of deselecting.
   */
  onPlace?: (point: { x: number; y: number }) => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const FIELD_ICONS: Record<EsignFieldType, typeof PenTool> = {
  signature: PenTool,
  initials: Type,
  date: Calendar,
  date_entry: CalendarDays,
  text: TextCursorInput,
  checkbox: CheckSquare,
};

export const FIELD_LABELS: Record<EsignFieldType, string> = {
  signature: 'Signature',
  initials: 'Initials',
  date: 'Date signed',
  date_entry: 'Date to fill in',
  text: 'Text',
  checkbox: 'Checkbox',
};

/** Pixel nudge amount for arrow key movement (in percentage points). */
const NUDGE_AMOUNT = 0.5;

/** Marks a drag that began on a field's corner: it changes the size, not the place. */
const RESIZE_PREFIX = 'resize:';

// ---------------------------------------------------------------------------
// Draggable field (edit mode)
// ---------------------------------------------------------------------------

interface DraggableFieldProps {
  field: EsignFieldDefinition;
  who: string;
  color: string;
  isSelected: boolean;
  onSelect: () => void;
  onRemove: () => void;
  onNudge: (dx: number, dy: number) => void;
}

function DraggableField({
  field,
  who,
  color,
  isSelected,
  onSelect,
  onRemove,
  onNudge,
}: DraggableFieldProps) {
  const { attributes, listeners, setNodeRef, transform, isDragging } =
    useDraggable({ id: field.id });
  const resize = useDraggable({ id: `${RESIZE_PREFIX}${field.id}` });
  const grow = resize.transform;

  const Icon = FIELD_ICONS[field.type];
  const typeLabel = FIELD_LABELS[field.type];
  const name = `${typeLabel} field for ${who}${field.label ? `, ${field.label}` : ''}${
    field.required ? '' : ', optional'
  }`;

  const handleKeyDown = useCallback(
    (e: ReactKeyboardEvent) => {
      switch (e.key) {
        case 'ArrowUp':
          e.preventDefault();
          onNudge(0, -NUDGE_AMOUNT);
          break;
        case 'ArrowDown':
          e.preventDefault();
          onNudge(0, NUDGE_AMOUNT);
          break;
        case 'ArrowLeft':
          e.preventDefault();
          onNudge(-NUDGE_AMOUNT, 0);
          break;
        case 'ArrowRight':
          e.preventDefault();
          onNudge(NUDGE_AMOUNT, 0);
          break;
        case 'Delete':
        case 'Backspace':
        case 'x':
        case 'X':
          e.preventDefault();
          onRemove();
          break;
      }
    },
    [onNudge, onRemove],
  );

  // The drag offset is applied in pixels, as dnd-kit reports it, so rendering
  // never depends on knowing the page's displayed size; only the drop does.
  return (
    <div
      ref={setNodeRef}
      className={`absolute ${isDragging || resize.isDragging ? 'z-50' : 'z-10'}`}
      style={{
        left: `${field.x}%`,
        top: `${field.y}%`,
        width: grow ? `calc(${field.width}% + ${grow.x}px)` : `${field.width}%`,
        height: grow ? `calc(${field.height}% + ${grow.y}px)` : `${field.height}%`,
        // The same limits the drop applies, so the corner never overshoots them.
        ...(grow && {
          minWidth: `${MIN_FIELD_PERCENT}%`,
          minHeight: `${MIN_FIELD_PERCENT}%`,
          maxWidth: `${100 - field.x}%`,
          maxHeight: `${100 - field.y}%`,
        }),
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
      }}
    >
      <div
        {...attributes}
        {...listeners}
        role="button"
        tabIndex={0}
        aria-pressed={isSelected}
        aria-label={name}
        data-field-id={field.id}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
        onFocus={onSelect}
        onKeyDown={handleKeyDown}
        className={`flex size-full touch-none items-center justify-center rounded border-2 text-xs font-medium cursor-grab transition-shadow ${
          isDragging ? 'opacity-80 shadow-lg cursor-grabbing' : ''
        } ${isSelected ? 'ring-2 ring-interactive ring-offset-1' : ''}`}
        style={{ borderColor: color, backgroundColor: `${color}20` }}
      >
        <Icon className="size-3.5 shrink-0" style={{ color }} aria-hidden="true" />
      </div>
      {isSelected && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="absolute -right-3 -top-3 z-20 flex size-6 items-center justify-center rounded-full bg-status-danger text-content-inverse hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-interactive"
          aria-label={`Remove ${name}`}
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      )}
      {/* For a pointer only: the field panel sets the same size from the keyboard. */}
      {isSelected && (
        <span
          ref={resize.setNodeRef}
          {...resize.listeners}
          onClick={(e) => e.stopPropagation()}
          aria-hidden="true"
          data-resize-handle={field.id}
          className="absolute -bottom-4 -right-4 z-20 flex size-6 touch-none cursor-nwse-resize items-center justify-center"
        >
          <span className="size-3 rounded-sm border-2 border-interactive bg-surface-card" />
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Static field (view mode)
// ---------------------------------------------------------------------------

interface StaticFieldProps {
  field: EsignFieldDefinition;
  color: string;
  who: string;
}

function StaticField({ field, color, who }: StaticFieldProps) {
  const Icon = FIELD_ICONS[field.type];

  return (
    <div
      className="absolute flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs font-medium"
      style={{
        left: `${field.x}%`,
        top: `${field.y}%`,
        width: `${field.width}%`,
        height: `${field.height}%`,
        borderColor: color,
        backgroundColor: `${color}20`,
        color,
      }}
    >
      <Icon className="size-3 shrink-0" />
      <span className="truncate">{who}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Signable field (sign mode)
// ---------------------------------------------------------------------------

interface SignableFieldProps {
  field: EsignFieldDefinition;
  color: string;
  isFilled: boolean;
  onClick: () => void;
}

function SignableField({ field, color, isFilled, onClick }: SignableFieldProps) {
  const Icon = FIELD_ICONS[field.type];

  return (
    <button
      type="button"
      onClick={onClick}
      className={`absolute flex items-center justify-center rounded border-2 text-xs font-medium transition-all ${
        isFilled
          ? 'opacity-70'
          : 'animate-pulse ring-2 ring-offset-1 cursor-pointer hover:opacity-90'
      }`}
      style={{
        left: `${field.x}%`,
        top: `${field.y}%`,
        width: `${field.width}%`,
        height: `${field.height}%`,
        borderColor: color,
        backgroundColor: isFilled ? `${color}30` : `${color}15`,
        // Use CSS custom property for the ring color
        '--tw-ring-color': isFilled ? undefined : color,
      } as React.CSSProperties}
      aria-label={
        isFilled
          ? `${FIELD_LABELS[field.type]} completed`
          : `Click to fill ${FIELD_LABELS[field.type]}`
      }
    >
      {isFilled ? (
        <Check className="size-4 text-status-success" />
      ) : (
        <Icon className="size-3.5" style={{ color }} />
      )}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

export function FieldOverlay({
  fields,
  currentPage,
  mode,
  selectedFieldId,
  onFieldSelect,
  onFieldUpdate,
  onFieldRemove,
  filledFieldIds,
  onFieldClick,
  signerRoleColors,
  signerLabels,
  onPlace,
}: FieldOverlayProps) {
  const overlayRef = useRef<HTMLDivElement>(null);

  // A press that moves under 4px is a click, which selects; past that it is a drag.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  // Filter to current page
  const pageFields = fields.filter((f) => f.page === currentPage);

  const getColor = (role: string) => signerRoleColors[role] ?? '#6b7280'; // design-tokens:exempt — must stay literal hex; feeds "${color}20"/"15"/"30" alpha-suffix string interpolation below, so var(--text-tertiary) (used in field-palette.tsx) isn't usable here
  const getWho = (role: string) => signerLabels?.[role] ?? role;

  const handleBackgroundClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (mode !== 'edit') return;
      if (onPlace) {
        const rect = overlayRef.current?.getBoundingClientRect();
        const point = rect ? clientPointToPagePercent(e, rect) : null;
        if (point) onPlace(point);
        return;
      }
      // Pass empty string to signal deselection; parent handles clearing
      onFieldSelect?.('');
    },
    [mode, onPlace, onFieldSelect],
  );

  // Handle drag end — convert the pixel delta to a percentage of the page as
  // it is displayed, which is not the page's intrinsic size once it is fitted.
  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, delta } = event;
      if (!onFieldUpdate || !delta) return;

      const rect = overlayRef.current?.getBoundingClientRect();
      const moved = rect ? pixelDeltaToPagePercent(delta, rect) : null;
      if (!moved) return;

      const dragged = String(active.id);
      const resizing = dragged.startsWith(RESIZE_PREFIX);
      const fieldId = resizing ? dragged.slice(RESIZE_PREFIX.length) : dragged;
      const field = fields.find((f) => f.id === fieldId);
      if (!field) return;

      if (resizing) {
        const within = (size: number, room: number) => Math.max(MIN_FIELD_PERCENT, Math.min(room, size));
        onFieldUpdate(fieldId, {
          width: within(field.width + moved.dx, 100 - field.x),
          height: within(field.height + moved.dy, 100 - field.y),
        });
        return;
      }

      onFieldUpdate(fieldId, {
        x: Math.max(0, Math.min(100 - field.width, field.x + moved.dx)),
        y: Math.max(0, Math.min(100 - field.height, field.y + moved.dy)),
      });
    },
    [fields, onFieldUpdate],
  );

  // ---------------------------------------------------------------------------
  // Edit mode with DnD
  // ---------------------------------------------------------------------------
  if (mode === 'edit') {
    return (
      <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
        <div
          ref={overlayRef}
          data-testid="field-overlay-page"
          className="absolute inset-0"
          style={{ cursor: onPlace ? 'crosshair' : undefined }}
          onClick={handleBackgroundClick}
        >
          {pageFields.map((field) => (
            <DraggableField
              key={field.id}
              field={field}
              who={getWho(field.signerRole)}
              color={getColor(field.signerRole)}
              isSelected={selectedFieldId === field.id}
              onSelect={() => onFieldSelect?.(field.id)}
              onRemove={() => onFieldRemove?.(field.id)}
              onNudge={(dx, dy) =>
                onFieldUpdate?.(field.id, {
                  x: Math.max(0, Math.min(100 - field.width, field.x + dx)),
                  y: Math.max(0, Math.min(100 - field.height, field.y + dy)),
                })
              }
            />
          ))}
        </div>
      </DndContext>
    );
  }

  // ---------------------------------------------------------------------------
  // View mode
  // ---------------------------------------------------------------------------
  if (mode === 'view') {
    return (
      <div className="absolute inset-0 pointer-events-none">
        {pageFields.map((field) => (
          <StaticField
            key={field.id}
            field={field}
            color={getColor(field.signerRole)}
            who={getWho(field.signerRole)}
          />
        ))}
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Sign mode
  // ---------------------------------------------------------------------------
  return (
    <div className="absolute inset-0">
      {pageFields.map((field) => (
        <SignableField
          key={field.id}
          field={field}
          color={getColor(field.signerRole)}
          isFilled={filledFieldIds?.has(field.id) ?? false}
          onClick={() => onFieldClick?.(field)}
        />
      ))}
    </div>
  );
}
