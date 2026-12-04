/**
 * The authoring pages sit on the page kit: one painted h1 with the real header
 * in every state, Publish as the only filled primary, and the new-draft screen
 * still creating exactly one draft (StrictMode included).
 */
import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const { draftState, createMock, replaceMock, flushMock, publishMock, publishState } = vi.hoisted(() => ({
  flushMock: vi.fn(),
  publishMock: vi.fn(),
  publishState: { isPending: false },
  draftState: { isLoading: false, error: null as Error | null, data: null as unknown },
  createMock: vi.fn(),
  replaceMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: replaceMock }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('next/dynamic', () => ({ default: () => () => null }));
vi.mock('@/components/documents/author/document-link-picker', () => ({
  DocumentLinkPicker: () => null,
}));
vi.mock('@/hooks/use-document-draft', () => ({
  isRefusal: () => false,
  useDocumentDraft: () => draftState,
  useAutosave: () => ({ schedule: vi.fn(), flush: flushMock, isSaving: false, error: null }),
  useUploadDraftImage: () => ({ mutateAsync: vi.fn() }),
  usePublishDocumentDraft: () => ({ mutateAsync: publishMock, isPending: publishState.isPending }),
  useDeleteDocumentDraft: () => ({ mutateAsync: vi.fn() }),
  useCreateDocumentDraft: () => ({ mutateAsync: createMock }),
}));

import { AuthorEditorClient } from '@/components/documents/author/author-editor-client';
import { AuthorMessagePage, AuthorNewPage } from '@/components/documents/author/author-pages';

const draft = {
  title: 'House rules',
  bodyHtml: '<p>x</p>',
  coverSheetEnabled: false,
  letterheadOptions: {},
  lastEditorId: null,
  lastEditedAt: null,
};

describe('author pages on the page kit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    draftState.isLoading = false;
    draftState.error = null;
    draftState.data = draft;
    createMock.mockResolvedValue({ id: 77 });
    publishState.isPending = false;
    flushMock.mockResolvedValue(undefined);
    publishMock.mockResolvedValue({ documentId: 1 });
  });

  it('Publish flushes autosave before the publish mutation', async () => {
    render(<AuthorEditorClient communityId={1} draftId={5} currentUserId="u" />);
    fireEvent.click(screen.getByRole('checkbox', { name: /Confirm redaction before publishing/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(publishMock).toHaveBeenCalled());
    expect(flushMock.mock.invocationCallOrder[0]!).toBeLessThan(
      publishMock.mock.invocationCallOrder[0]!,
    );
  });

  it('reads "Generating PDF…" while publishing', () => {
    publishState.isPending = true;
    render(<AuthorEditorClient communityId={1} draftId={5} currentUserId="u" />);
    expect(screen.getByRole('button', { name: 'Generating PDF…' })).toBeInTheDocument();
  });

  it('announces the autosave status in an aria-live region', () => {
    render(<AuthorEditorClient communityId={1} draftId={5} currentUserId="u" />);
    expect(screen.getByText('Not saved yet')).toHaveAttribute('aria-live', 'polite');
  });

  it('paints one h1 with the draft title; Publish is the only filled primary', () => {
    render(<AuthorEditorClient communityId={1} draftId={5} currentUserId="u" />);
    const h1s = screen.getAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent('House rules');
    expect(document.querySelector('[data-page-template="canvas"]')).not.toBeNull();

    const publish = screen.getByRole('button', { name: 'Publish' });
    expect(publish).toBeDisabled();
    const discard = screen.getByRole('button', { name: 'Discard' });
    // The primary variant is the only one with the solid interactive fill.
    expect(publish.className).toContain('bg-interactive');
    expect(discard.className).not.toMatch(/(^|\s)bg-interactive(\s|$)/);
  });

  it('keeps the real header while loading and on error', () => {
    draftState.isLoading = true;
    draftState.data = null;
    const { rerender } = render(
      <AuthorEditorClient communityId={1} draftId={5} currentUserId="u" />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Author document' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Loading draft…');

    draftState.isLoading = false;
    draftState.error = new Error('boom');
    rerender(<AuthorEditorClient communityId={1} draftId={5} currentUserId="u" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Author document' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't load this draft. boom");
  });

  it('uses the control border on the title field', () => {
    render(<AuthorEditorClient communityId={1} draftId={5} currentUserId="u" />);
    expect(screen.getByLabelText('Title').className).toContain('border-edge-control');
  });

  it('new draft: header inside a focus layout, and exactly one POST under StrictMode', async () => {
    render(
      <React.StrictMode>
        <AuthorNewPage communityId={9} sourceDocumentId={null} />
      </React.StrictMode>,
    );
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(document.querySelector('[data-page-template="focus"]')).not.toBeNull();
    expect(screen.getByText('Creating a new draft…')).toBeInTheDocument();
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/communities/9/documents/author/77'));
    expect(createMock).toHaveBeenCalledTimes(1);
  });

  it('new draft: a failed create shows the alert under the header', async () => {
    createMock.mockRejectedValue(new Error('nope'));
    render(<AuthorNewPage communityId={9} sourceDocumentId={null} />);
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't start a new draft: nope");
    expect(screen.getByRole('heading', { level: 1, name: 'Author document' })).toBeInTheDocument();
  });

  it('invalid id message sits under the real header', () => {
    render(<AuthorMessagePage message="Invalid community ID." />);
    expect(screen.getByRole('heading', { level: 1, name: 'Author document' })).toBeInTheDocument();
    expect(screen.getByText('Invalid community ID.')).toBeInTheDocument();
  });

  it('minutes: keeps its own title and seeds the draft from the meeting', async () => {
    render(<AuthorNewPage communityId={9} targetMeetingId={4} title="Author minutes" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Author minutes' })).toBeInTheDocument();
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    expect(createMock.mock.calls[0]![0]).toMatchObject({ targetMeetingId: 4, sourceDocumentId: null });
  });

  it('minutes: an invalid id message carries the custom title in the focus layout', () => {
    render(<AuthorMessagePage title="Author minutes" message="Invalid meeting ID." />);
    expect(screen.getByRole('heading', { level: 1, name: 'Author minutes' })).toBeInTheDocument();
    expect(document.querySelector('[data-page-template="focus"]')).not.toBeNull();
    expect(screen.getByText('Invalid meeting ID.')).toBeInTheDocument();
  });
});
