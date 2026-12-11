'use client';

/**
 * The action block: message line, field prompt, progress counter, Next field, Decline and Finish.
 * One block at every width: sticky to the bottom of the window (relative on a short one),
 * full width below lg, at the end of the margin column from lg.
 */

import type { EsignFieldDefinition } from '@propertypro/shared';
import { Button } from '@/components/ui/button';
import { FieldPrompt } from './field-prompt';
import type { FieldValue } from './signing-model';

export function SigningFooter({
  message,
  promptField,
  promptValue,
  counter,
  isSubmitting,
  onNextField,
  onDecline,
  onFinish,
}: {
  message: string | null;
  promptField: EsignFieldDefinition | null;
  promptValue: FieldValue | undefined;
  counter: string;
  isSubmitting: boolean;
  onNextField: () => void;
  onDecline: () => void;
  onFinish: () => void;
}) {
  return (
    // Sticky only where there is height to spare: on a short window (a phone on its
    // side, a page zoomed to 200% or 400%) a pinned bar would cover the document,
    // so it sits after the document instead. Both positions anchor the message line.
    <footer className="sticky bottom-0 z-20 order-last -mx-4 border-t bg-surface-card short:relative lg:mx-0">
      {message && (
        <div className="absolute inset-x-0 bottom-full border-t border-status-warning-border bg-status-warning-bg">
          <p role="alert" className="mx-auto max-w-4xl px-4 py-2 text-sm text-content">
            {message}
          </p>
        </div>
      )}
      <div>
        <FieldPrompt field={promptField} value={promptValue} />
      </div>
      <div className="mx-auto max-w-4xl px-4 py-2 lg:max-w-none lg:px-4">
        <div className="flex items-center justify-between gap-2">
          <p
            role="status"
            aria-live="polite"
            className="text-sm text-content-secondary"
          >
            {counter}
          </p>
          <Button variant="ghost" size="sm" onClick={onNextField}>
            Next field
          </Button>
        </div>
        <div className="mt-1 flex gap-3">
          <Button variant="outline" onClick={onDecline}>
            Decline
          </Button>
          <Button id="finish-signing" className="flex-1" loading={isSubmitting} onClick={onFinish}>
            {isSubmitting ? 'Submitting...' : 'Finish'}
          </Button>
        </div>
      </div>
    </footer>
  );
}
