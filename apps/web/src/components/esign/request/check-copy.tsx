'use client';

/**
 * The signed file's SHA-256, and a way to check a copy against it. The copy is
 * hashed in this browser and never uploaded: nothing about it leaves the device
 * or is stored.
 */
import { useId, useState } from 'react';
import { Card } from '@/components/ui/card';
import { StatusGlyph } from '@propertypro/ui/components/shared/status-glyph';

type Result = { state: 'match' | 'different' | 'error'; fileName: string } | null;

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function CheckCopy({ documentHash }: { documentHash: string }) {
  const inputId = useId();
  const [result, setResult] = useState<Result>(null);
  const [checking, setChecking] = useState(false);

  async function check(file: File | undefined) {
    if (!file) return;
    setChecking(true);
    try {
      const hash = await sha256Hex(await file.arrayBuffer());
      setResult({ state: hash === documentHash.toLowerCase() ? 'match' : 'different', fileName: file.name });
    } catch {
      setResult({ state: 'error', fileName: file.name });
    } finally {
      setChecking(false);
    }
  }

  return (
    <Card className="p-4">
      <h2 className="text-sm font-medium text-content mb-2">Check a copy</h2>
      <p className="text-sm text-content-secondary">
        SHA-256 of the signed document PropertyPro created:
      </p>
      <p className="mt-1 break-all font-mono text-sm text-content">{documentHash}</p>
      <label htmlFor={inputId} className="mt-3 block text-sm font-medium text-content">
        Choose a PDF to compare
      </label>
      <input
        id={inputId}
        type="file"
        accept="application/pdf,.pdf"
        disabled={checking}
        onChange={(event) => {
          void check(event.target.files?.[0]);
          // Choosing the same file again must check it again.
          event.target.value = '';
        }}
        className="mt-1 block w-full text-sm text-content-secondary file:mr-3 file:min-h-11 file:rounded-md file:border file:border-edge-control file:bg-surface-card file:px-3 file:text-sm file:text-content md:file:min-h-8"
      />
      <p className="mt-1 text-sm text-content-secondary">The file stays on this device. Nothing is uploaded or kept.</p>
      <div role="status" aria-live="polite" className="mt-2 text-sm">
        {checking ? 'Checking...' : null}
        {!checking && result?.state === 'match' ? (
          <StatusGlyph kind="done" label={`${result.fileName} is the signed document, unchanged.`} />
        ) : null}
        {!checking && result?.state === 'different' ? (
          <StatusGlyph
            kind="attention"
            label={`${result.fileName} does not match. It is a different file, or it was changed after signing.`}
          />
        ) : null}
        {!checking && result?.state === 'error' ? (
          <StatusGlyph kind="attention" label={`We could not read ${result.fileName}. Try again.`} />
        ) : null}
      </div>
    </Card>
  );
}
