/**
 * The signature dialog (signature_pad, tabs, the image encoder) is needed only
 * once a signer taps a field, so it must not be part of what the signing page
 * has to download before it can draw. It is fetched as soon as the page is up,
 * so the first tap does not wait for it.
 */
import { render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

const capture = vi.hoisted(() => ({ requested: 0 }));

vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }));
vi.mock('next/navigation', () => ({
  useParams: () => ({ submissionExternalId: 'sub-1', slug: 'abc' }),
}));
vi.mock('@/components/esign/signature-capture', () => {
  capture.requested += 1;
  return { SignatureCapture: () => null };
});

describe('what the signing page downloads', () => {
  it('leaves the signature dialog out of the page itself, then fetches it without waiting for a tap', async () => {
    const { default: SigningPage } = await import('../../src/app/sign/[submissionExternalId]/[slug]/page');
    expect(capture.requested).toBe(0);

    // The request never answers: the fetch of the dialog must not wait for it.
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})));
    const view = render(
      <QueryClientProvider client={new QueryClient()}>
        <SigningPage />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(capture.requested).toBe(1));
    view.unmount();
    vi.unstubAllGlobals();
  });
});
