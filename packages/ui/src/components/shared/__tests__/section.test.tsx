// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Section, SectionError, SectionFirstRun, SectionFooter, SectionGroup, SectionHeader, SectionLinkRow, SectionRow, SectionToolbar } from '../section';

describe('Section kit', () => {
  it('titles a section with an h2', () => {
    render(<Section><SectionHeader title="Sent alerts" description="Newest first" /></Section>);
    expect(screen.getByRole('heading', { level: 2, name: 'Sent alerts' })).toBeVisible();
    expect(screen.getByText('Newest first')).toBeVisible();
  });
  it('shows bulk actions in place of filters when something is selected', () => {
    render(<SectionToolbar filters={<span>All</span>} search={<input aria-label="Search" />} bulk={<button>Export 3</button>} />);
    expect(screen.queryByText('All')).toBeNull();
    expect(screen.getByRole('button', { name: 'Export 3' })).toBeVisible();
    expect(screen.getByLabelText('Search')).toBeVisible();
  });
  it('lets filters scroll rather than wrap', () => {
    const { container } = render(<SectionToolbar filters={<span>All</span>} />);
    expect(container.querySelector('[data-filters]')).toHaveClass('overflow-x-auto');
  });
  it('pads the filter row, so a filter pill never touches the section border', () => {
    const { container } = render(<SectionToolbar filters={<span>All</span>} />);
    expect(container.querySelector('[data-filters]')).toHaveClass('py-2');
  });
  it('drops its box when bare', () => {
    const { container } = render(<Section bare>cards</Section>);
    expect(container.firstChild).not.toHaveClass('border');
    const boxed = render(<Section>cards</Section>);
    expect(boxed.container.firstChild).toHaveClass('border');
  });
  it('puts the note left and actions right in a footer', () => {
    render(<SectionFooter note="Showing 4"><button>Load more</button></SectionFooter>);
    expect(screen.getByText('Showing 4')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Load more' })).toBeVisible();
  });
  it('makes a first-run example inert so a focusable child cannot be tabbed to while hidden', () => {
    render(<SectionFirstRun title="T" description="D" example={<button type="button">Act</button>} />);
    expect(screen.getByText('Act').closest('[aria-hidden="true"]')).toHaveAttribute('inert');
  });
  it('labels a first-run example and hides it from assistive tech', () => {
    render(<SectionFirstRun title="No packages logged yet" description="Log the first delivery." example={<p>FedEx box</p>} exampleLabel="Example of a logged package" />);
    expect(screen.getByRole('heading', { level: 3, name: 'No packages logged yet' })).toBeVisible();
    expect(screen.getByText('Example of a logged package')).toBeVisible();
    expect(screen.getByText('FedEx box').closest('[aria-hidden="true"]')).not.toBeNull();
  });
  it('renders the first-run title as h2 when asked', () => {
    render(<SectionFirstRun title="T2" description="D" headingLevel={2} />);
    expect(screen.getByRole('heading', { level: 2, name: 'T2' })).toBeVisible();
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull();
  });
  it('announces an error and retries', () => {
    const onRetry = vi.fn();
    render(<SectionError message="We couldn't load packages." onRetry={onRetry} />);
    expect(screen.getByRole('alert')).toHaveTextContent("We couldn't load packages.");
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
  it('drops a header action below the text when there is no room beside it', () => {
    render(
      <SectionHeader title="Assessments" description="Every charge this association bills." action={<button>New</button>} />,
    );
    const row = screen.getByRole('heading', { level: 2 }).parentElement!.parentElement!;
    expect(row).toHaveClass('flex-wrap');
    // Several buttons wrap inside the action box instead of running past the section.
    expect(screen.getByRole('button', { name: 'New' }).parentElement).not.toHaveClass('shrink-0');
    // Without a floor the description would shrink to a column before wrapping.
    expect(screen.getByRole('heading', { level: 2 }).parentElement).toHaveClass('flex-1', 'basis-60');
  });
  it('keeps a short title beside its action when there is no description', () => {
    render(<SectionHeader title="Payments" action={<button>New</button>} />);
    expect(screen.getByRole('heading', { level: 2 }).parentElement).not.toHaveClass('basis-60');
  });
  it('says an error with an icon and a leading word, not with colour alone', () => {
    const { container } = render(<SectionError message="We couldn't load packages." />);
    expect(screen.getByRole('alert')).toHaveTextContent("Error: We couldn't load packages.");
    expect(screen.getByText('Error:')).toBeVisible();
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText("We couldn't load packages.")).toBeVisible();
  });
  it('drops Try again below a long error message on a narrow screen', () => {
    render(<SectionError message="We couldn't load packages." onRetry={() => {}} />);
    expect(screen.getByRole('alert')).toHaveClass('flex-wrap');
  });
});

describe('Settings row parts', () => {
  it('puts the id on the section heading', () => {
    render(<Section><SectionHeader id="x" title="Billing" /></Section>);
    const h = screen.getByRole('heading', { level: 2, name: 'Billing' });
    expect(h).toHaveAttribute('id', 'x');
    expect(h).toHaveClass('scroll-mt-6');
  });
  it('keeps an inline control on the label line', () => {
    render(<SectionRow label="Quiet" control={<button>Go</button>} inlineControl />);
    const line = screen.getByRole('button', { name: 'Go' }).parentElement!.parentElement!;
    expect(line).toHaveClass('items-center', 'justify-between');
    expect(line).not.toHaveClass('flex-col');
    expect(screen.getByRole('button', { name: 'Go' })).toBeVisible();
  });
  it('stacks a non-inline control under its label on narrow boxes', () => {
    render(<SectionRow label="Quiet" description="d" control={<button>Go</button>} />);
    const line = screen.getByRole('button', { name: 'Go' }).parentElement!.parentElement!;
    expect(line).toHaveClass('flex-col');
    expect(line).not.toHaveClass('items-center');
    expect(screen.getByText('d')).toBeVisible();
  });
  it('renders a group title as an h3 with its description id', () => {
    render(<SectionGroup title="Email" titleId="t" description="Sent" descriptionId="d"><SectionRow label="A" /></SectionGroup>);
    expect(screen.getByRole('heading', { level: 3, name: 'Email' })).toHaveAttribute('id', 't');
    expect(screen.getByText('Sent')).toHaveAttribute('id', 'd');
  });
  it('renders a link row as a plain anchor by default', () => {
    render(<SectionLinkRow href="/a" title="Roles" description="Who can do what" />);
    const a = screen.getByRole('link', { name: /Roles/ });
    expect(a).toHaveAttribute('href', '/a');
    expect(a.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
  it('renders a link row through the given link component', () => {
    const Custom = ({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) => (
      <a data-custom="1" href={href} className={className}>{children}</a>
    );
    render(<SectionLinkRow href="/a" title="Roles" description="d" linkComponent={Custom} />);
    expect(screen.getByRole('link', { name: /Roles/ })).toHaveAttribute('data-custom', '1');
  });
  it('lets footer buttons wrap', () => {
    render(<SectionFooter note="n"><button>One</button><button>Two</button></SectionFooter>);
    expect(screen.getByRole('button', { name: 'One' }).parentElement).toHaveClass('flex-wrap');
  });
  it('stacks the note above the buttons below sm', () => {
    const { container } = render(<SectionFooter note="n"><button>One</button></SectionFooter>);
    expect(container.firstChild).toHaveClass('flex-col', 'sm:flex-row');
    expect(container.firstChild!.firstChild).toHaveTextContent('n');
  });
  it('keeps a noteless footer end-aligned with no empty note element', () => {
    const { container } = render(<SectionFooter><button>One</button></SectionFooter>);
    expect(container.firstChild).toHaveClass('justify-end');
    expect(container.firstChild).not.toHaveClass('flex-col');
    expect(container.firstChild!.childNodes).toHaveLength(1);
    expect(container.querySelector('span')).toBeNull();
  });
});
