import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';

const {
  usePortfolioTemplatesMock,
  useCreateTemplateMock,
  useRenameTemplateMock,
  useDeleteTemplateMock,
  useApplyTemplateMock,
} = vi.hoisted(() => ({
  usePortfolioTemplatesMock: vi.fn(),
  useCreateTemplateMock: vi.fn(),
  useRenameTemplateMock: vi.fn(),
  useDeleteTemplateMock: vi.fn(),
  useApplyTemplateMock: vi.fn(),
}));

vi.mock('@/hooks/use-portfolio-templates', () => ({
  usePortfolioTemplates: usePortfolioTemplatesMock,
  useCreateTemplate: useCreateTemplateMock,
  useRenameTemplate: useRenameTemplateMock,
  useDeleteTemplate: useDeleteTemplateMock,
  useApplyTemplate: useApplyTemplateMock,
}));

import { PortfolioTemplatesManager } from '@/components/pm/portfolio/PortfolioTemplatesManager';
import { ApiRequestError } from '@/lib/api/request-json';

const COMMUNITIES = [
  { communityId: 1, name: 'Sunset Condos' },
  { communityId: 2, name: 'Palm Shores' },
];

const TEMPLATE = {
  id: 11,
  name: 'Coastal',
  siteLogoPath: 'portfolio-templates/11/site-logo.webp',
  createdAt: '2026-02-03T12:00:00.000Z',
  updatedAt: '2026-02-03T12:00:00.000Z',
  branding: { primaryColor: '#111' },
};

function mutation(overrides: Record<string, unknown> = {}) {
  return { mutate: vi.fn(), reset: vi.fn(), isPending: false, isError: false, error: null, ...overrides };
}

beforeEach(() => {
  vi.clearAllMocks();
  usePortfolioTemplatesMock.mockReturnValue({ data: [TEMPLATE], isLoading: false, isError: false });
  useCreateTemplateMock.mockReturnValue(mutation());
  useRenameTemplateMock.mockReturnValue(mutation());
  useDeleteTemplateMock.mockReturnValue(mutation());
  useApplyTemplateMock.mockReturnValue(mutation());
});

describe('PortfolioTemplatesManager', () => {
  it('plan-locked: says what the plan unlocks and links Upgrade now to change-plan for the first community', () => {
    render(<PortfolioTemplatesManager hasAccess={false} communities={COMMUNITIES} />);
    const upsell = screen.getByTestId('portfolio-upsell');
    expect(within(upsell).getByText('Portfolio templates come with Operations Plus')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Upgrade now' })).toHaveAttribute(
      'href',
      '/settings/billing/change-plan?communityId=1',
    );
    expect(screen.queryByTestId('templates-list')).not.toBeInTheDocument();
  });

  it('plan-locked with no managed community: no Upgrade now button', () => {
    render(<PortfolioTemplatesManager hasAccess={false} communities={[]} />);
    expect(screen.getByTestId('portfolio-upsell')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Upgrade now' })).not.toBeInTheDocument();
  });

  it('a failed load says so with Try again, and never claims there are no templates', () => {
    const refetch = vi.fn();
    usePortfolioTemplatesMock.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch });
    render(<PortfolioTemplatesManager hasAccess communities={COMMUNITIES} />);
    expect(screen.getByRole('alert')).toHaveTextContent(/couldn.t load your templates/i);
    expect(screen.queryByText(/no templates yet/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId('templates-empty')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('a failed load that also carries stale empty data still never says "No templates yet"', () => {
    usePortfolioTemplatesMock.mockReturnValue({ data: [], isLoading: false, isError: true, refetch: vi.fn() });
    render(<PortfolioTemplatesManager hasAccess communities={COMMUNITIES} />);
    expect(screen.queryByText(/no templates yet/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('shows the created date in a fixed short format', () => {
    render(<PortfolioTemplatesManager hasAccess communities={COMMUNITIES} />);
    expect(screen.getByTestId('templates-list')).toHaveTextContent('Logo included');
    expect(screen.getByTestId('templates-list')).toHaveTextContent('Created Feb 3, 2026');
  });

  it('shows a loading skeleton under the real section title', () => {
    usePortfolioTemplatesMock.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    const { container } = render(<PortfolioTemplatesManager hasAccess communities={COMMUNITIES} />);
    expect(screen.getByRole('heading', { name: 'Your templates' })).toBeInTheDocument();
    expect(container.querySelectorAll('[aria-hidden="true"] .animate-pulse').length).toBeGreaterThan(0);
    expect(screen.queryByText(/no templates/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId('templates-list')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your templates' }).closest('section')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Loading templates');
  });

  it('a template with no logo says "No logo"', () => {
    usePortfolioTemplatesMock.mockReturnValue({
      data: [{ ...TEMPLATE, siteLogoPath: null }],
      isLoading: false,
      isError: false,
    });
    render(<PortfolioTemplatesManager hasAccess communities={COMMUNITIES} />);
    expect(screen.getByTestId('templates-list')).toHaveTextContent('No logo');
    expect(screen.getByTestId('templates-list')).not.toHaveTextContent('Logo included');
  });

  it('rename: focus goes to the field, Cancel returns it to Rename, the row is replaced', () => {
    render(<PortfolioTemplatesManager hasAccess communities={COMMUNITIES} />);
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    const input = screen.getByLabelText('New template name');
    expect(input).toHaveFocus();
    expect(input.closest('p')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Rename' })).toHaveFocus();
  });

  it('a failed rename says so inside the editor', () => {
    useRenameTemplateMock.mockReturnValue(
      // What the hook throws for a server refusal (portfolio-templates-failure-words.test.tsx).
      mutation({ isError: true, error: new ApiRequestError('Name already in use', { status: 409 }) }),
    );
    render(<PortfolioTemplatesManager hasAccess communities={COMMUNITIES} />);
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Name already in use');
  });

  it('a failed delete names the template', () => {
    useDeleteTemplateMock.mockReturnValue(mutation({ isError: true, error: new Error('boom') }));
    render(<PortfolioTemplatesManager hasAccess communities={COMMUNITIES} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete template' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Coastal');
  });

  it('apply results are announced once: the glyph is hidden from assistive tech', () => {
    const apply = mutation({
      mutate: vi.fn((_v, opts: { onSuccess: (r: unknown) => void }) =>
        opts.onSuccess([{ communityId: 1, communityName: 'Sunset Condos', status: 'applied' }]),
      ),
    });
    useApplyTemplateMock.mockReturnValue(apply);
    render(<PortfolioTemplatesManager hasAccess communities={COMMUNITIES} />);
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    fireEvent.click(screen.getAllByRole('checkbox')[0]!);
    fireEvent.click(screen.getByRole('button', { name: /apply to 1 community/i }));
    fireEvent.click(screen.getByRole('button', { name: /confirm — replace branding/i }));
    const results = screen.getByTestId('apply-results');
    const labels = Array.from(results.querySelectorAll('.sr-only')).filter(
      (e) => !e.closest('[aria-hidden="true"]'),
    );
    expect(labels).toHaveLength(0);
  });

  it('after a successful apply the confirm is disarmed, so one click cannot apply twice', () => {
    const apply = mutation({
      mutate: vi.fn((_v, opts: { onSuccess: (r: unknown) => void }) =>
        opts.onSuccess([{ communityId: 1, communityName: 'Sunset Condos', status: 'applied' }]),
      ),
    });
    useApplyTemplateMock.mockReturnValue(apply);
    render(<PortfolioTemplatesManager hasAccess communities={COMMUNITIES} />);
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    fireEvent.click(screen.getAllByRole('checkbox')[0]!);
    fireEvent.click(screen.getByRole('button', { name: /apply to 1 community/i }));
    fireEvent.click(screen.getByRole('button', { name: /confirm — replace branding/i }));
    expect(screen.getByTestId('apply-results')).toHaveTextContent('Sunset Condos — Applied');
    expect(screen.queryByRole('button', { name: /confirm — replace branding/i })).not.toBeInTheDocument();
    expect(apply.mutate).toHaveBeenCalledTimes(1);
  });

  it('shows the empty state', () => {
    usePortfolioTemplatesMock.mockReturnValue({ data: [], isLoading: false, isError: false });
    render(<PortfolioTemplatesManager hasAccess communities={COMMUNITIES} />);
    expect(screen.getByTestId('templates-empty')).toBeInTheDocument();
  });

  it('lists templates and disables Save until a name is entered', () => {
    const create = mutation();
    useCreateTemplateMock.mockReturnValue(create);
    render(<PortfolioTemplatesManager hasAccess communities={COMMUNITIES} />);

    expect(screen.getByTestId('templates-list')).toBeInTheDocument();
    const saveBtn = screen.getByRole('button', { name: /save as template/i });
    expect(saveBtn).toBeDisabled();

    fireEvent.change(screen.getByTestId('create-name'), { target: { value: 'Coastal' } });
    expect(saveBtn).not.toBeDisabled();
    fireEvent.click(saveBtn);
    expect(create.mutate).toHaveBeenCalledWith(
      { communityId: 1, name: 'Coastal' },
      expect.anything(),
    );
  });

  it('runs the apply flow: open panel → select → confirm → apply', () => {
    const apply = mutation();
    useApplyTemplateMock.mockReturnValue(apply);
    render(<PortfolioTemplatesManager hasAccess communities={COMMUNITIES} />);

    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(screen.getByTestId('apply-panel')).toBeInTheDocument();

    // select both communities (checkboxes)
    const checkboxes = screen.getAllByRole('checkbox');
    fireEvent.click(checkboxes[0]!);
    fireEvent.click(checkboxes[1]!);

    fireEvent.click(screen.getByRole('button', { name: /apply to 2 communities/i }));
    // confirm step
    fireEvent.click(screen.getByRole('button', { name: /confirm — replace branding/i }));

    expect(apply.mutate).toHaveBeenCalledWith(
      { id: 11, communityIds: [1, 2] },
      expect.anything(),
    );
  });

  it('says when part of a template was left out of an applied community', () => {
    const apply = mutation({
      mutate: vi.fn((_vars, opts: { onSuccess: (r: unknown) => void }) =>
        opts.onSuccess([
          { communityId: 1, communityName: 'Sunset Condos', status: 'applied' },
          {
            communityId: 2,
            communityName: 'Palm Shores',
            status: 'applied',
            notes: ["Custom colours skipped: this community's plan doesn't include them"],
          },
        ]),
      ),
    });
    useApplyTemplateMock.mockReturnValue(apply);
    render(<PortfolioTemplatesManager hasAccess communities={COMMUNITIES} />);

    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    const checkboxes = screen.getAllByRole('checkbox');
    fireEvent.click(checkboxes[0]!);
    fireEvent.click(checkboxes[1]!);
    fireEvent.click(screen.getByRole('button', { name: /apply to 2 communities/i }));
    // The confirm step warns that unpublished design changes are replaced.
    expect(screen.getByText(/replaces any unpublished design changes/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /confirm — replace branding/i }));

    const results = screen.getByTestId('apply-results');
    expect(results).toHaveTextContent('Sunset Condos — Applied');
    expect(results).toHaveTextContent(
      "Palm Shores — Applied. Custom colours skipped: this community's plan doesn't include them",
    );
  });

  it('delete asks first; only the confirm calls mutate', () => {
    const del = mutation();
    useDeleteTemplateMock.mockReturnValue(del);
    render(<PortfolioTemplatesManager hasAccess communities={COMMUNITIES} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(del.mutate).not.toHaveBeenCalled();
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Delete Coastal?');
    expect(dialog).toHaveTextContent(/cannot be undone/i);
    expect(dialog).toHaveTextContent(/keep their branding/i);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(del.mutate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete template' }));
    expect(del.mutate).toHaveBeenCalledTimes(1);
    expect(del.mutate).toHaveBeenCalledWith(11, expect.objectContaining({ onSuccess: expect.any(Function) }));
  });

  it('a failed apply result stands out in danger; an applied one stays quiet', () => {
    const apply = mutation({
      mutate: vi.fn((_v, opts: { onSuccess: (r: unknown) => void }) =>
        opts.onSuccess([
          { communityId: 1, communityName: 'Sunset Condos', status: 'applied' },
          { communityId: 2, communityName: 'Palm Shores', status: 'failed', reason: 'Trial ended' },
        ]),
      ),
    });
    useApplyTemplateMock.mockReturnValue(apply);
    render(<PortfolioTemplatesManager hasAccess communities={COMMUNITIES} />);
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    fireEvent.click(screen.getAllByRole('checkbox')[0]!);
    fireEvent.click(screen.getByRole('button', { name: /apply to 1 community/i }));
    fireEvent.click(screen.getByRole('button', { name: /confirm — replace branding/i }));
    const [ok, failed] = Array.from(screen.getByTestId('apply-results').querySelectorAll('li'));
    expect(failed).toHaveClass('text-status-danger');
    expect(failed).toHaveTextContent('Palm Shores — Failed: Trial ended');
    expect(ok).not.toHaveClass('text-status-danger');
  });

  it('opening another row\u2019s editor keeps focus in it when the first editor closes', () => {
    usePortfolioTemplatesMock.mockReturnValue({
      data: [TEMPLATE, { ...TEMPLATE, id: 12, name: 'Harbor' }],
      isLoading: false,
      isError: false,
    });
    render(<PortfolioTemplatesManager hasAccess communities={COMMUNITIES} />);
    // Row B (second) opens its editor first, then row A's Rename is pressed.
    fireEvent.click(screen.getAllByRole('button', { name: 'Rename' })[1]!);
    fireEvent.click(screen.getAllByRole('button', { name: 'Rename' })[0]!);
    const fields = screen.getAllByLabelText('New template name');
    expect(fields).toHaveLength(1); // one editor open at a time
    expect(fields[0]).toHaveFocus();
    expect(fields[0]).toHaveValue('Coastal');
  });

  it('after a confirmed delete, focus moves to the templates section, not the page body', async () => {
    const del = mutation({
      // The server answers after Radix has closed the dialog and handed focus back.
      mutate: vi.fn((_id, opts: { onSuccess: () => void }) => {
        setTimeout(() => opts.onSuccess(), 50);
      }),
    });
    useDeleteTemplateMock.mockReturnValue(del);
    render(<PortfolioTemplatesManager hasAccess communities={COMMUNITIES} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete template' }));
    const section = screen.getByRole('heading', { name: 'Your templates' }).closest('[tabindex="-1"]');
    await waitFor(() => expect(section).toHaveFocus());
  });

  it('Close in the apply panel is a quiet ghost button, not a coral link', () => {
    render(<PortfolioTemplatesManager hasAccess communities={COMMUNITIES} />);
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(screen.getByRole('button', { name: 'Close' })).not.toHaveClass('text-interactive');
  });
});
