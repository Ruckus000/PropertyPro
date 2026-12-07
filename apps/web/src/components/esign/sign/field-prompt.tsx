'use client';

import { useEffect, useState } from 'react';
import type { EsignFieldDefinition } from '@propertypro/shared';
import { CheckSquare, PenLine, Square, TextCursorInput } from 'lucide-react';
import { cn } from '@/lib/utils';
import { fieldActionLabel, isFieldCompleted, type FieldValue } from './signing-model';

/** Below this, the visual viewport lost height to a browser toolbar, not a keyboard. */
const MIN_KEYBOARD_PX = 120;

interface ViewportLike {
  height: number;
  offsetTop: number;
  scale: number;
}

/**
 * How much of the window's bottom an on-screen keyboard covers, in CSS px. A
 * keyboard shrinks the visual viewport but not the layout viewport, so a
 * `position: fixed; bottom: 0` element sits behind it; this is the lift that
 * puts it back on screen. A pinch zoom also shrinks the visual viewport, so a
 * zoomed page reports no keyboard.
 */
export function keyboardInset(viewport: ViewportLike, innerHeight: number): number {
  if (viewport.scale > 1.01) return 0;
  const covered = innerHeight - viewport.height - viewport.offsetTop;
  return covered >= MIN_KEYBOARD_PX ? Math.round(covered) : 0;
}

function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => setInset(keyboardInset(viewport, window.innerHeight));
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, []);
  return inset;
}

interface Prompt {
  words: string;
  /** The box's own name, when the words are a generic instruction ("Sign here"). */
  name: string | null;
  state: string | null;
  icon: typeof Square;
}

function promptFor(field: EsignFieldDefinition, value: FieldValue | undefined): Prompt {
  const filled = isFieldCompleted(field, value);
  const label = field.label?.trim() || null;
  switch (field.type) {
    case 'checkbox':
      return {
        words: fieldActionLabel(field),
        name: null,
        state: filled ? 'Ticked' : 'Not ticked',
        icon: filled ? CheckSquare : Square,
      };
    case 'signature':
    case 'initials': {
      const words = field.type === 'signature' ? 'Sign here' : 'Initial here';
      return {
        words,
        name: label && label !== words ? label : null,
        state: filled ? 'Signed' : 'Not signed yet',
        icon: PenLine,
      };
    }
    case 'date':
      return {
        words: fieldActionLabel(field),
        name: null,
        state: filled ? 'Date added' : 'Not added yet',
        icon: TextCursorInput,
      };
    default:
      // A text or date box: its label, which the box's placeholder loses once something is typed.
      return { words: fieldActionLabel(field), name: null, state: null, icon: TextCursorInput };
  }
}

export interface FieldPromptProps {
  /** The field the signer is on; null draws nothing. */
  field: EsignFieldDefinition | null;
  value: FieldValue | undefined;
}

/**
 * The active field's own words at reading size. On a phone the PDF is drawn at
 * about half size, so the sentence a resident ticks and a box's printed label
 * are a few pixels tall; this says them again where they can be read. While an
 * on-screen keyboard is open it sits directly above it.
 */
export function FieldPrompt({ field, value }: FieldPromptProps) {
  const inset = useKeyboardInset();
  if (!field) return null;
  const prompt = promptFor(field, value);
  const Icon = prompt.icon;
  const details = [prompt.name, prompt.state, field.required ? 'Required' : 'Optional'].filter(Boolean);
  // ponytail: the lifted strip can cover a box at the very bottom of the visible area
  // while the keyboard is up. Trigger: a signer reports the box they are typing in is hidden.
  // ponytail: in the footer it adds about 90px on a 375x667 phone, leaving less of the
  // page in view. Trigger: a signer on a small phone reports the page is hard to see.
  const lifted = inset > 0;

  return (
    <div
      data-testid="field-prompt"
      className={cn(
        'border-edge bg-surface-muted',
        // In the footer it sits above the buttons; lifted, it is the bar's own top edge.
        lifted ? 'fixed inset-x-0 z-30 border-t' : 'border-b',
      )}
      style={lifted ? { bottom: inset } : undefined}
    >
      <div className="mx-auto flex max-w-4xl items-start gap-3 px-4 py-2">
        <Icon aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-content-secondary" />
        <div className="min-w-0">
          <p className="break-words text-base font-medium leading-snug text-content">
            {prompt.words}
          </p>
          <p className="text-sm text-content-secondary">{details.join(' · ')}</p>
        </div>
      </div>
    </div>
  );
}
