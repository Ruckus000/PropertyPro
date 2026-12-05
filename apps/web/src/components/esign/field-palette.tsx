'use client';

/**
 * FieldPalette — Sidebar toolbar for the template builder.
 *
 * Provides role selector tabs and field type buttons for placing fields on the
 * PDF canvas.
 */

import {
  PenTool,
  Type,
  Calendar,
  CalendarDays,
  TextCursorInput,
  CheckSquare,
  MousePointerClick,
} from 'lucide-react';
import { ESIGN_FIELD_TYPES, type EsignFieldType } from '@propertypro/shared';
import { FIELD_LABELS } from '@/components/esign/field-overlay';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface FieldPaletteProps {
  /**
   * The tokens fields are addressed by. In the builder these are RECIPIENT
   * ids, not role names, so `roleLabels` is what the author reads.
   */
  signerRoles: string[];
  /** Token → the name to show for it. Falls back to the token itself. */
  roleLabels?: Record<string, string>;
  activeRole: string;
  onRoleChange: (role: string) => void;
  activeFieldType: EsignFieldType | null;
  onFieldTypeSelect: (type: EsignFieldType | null) => void;
  /**
   * A type chosen with the keyboard has no pointer to say where, so it is
   * placed at the middle of the current page instead of waiting for a click.
   */
  onFieldTypeKeyboardPlace?: (type: EsignFieldType) => void;
  fieldCounts: Record<string, number>;
  signerRoleColors: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const FIELD_TYPE_CONFIG: Record<
  EsignFieldType,
  { icon: typeof PenTool; label: string }
> = {
  signature: { icon: PenTool, label: FIELD_LABELS.signature },
  initials: { icon: Type, label: FIELD_LABELS.initials },
  date: { icon: Calendar, label: FIELD_LABELS.date },
  date_entry: { icon: CalendarDays, label: FIELD_LABELS.date_entry },
  text: { icon: TextCursorInput, label: FIELD_LABELS.text },
  checkbox: { icon: CheckSquare, label: FIELD_LABELS.checkbox },
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function FieldPalette({
  signerRoles,
  roleLabels,
  activeRole,
  onRoleChange,
  activeFieldType,
  onFieldTypeSelect,
  onFieldTypeKeyboardPlace,
  fieldCounts,
  signerRoleColors,
}: FieldPaletteProps) {
  return (
    <div className="flex w-56 flex-col gap-5 rounded-lg border border-edge-subtle bg-surface-card p-4">
      {/* Signer Roles */}
      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-content-tertiary">
          Signer Role
        </h3>
        <div className="flex flex-col gap-1">
          {signerRoles.map((role) => {
            const color = signerRoleColors[role] ?? 'var(--text-tertiary)';
            const isActive = role === activeRole;
            const count = fieldCounts[role] ?? 0;

            return (
              <button
                key={role}
                type="button"
                onClick={() => onRoleChange(role)}
                aria-pressed={isActive}
                className={`flex min-h-11 items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors md:min-h-0 ${
                  isActive
                    ? 'bg-surface-subtle text-content'
                    : 'text-content-secondary hover:bg-surface-subtle hover:text-content'
                }`}
              >
                <span
                  className="size-3 shrink-0 rounded-full"
                  style={{ backgroundColor: color }}
                />
                <span className="flex-1 truncate text-left capitalize">
                  {(roleLabels?.[role] ?? role).replace(/_/g, ' ')}
                </span>
                {count > 0 && (
                  <span className="rounded-full bg-surface-subtle px-1.5 py-0.5 text-xs font-semibold tabular-nums text-content-tertiary">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Divider */}
      <div className="border-t border-edge-subtle" />

      {/* Field Types */}
      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-content-tertiary">
          Field Type
        </h3>
        <div className="flex flex-col gap-1">
          {ESIGN_FIELD_TYPES.map((fieldType) => {
            const config = FIELD_TYPE_CONFIG[fieldType];
            const Icon = config.icon;
            const isActive = activeFieldType === fieldType;

            return (
              <button
                key={fieldType}
                type="button"
                onClick={(e) => {
                  // Enter or Space gives a click with no pointer (detail 0): there is
                  // nowhere to aim, so place it. A mouse or touch click arms the type.
                  if (e.detail === 0 && onFieldTypeKeyboardPlace) {
                    onFieldTypeKeyboardPlace(fieldType);
                    return;
                  }
                  onFieldTypeSelect(isActive ? null : fieldType);
                }}
                aria-pressed={isActive}
                className={`flex min-h-11 items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors md:min-h-0 ${
                  isActive
                    ? 'bg-interactive text-white'
                    : 'text-content-secondary hover:bg-surface-subtle hover:text-content'
                }`}
              >
                <Icon className="size-4 shrink-0" />
                <span>{config.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Placement instruction */}
      {activeFieldType && (
        <>
          <div className="border-t border-edge-subtle" />
          <div className="flex items-start gap-2 rounded-md bg-status-info-bg p-3 text-sm text-status-info">
            <MousePointerClick className="mt-0.5 size-4 shrink-0" />
            <span>
              Click on the document to place a{' '}
              <strong>{FIELD_TYPE_CONFIG[activeFieldType].label.toLowerCase()}</strong>{' '}
              field for{' '}
              <strong className="capitalize">
                {(roleLabels?.[activeRole] ?? activeRole).replace(/_/g, ' ')}
              </strong>
              . Press Escape when you are done.
            </span>
          </div>
        </>
      )}
    </div>
  );
}
