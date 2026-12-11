'use client';

/** The consent text in full with its checkbox: a section under a rule, with a hit area of at least 44px. */

import type { Ref } from 'react';
import { ESIGN_CONSENT_TEXT } from '@propertypro/shared';

export function SigningConsent({
  consentRef,
  checked,
  onChange,
}: {
  consentRef: Ref<HTMLInputElement>;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <section className="order-4 border-t border-edge py-4" aria-label="Consent">
      <label className="flex min-h-11 cursor-pointer items-start gap-3">
        <input
          ref={consentRef}
          id="consent-checkbox"
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-1 h-5 w-5 rounded border-edge-strong text-interactive focus-visible:ring-2 focus-visible:ring-focus"
        />
        <span className="text-sm leading-relaxed text-content-secondary">{ESIGN_CONSENT_TEXT}</span>
      </label>
    </section>
  );
}
