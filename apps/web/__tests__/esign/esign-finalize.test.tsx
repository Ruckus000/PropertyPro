/**
 * A request whose signatures are saved but whose signed document is not:
 * when it says so, and what the button does.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { filingReason, finalizeReason, isStuckRequest } from '@/lib/esign/finalize-reason';

const { mutateMock, toastSuccess, toastError, hookState } = vi.hoisted(() => ({
  mutateMock: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  hookState: { isPending: false },
}));

vi.mock('sonner', () => ({ toast: { success: toastSuccess, error: toastError } }));
vi.mock('@/hooks/use-esign-submissions', () => ({
  useFinalizeEsignSubmission: () => ({ mutate: mutateMock, isPending: hookState.isPending }),
}));

import { FinalizeBanner } from '@/components/esign/finalize-banner';

const NOW = new Date('2026-12-01T12:00:00Z').getTime();
const minutesAgo = (n: number) => new Date(NOW - n * 60_000).toISOString();

describe('finalizeReason', () => {
  const signed = [{ status: 'completed' }, { status: 'completed' }];

  it('explains a failed finish, and says the signatures are safe', () => {
    const reason = finalizeReason({ status: 'processing_failed', updatedAt: minutesAgo(1) }, signed, NOW);
    expect(reason).toMatch(/could not be finished/);
    expect(reason).toMatch(/signatures are saved/);
  });

  it('offers it for a finish stuck over two minutes, not before', () => {
    expect(finalizeReason({ status: 'processing', updatedAt: minutesAgo(3) }, signed, NOW)).toMatch(
      /taking longer than it should/,
    );
    expect(finalizeReason({ status: 'processing', updatedAt: minutesAgo(1) }, signed, NOW)).toBeNull();
  });

  it('offers it when everyone has signed but the request is still pending', () => {
    expect(finalizeReason({ status: 'pending', updatedAt: minutesAgo(9) }, signed, NOW)).toMatch(
      /never finished/,
    );
  });

  it('stays quiet for a request that is simply waiting, or already done', () => {
    expect(
      finalizeReason({ status: 'pending', updatedAt: minutesAgo(9) }, [{ status: 'completed' }, { status: 'pending' }], NOW),
    ).toBeNull();
    expect(finalizeReason({ status: 'pending', updatedAt: minutesAgo(9) }, [], NOW)).toBeNull();
    expect(finalizeReason({ status: 'completed', updatedAt: minutesAgo(90) }, signed, NOW)).toBeNull();
  });

  it('still offers it when everyone signed and the request has since been marked expired', () => {
    expect(
      finalizeReason({ status: 'pending', effectiveStatus: 'expired', updatedAt: minutesAgo(9) }, signed, NOW),
    ).toMatch(/never finished/);
  });

  it('does not offer it for an expired request that was not fully signed', () => {
    expect(
      finalizeReason(
        { status: 'pending', effectiveStatus: 'expired', updatedAt: minutesAgo(9) },
        [{ status: 'completed' }, { status: 'pending' }],
        NOW,
      ),
    ).toBeNull();
  });

  it('knows a request that can never finish on its own', () => {
    expect(isStuckRequest({ status: 'processing_failed', updatedAt: minutesAgo(1) }, NOW)).toBe(true);
    expect(isStuckRequest({ status: 'processing', updatedAt: minutesAgo(3) }, NOW)).toBe(true);
    expect(isStuckRequest({ status: 'processing', updatedAt: minutesAgo(1) }, NOW)).toBe(false);
    expect(isStuckRequest({ status: 'pending', updatedAt: minutesAgo(30) }, NOW)).toBe(false);
  });
});

describe('filingReason', () => {
  it('offers filing for a completed request not in Documents', () => {
    expect(filingReason({ status: 'completed', linkedDocumentId: null })).toMatch(/not filed in Documents/);
  });

  it('stays quiet once it is filed, and for a request that is not complete', () => {
    expect(filingReason({ status: 'completed', linkedDocumentId: 12 })).toBeNull();
    expect(filingReason({ status: 'pending', linkedDocumentId: null })).toBeNull();
    expect(filingReason({ status: 'processing_failed', linkedDocumentId: null })).toBeNull();
  });
});

describe('FinalizeBanner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hookState.isPending = false;
  });

  it('shows the reason and a Finish the document button', () => {
    render(<FinalizeBanner communityId={1} submissionId={9} reason="Everyone has signed." />);
    expect(screen.getByRole('alert').textContent).toContain('Everyone has signed.');
    expect(screen.getByRole('button', { name: 'Finish the document' })).toBeDefined();
  });

  it('runs the finish for this request and says it worked', async () => {
    mutateMock.mockImplementation((_id, opts) => opts.onSuccess({ status: 'completed' }));
    render(<FinalizeBanner communityId={1} submissionId={9} reason="r" />);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Finish the document' }));

    expect(mutateMock).toHaveBeenCalledWith(9, expect.any(Object));
    expect(toastSuccess).toHaveBeenCalledWith('The signed document is ready.');
    expect(toastError).not.toHaveBeenCalled();
  });

  it.each(['processing_failed', 'processing', 'pending'])(
    'does not claim success when the request answers %s',
    async (status) => {
      mutateMock.mockImplementation((_id, opts) => opts.onSuccess({ status }));
      render(<FinalizeBanner communityId={1} submissionId={9} reason="r" />);

      await userEvent.setup().click(screen.getByRole('button', { name: 'Finish the document' }));

      expect(toastSuccess).not.toHaveBeenCalled();
      expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/couldn't finish the document/));
      expect(screen.getByRole('button', { name: 'Finish the document' })).toBeDefined();
    },
  );

  it('says what went wrong when it fails', async () => {
    mutateMock.mockImplementation((_id, opts) => opts.onError(new Error('boom')));
    render(<FinalizeBanner communityId={1} submissionId={9} reason="r" />);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Finish the document' }));

    await waitFor(() => expect(toastError).toHaveBeenCalled());
  });

  it('disables the button while it runs', () => {
    hookState.isPending = true;
    render(<FinalizeBanner communityId={1} submissionId={9} reason="r" />);
    expect(screen.getByRole('button', { name: 'Finish the document' })).toBeDisabled();
  });

  it('files a completed request in Documents and says so', async () => {
    mutateMock.mockImplementation((_id, opts) => opts.onSuccess({ status: 'completed' }));
    render(<FinalizeBanner communityId={1} submissionId={9} reason="r" step="file" />);

    expect(screen.getByRole('alert').textContent).toContain('Not filed in Documents');
    await userEvent.setup().click(screen.getByRole('button', { name: 'File in Documents' }));

    expect(mutateMock).toHaveBeenCalledWith(9, expect.any(Object));
    expect(toastSuccess).toHaveBeenCalledWith('Filed in Documents.');
  });
});
