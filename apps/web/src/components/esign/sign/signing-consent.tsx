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
    <section className="mx-auto mb-6 w-full max-w-4xl px-4" aria-label="Consent">
      <label className="flex cursor-pointer items-start gap-3 rounded-md border bg-surface-card p-4">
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
