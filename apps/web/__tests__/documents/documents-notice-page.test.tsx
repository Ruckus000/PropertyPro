import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DocumentsNoticePage } from '../../src/components/documents/documents-notice-page';

describe('DocumentsNoticePage', () => {
  it('keeps the Documents header and puts the message in the page frame', () => {
    render(
      <DocumentsNoticePage>
        <p>Invalid community ID</p>
      </DocumentsNoticePage>,
    );
    const frame = document.querySelector('[data-page-template="focus"]') as HTMLElement;
    expect(frame).not.toBeNull();
    const h1 = screen.getByRole('heading', { level: 1, name: 'Documents' });
    expect(frame.contains(h1)).toBe(true);
    expect(frame.contains(screen.getByText('Invalid community ID'))).toBe(true);
  });
});
