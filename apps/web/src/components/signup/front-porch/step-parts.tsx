/**
 * Small parts the signup steps share: a field's error line and the footer row
 * (note, Back, Next) that closes each step's column.
 */
import { AlertCircle, ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function FieldError({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null;
  return (
    <div id={id} role="alert" className="mt-2 flex items-start gap-2 text-sm text-status-danger">
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

export interface StepFooterProps {
  note?: string;
  cta: string | null;
  onNext?: () => void;
  onBack?: () => void;
  busy?: boolean;
}

/** The end of a step's column: a rule, the saved-progress note, Back and Next. Not sticky. */
export function StepFooter({ note, cta, onNext, onBack, busy }: StepFooterProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-edge pt-4">
      {note ? (
        <p className="m-0 flex min-w-0 items-center gap-2 text-sm text-content-tertiary">
          <Check className="size-4 shrink-0 text-status-success" aria-hidden="true" />
          {note}
        </p>
      ) : null}
      <div className="ml-auto flex items-center gap-3">
        {onBack ? (
          <Button type="button" variant="outline" size="lg" onClick={onBack}>
            <ArrowLeft aria-hidden="true" />
            Back
          </Button>
        ) : null}
        {cta && onNext ? (
          <Button type="button" size="lg" onClick={onNext} loading={busy}>
            {cta}
            <ArrowRight aria-hidden="true" />
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** A choice card (community type, plan): flat, with ink when chosen. Never coral. */
export function choiceCardClass(selected: boolean): string {
  return cn(
    'relative flex flex-col items-start gap-2 rounded-md border p-4 text-left text-content transition-colors hover:bg-surface-hover',
    selected ? 'border-content bg-surface-subtle ring-1 ring-content' : 'border-edge-control bg-surface-card',
  );
}
