'use client';

/**
 * The action block: message line, field prompt, progress counter, Next field, Decline and Finish.
 * One instance. Below lg it is the sticky footer; from lg it dissolves (`lg:contents`) so
 * its parts take their places in the margin by CSS order alone.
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
    // From lg the margin holds it: the footer has no box, its parts are margin items.
    <footer className="sticky bottom-0 z-20 order-last -mx-4 border-t bg-surface-card short:relative lg:contents">
      {message && (
        <div className="absolute inset-x-0 bottom-full border-t border-status-warning-border bg-status-warning-bg lg:static lg:order-6 lg:border lg:rounded-md">
          <p role="alert" className="mx-auto max-w-4xl px-4 py-2 text-sm text-content lg:max-w-none">
            {message}
          </p>
        </div>
      )}
      <div className="lg:order-7">
        <FieldPrompt field={promptField} value={promptValue} />
      </div>
      <div className="mx-auto max-w-4xl px-4 py-2 lg:contents">
        <div className="flex items-center justify-between gap-2 lg:contents">
          <p
            role="status"
            aria-live="polite"
            className="text-sm text-content-secondary lg:order-2 lg:border-t lg:border-edge lg:py-4"
          >
            {counter}
          </p>
          <Button variant="ghost" size="sm" className="lg:order-8 lg:self-start" onClick={onNextField}>
            Next field
          </Button>
        </div>
        <div className="mt-1 flex gap-3 lg:order-9 lg:mt-2">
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
