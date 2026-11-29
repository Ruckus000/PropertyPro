/**
 * Status words and the Expires cell on the requests table.
 *
 * Status is a `StatusGlyph` with its word in sentence case (not an uppercase
 * badge), every status the API can send maps to a kind, and a countdown is
 * shown only while a request can still be signed.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { ESIGN_SIGNER_STATUSES, ESIGN_SUBMISSION_STATUSES } from '@propertypro/shared';
import type { EsignRequest } from '@/lib/esign/submission-status';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/esign',
  useSearchParams: () => new URLSearchParams('communityId=3'),
}));
vi.mock('@/hooks/use-esign-submissions', () => ({
  useSendEsignReminder: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/hooks/use-esign-templates', () => ({
  useEsignTemplates: () => ({
    data: [
      {
        id: 1,
        name: 'Proxy form',
        description: null,
        templateType: 'proxy',
        status: 'active',
        fieldsSchema: { fields: [{}, {}] },
        createdAt: '2026-11-01T12:00:00Z',
      },
    ],
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
}));

import { RequestsView } from '@/components/esign/requests-view';
import { TemplatesView } from '@/components/esign/templates-view';
import { esignStatusGlyph } from '@/components/esign/esign-status-config';
import { describeRequestExpiry } from '@/components/esign/request-row';

const DAY = 24 * 60 * 60 * 1000;
const now = new Date('2026-11-28T12:00:00Z');

function request(over: Partial<EsignRequest> = {}): EsignRequest {
  return {
    id: 7,
    externalId: 'ext',
    messageSubject: 'Roof assessment proxy',
    templateName: 'Proxy',
    status: 'pending',
    effectiveStatus: 'pending',
    signingOrder: 'parallel',
    expiresAt: new Date(now.getTime() + 9 * DAY).toISOString(),
    completedAt: null,
    createdAt: new Date(now.getTime() - 2 * DAY).toISOString(),
    signedDocumentPath: null,
    signers: [],
    ...over,
  };
}

function renderRows(requests: EsignRequest[]) {
  return render(
    <RequestsView
      communityId={3}
      requests={requests}
      now={now}
      isLoading={false}
      isError={false}
      onRetry={vi.fn()}
    />,
  );
}

describe('esignStatusGlyph', () => {
  it('maps every submission and signer status the API can send', () => {
    for (const status of ESIGN_SUBMISSION_STATUSES) {
      const glyph = esignStatusGlyph(status);
      expect(glyph.label, status).not.toBe(status.toLowerCase() === status ? status : '');
      expect(['not-started', 'in-progress', 'attention', 'overdue', 'done']).toContain(glyph.kind);
    }
    expect(esignStatusGlyph('pending')).toEqual({ kind: 'in-progress', label: 'Pending' });
    expect(esignStatusGlyph('completed')).toEqual({ kind: 'done', label: 'Completed' });
    expect(esignStatusGlyph('cancelled')).toEqual({ kind: 'not-started', label: 'Cancelled' });
    expect(esignStatusGlyph('expired')).toEqual({ kind: 'overdue', label: 'Expired' });
    expect(esignStatusGlyph('processing_failed')).toEqual({
      kind: 'attention',
      label: 'Processing failed',
    });
    for (const status of ESIGN_SIGNER_STATUSES) {
      expect(esignStatusGlyph(status, 'signer').label.length).toBeGreaterThan(0);
    }
    expect(esignStatusGlyph('opened', 'signer').kind).toBe('in-progress');
  });

  it('keeps the raw word for an unknown status, including prototype keys', () => {
    expect(esignStatusGlyph('on_hold')).toEqual({ kind: 'not-started', label: 'on_hold' });
    expect(esignStatusGlyph('constructor').label).toBe('constructor');
  });
});

describe('describeRequestExpiry', () => {
  it('counts down only while the request can still be signed', () => {
    expect(describeRequestExpiry(request(), now)?.label).toBe('9 days left');
    expect(describeRequestExpiry(request({ effectiveStatus: 'processing' }), now)?.label).toBe(
      '9 days left',
    );
    expect(describeRequestExpiry(request({ effectiveStatus: 'cancelled' }), now)).toBeNull();
    expect(describeRequestExpiry(request({ effectiveStatus: 'declined' }), now)).toBeNull();
  });

  it('says when a completed request was signed, or nothing without a date', () => {
    const signed = describeRequestExpiry(
      request({ effectiveStatus: 'completed', completedAt: '2026-11-20T12:00:00Z' }),
      now,
    );
    expect(signed?.label).toMatch(/^Signed /);
    expect(describeRequestExpiry(request({ effectiveStatus: 'completed' }), now)).toBeNull();
  });

  it('keeps "Expired N days ago" for an expired request', () => {
    const expired = request({
      effectiveStatus: 'expired',
      expiresAt: new Date(now.getTime() - 3 * DAY).toISOString(),
    });
    expect(describeRequestExpiry(expired, now)?.label).toBe('Expired 3 days ago');
  });
});

describe('the requests table', () => {
  it('shows no countdown on a cancelled or completed row', () => {
    renderRows([
      request({ id: 1, messageSubject: 'Cancelled one', effectiveStatus: 'cancelled' }),
      request({ id: 2, messageSubject: 'Done one', effectiveStatus: 'completed' }),
    ]);
    expect(screen.queryByText(/days left/)).toBeNull();
    // The filter pills carry the same words, so read the table itself.
    const table = within(screen.getByRole('region', { name: 'Signature requests' }));
    expect(table.getByText('Cancelled')).toBeDefined();
    expect(table.getByText('Completed')).toBeDefined();
  });

  it('paints the status word as a glyph label, not an uppercase badge', () => {
    renderRows([request({ effectiveStatus: 'cancelled' })]);
    const word = within(screen.getByRole('region', { name: 'Signature requests' })).getByText('Cancelled');
    expect(word.closest('[class*="uppercase"]')).toBeNull();
  });

  it('folds the Signatures column away below sm', () => {
    renderRows([request()]);
    const head = screen.getByRole('columnheader', { name: 'Signatures' });
    expect(head.className).toContain('hidden');
    expect(head.className).toContain('sm:table-cell');
  });

  it('lets the pills wrap and puts the search in the same toolbar', () => {
    renderRows([request()]);
    const search = screen.getByRole('searchbox', { name: 'Filter by document or signer' });
    const pills = screen.getByRole('button', { name: /^All/ }).parentElement!;
    expect(pills.className).not.toContain('w-max');
    expect(pills.className).toContain('flex-wrap');
    expect(search.closest('label')!.className).toContain('w-full');
  });
});

describe('the templates table', () => {
  it('drops to Name and Status below sm, with the rest in a meta line', () => {
    render(<TemplatesView communityId={3} />);
    for (const name of ['Type', 'Fields', 'Created']) {
      expect(screen.getByRole('columnheader', { name }).className).toContain('hidden');
    }
    expect(screen.getByRole('columnheader', { name: 'Name' }).className).not.toContain('hidden');
    expect(screen.getByRole('columnheader', { name: 'Status' }).className).not.toContain('hidden');

    const row = screen.getByRole('link', { name: 'Proxy form' }).closest('td')!;
    expect(within(row).getByText(/Proxy · 2 fields/)).toBeDefined();
    expect(screen.getByText('Active')).toBeDefined();
  });
});
