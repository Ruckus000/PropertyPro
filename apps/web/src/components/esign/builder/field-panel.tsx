'use client';

/**
 * The selected field's settings: who fills it in, whether they must, what it is
 * called, and how big it is. Placing a field is one act; these are the things
 * that are wrong about it afterwards, and until they could be changed the only
 * remedy was to delete the field and place it again.
 */

import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { EsignFieldDefinition } from '@propertypro/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { FIELD_LABELS } from '@/components/esign/field-overlay';

export interface FieldPanelProps {
  field: EsignFieldDefinition;
  /** Recipient ids, in order. */
  recipientIds: string[];
  /** Recipient id → the name to show for it. */
  recipientLabels: Record<string, string>;
  onChange: (
    patch: Partial<
      Pick<EsignFieldDefinition, 'signerRole' | 'required' | 'label' | 'width' | 'height' | 'type'>
    >,
  ) => void;
  onRemove: () => void;
}

const selectClass =
  'w-full rounded-md border border-edge-control bg-surface-card px-3 py-2 text-sm text-content ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-interactive';

function toPercent(raw: string): number | null {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * A number the author types. It keeps its own text while they type, so a
 * half-typed value ("3" on the way to "30") is not clamped and rewritten under
 * their cursor; the field is updated as soon as the text is a valid size.
 */
function PercentInput({
  id,
  value,
  onCommit,
}: {
  id: string;
  value: number;
  onCommit: (n: number) => void;
}) {
  const shown = String(Math.round(value * 10) / 10);
  const [text, setText] = useState(shown);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) setText(shown);
  }, [shown, editing]);

  return (
    <Input
      id={id}
      type="number"
      min={1}
      max={100}
      step={1}
      value={text}
      onFocus={() => setEditing(true)}
      onBlur={() => setEditing(false)}
      onChange={(e) => {
        setText(e.target.value);
        const n = toPercent(e.target.value);
        if (n !== null) onCommit(n);
      }}
    />
  );
}

export function FieldPanel({
  field,
  recipientIds,
  recipientLabels,
  onChange,
  onRemove,
}: FieldPanelProps) {
  const id = (name: string) => `field-panel-${field.id}-${name}`;
  // The date signed is stamped by the server, so nobody can leave it out.
  const canBeOptional = field.type !== 'date';
  const isDate = field.type === 'date' || field.type === 'date_entry';

  return (
    <section
      aria-label="Selected field"
      className="flex flex-col gap-3 border-t border-edge-subtle bg-surface-card p-4"
    >
      <h3 className="text-sm font-semibold text-content">{FIELD_LABELS[field.type]}</h3>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1">
          <Label htmlFor={id('recipient')}>Recipient</Label>
          <select
            id={id('recipient')}
            className={selectClass}
            value={field.signerRole}
            onChange={(e) => onChange({ signerRole: e.target.value })}
          >
            {recipientIds.map((rid) => (
              <option key={rid} value={rid}>
                {recipientLabels[rid] ?? 'Recipient'}
              </option>
            ))}
          </select>
        </div>

        {isDate && (
          <div className="space-y-1">
            <Label htmlFor={id('date-kind')}>Date</Label>
            <select
              id={id('date-kind')}
              className={selectClass}
              value={field.type}
              onChange={(e) => onChange({ type: e.target.value as 'date' | 'date_entry' })}
            >
              <option value="date">Date signed (added when they sign)</option>
              <option value="date_entry">Date to fill in (they pick it)</option>
            </select>
          </div>
        )}

        <div className="space-y-1">
          <Label htmlFor={id('label')}>Label</Label>
          <Input
            id={id('label')}
            value={field.label ?? ''}
            placeholder="For example, Unit number"
            onChange={(e) => onChange({ label: e.target.value })}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor={id('width')}>Width (% of page)</Label>
          <PercentInput
            id={id('width')}
            value={field.width}
            onCommit={(w) => onChange({ width: w })}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor={id('height')}>Height (% of page)</Label>
          <PercentInput
            id={id('height')}
            value={field.height}
            onCommit={(h) => onChange({ height: h })}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        {canBeOptional ? (
          <div className="flex items-center gap-2">
            <Switch
              id={id('required')}
              checked={field.required}
              onCheckedChange={(checked) => onChange({ required: checked })}
            />
            <Label htmlFor={id('required')}>Required</Label>
          </div>
        ) : (
          <p className="text-sm text-content-secondary">Filled in automatically when they sign.</p>
        )}

        <Button type="button" variant="outline" onClick={onRemove}>
          <Trash2 aria-hidden="true" />
          Remove Field
        </Button>
      </div>
    </section>
  );
}
