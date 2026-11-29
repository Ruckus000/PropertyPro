import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DocumentsTable } from '../../src/components/documents/documents-table';

const ROWS = [
  {
    kind: 'document',
    id: 1,
    state: 'public',
    requirement: { id: 5, title: 'Current Budget', statuteReference: '§718.111(12)(a)11' },
    document: {
      id: 1,
      title: 'Budget 2026',
      categoryId: 1,
      fileName: 'budget.pdf',
      fileSize: 1024,
      mimeType: 'application/pdf',
      description: null,
      createdAt: '2026-03-01T00:00:00.000Z',
      uploadedBy: null,
    },
  },
] as never;

function renderTable(compact: boolean) {
  return render(
    <DocumentsTable
      rows={ROWS}
      isLoading={false}
      selectedId={null}
      showStatutoryColumns
      compact={compact}
      categoryNameById={new Map([[1, 'Financial']])}
      onSelectDocument={vi.fn()}
    />,
  );
}

const headers = () => screen.getAllByRole('columnheader').map((h) => h.textContent);

describe('DocumentsTable beside the inspector', () => {
  it('shows every column when no document is open', () => {
    renderTable(false);
    expect(headers()).toEqual(['Record', 'Category', 'Statutory record', 'State', 'Added']);
  });

  it('hides Category and Added below lg, header and cells, so Record keeps its room at 768', () => {
    renderTable(false);
    for (const name of ['Category', 'Added']) {
      expect(screen.getByRole('columnheader', { name })).toHaveClass('hidden', 'lg:table-cell');
    }
    expect(screen.getByText('Financial').closest('td')).toHaveClass('hidden', 'lg:table-cell');
    expect(screen.getByRole('columnheader', { name: 'Statutory record' })).toHaveClass('sm:table-cell');
  });

  it('drops Statutory record and Added, and keeps Record, Category and State, when compact', () => {
    renderTable(true);
    expect(headers()).toEqual(['Record', 'Category', 'State']);
    expect(screen.getByText('Budget 2026')).toBeTruthy();
  });
});
