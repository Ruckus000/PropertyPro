/**
 * Step 3 of the builder with a real overlay, palette and panel. Only the PDF
 * viewer is stood in for (pdfjs needs a browser): it renders a "page" box whose
 * rect we control, with the overlay as its children, exactly as the real one does.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useState, type ReactNode } from 'react';
import type { EsignFieldDefinition } from '@propertypro/shared';

const viewer = vi.hoisted(() => ({ pages: 2 }));

vi.mock('next/dynamic', () => ({
  __esModule: true,
  default: () =>
    function MockPdfViewer({
      children,
      fitToWidth,
      onDocumentLoad,
    }: {
      children?: ReactNode;
      fitToWidth?: boolean;
      onDocumentLoad?: (meta: { totalPages: number }) => void;
    }) {
      useEffect(() => {
        onDocumentLoad?.({ totalPages: viewer.pages });
      }, [onDocumentLoad]);
      return (
        <div data-testid="pdf-viewer" data-fit={String(Boolean(fitToWidth))}>
          <div data-testid="page-box">{children}</div>
        </div>
      );
    },
}));

import { TemplateFieldEditor } from '@/components/esign/template-field-editor';

const ROLES = ['r-ann', 'r-bob'];
const LABELS = { 'r-ann': 'Ann Alvarez', 'r-bob': 'Bob Brown' };
const COLORS = { 'r-ann': '#2563eb', 'r-bob': '#dc2626' };

function stubRect(el: Element, rect: { left: number; top: number; width: number; height: number }) {
  el.getBoundingClientRect = () =>
    ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height, x: rect.left, y: rect.top, toJSON: () => ({}) }) as DOMRect;
}

const field = (over: Partial<EsignFieldDefinition> = {}): EsignFieldDefinition => ({
  id: 'f1',
  type: 'signature',
  signerRole: 'r-ann',
  page: 0,
  x: 10,
  y: 10,
  width: 20,
  height: 5,
  required: true,
  ...over,
});

/** The editor with the caller's state wired the way the builder wires it. */
function Harness({ initial = [], onPlace }: { initial?: EsignFieldDefinition[]; onPlace?: (i: unknown) => void }) {
  const [fields, setFields] = useState<EsignFieldDefinition[]>(initial);
  return (
    <TemplateFieldEditor
      templateName="Proxy"
      pdfUrl="https://x/y.pdf"
      signerRoles={ROLES}
      roleLabels={LABELS}
      roleColors={COLORS}
      fields={fields}
      onFieldsChange={setFields}
      onFieldPlace={(input) => {
        onPlace?.(input);
        setFields((prev) => [
          ...prev,
          {
            id: input.id,
            type: input.type,
            signerRole: input.recipientId,
            page: input.page,
            x: input.x - 10,
            y: input.y - 2,
            width: 20,
            height: 4,
            required: input.type !== 'checkbox',
          },
        ]);
      }}
    />
  );
}

beforeEach(() => {
  viewer.pages = 2;
  // jsdom has no rAF-driven focus issues, but the editor focuses after a frame.
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  });
});

describe('placing a field by clicking', () => {
  it('measures the click against the page box, not the scroll container around it', async () => {
    const placed: Array<{ x: number; y: number; type: string; recipientId: string }> = [];
    const { container } = render(<Harness onPlace={(i) => placed.push(i as never)} />);

    // The scroller is wider and taller than the page, as it is at 1440 and at 375.
    const scroller = container.querySelector('.overflow-auto') as HTMLElement;
    stubRect(scroller, { left: 0, top: 0, width: 1000, height: 1000 });
    stubRect(screen.getByTestId('field-overlay-page'), { left: 50, top: 100, width: 200, height: 400 });

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Signature' }));
    // Armed: the page is the target, and the layer says so.
    fireEvent.click(screen.getByTestId('field-overlay-page'), { clientX: 150, clientY: 300 });

    expect(placed).toHaveLength(1);
    // 50% / 50% of the page box. Against the scroller it would be 15% / 30%.
    expect(placed[0]).toMatchObject({ x: 50, y: 50, type: 'signature', recipientId: 'r-ann' });
  });

  it('renders the page fitted to its frame, so its left edge is reachable on a phone', () => {
    render(<Harness />);
    expect(screen.getByTestId('pdf-viewer')).toHaveAttribute('data-fit', 'true');
  });

  it('does nothing when the page has no measured size', async () => {
    const onPlace = vi.fn();
    render(<Harness onPlace={onPlace} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Signature' }));
    fireEvent.click(screen.getByTestId('field-overlay-page'), { clientX: 5, clientY: 5 });
    expect(onPlace).not.toHaveBeenCalled();
  });
});

describe('placing a field by keyboard', () => {
  it('places at the middle of the page on Enter, and selects it', async () => {
    const onPlace = vi.fn();
    render(<Harness onPlace={onPlace} />);
    const user = userEvent.setup();

    screen.getByRole('button', { name: 'Initials' }).focus();
    await user.keyboard('{Enter}');

    expect(onPlace).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'initials', page: 0, x: 50, y: 50, recipientId: 'r-ann' }),
    );
    const placed = screen.getByRole('button', { name: /^Initials field for Ann Alvarez/ });
    expect(placed).toHaveAttribute('aria-pressed', 'true');
    // The panel for it is open.
    expect(screen.getByRole('region', { name: 'Selected field' })).toBeDefined();
  });

  it('places on Space too', async () => {
    const onPlace = vi.fn();
    render(<Harness onPlace={onPlace} />);
    const user = userEvent.setup();
    screen.getByRole('button', { name: 'Text' }).focus();
    await user.keyboard(' ');
    expect(onPlace).toHaveBeenCalledWith(expect.objectContaining({ type: 'text', x: 50, y: 50 }));
  });

  it('does not place on a mouse click, which arms the type instead', async () => {
    const onPlace = vi.fn();
    render(<Harness onPlace={onPlace} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Text' }));
    expect(onPlace).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Text' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('the palette', () => {
  it('offers the date signed and a date to fill in as two different things', () => {
    render(<Harness />);
    expect(screen.getByRole('button', { name: 'Date signed' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Date to fill in' })).toBeDefined();
  });
});

describe('selecting, moving and removing a placed field', () => {
  it('names a field for the person it belongs to, not an id', () => {
    render(<Harness initial={[field()]} />);
    const el = screen.getByRole('button', { name: /^Signature field for Ann Alvarez/ });
    expect(el.getAttribute('aria-label')).not.toMatch(/r-ann/);
  });

  it('selects on click, which a drag handle used to swallow', async () => {
    render(<Harness initial={[field()]} />);
    const user = userEvent.setup();
    const el = screen.getByRole('button', { name: /^Signature field for Ann Alvarez/ });
    expect(el).toHaveAttribute('aria-pressed', 'false');
    await user.click(el);
    expect(el).toHaveAttribute('aria-pressed', 'true');
  });

  it.each(['{Delete}', '{Backspace}', 'x'])('removes the selected field on %s', async (key) => {
    render(<Harness initial={[field()]} />);
    const user = userEvent.setup();
    const el = screen.getByRole('button', { name: /^Signature field for Ann Alvarez/ });
    await user.click(el);
    await user.keyboard(key);
    expect(screen.queryByRole('button', { name: /^Signature field for Ann Alvarez/ })).toBeNull();
  });

  it('nudges with the arrow keys, which the drag listeners used to overwrite', async () => {
    render(<Harness initial={[field({ x: 10, y: 10 })]} />);
    const user = userEvent.setup();
    const el = screen.getByRole('button', { name: /^Signature field for Ann Alvarez/ });
    await user.click(el);
    await user.keyboard('{ArrowRight}{ArrowRight}{ArrowDown}');
    // Moved by 0.5 points each: the wrapper's left/top carry the position.
    const wrapper = el.parentElement as HTMLElement;
    expect(wrapper.style.left).toBe('11%');
    expect(wrapper.style.top).toBe('10.5%');
  });

  it('offers a Remove button that is at least 24px and is not inside the role=button', async () => {
    render(<Harness initial={[field()]} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^Signature field for Ann Alvarez/ }));

    const remove = screen.getByRole('button', { name: /^Remove Signature field for Ann Alvarez/ });
    expect(remove.className).toMatch(/\bsize-6\b/);
    expect(remove.closest('[role="button"]:not(button)')).toBeNull();

    await user.click(remove);
    expect(screen.queryByRole('button', { name: /^Signature field for Ann Alvarez/ })).toBeNull();
  });
});

describe('a recipient known only by email', () => {
  it('is written in the palette exactly as typed', () => {
    render(
      <TemplateFieldEditor
        templateName="Proxy"
        pdfUrl="https://x/y.pdf"
        signerRoles={['r-ann']}
        roleLabels={{ 'r-ann': 'ann_alvarez@example.com' }}
        roleColors={COLORS}
        fields={[]}
        onFieldsChange={() => {}}
        onFieldPlace={() => {}}
      />,
    );
    const shown = screen.getByText('ann_alvarez@example.com');
    expect(shown.className).not.toContain('capitalize');
  });
});

describe('the armed field type', () => {
  const page = () => screen.getByTestId('field-overlay-page');
  const clickPage = (clientX: number, clientY: number) => fireEvent.click(page(), { clientX, clientY });

  function armed(onPlace: (i: unknown) => void) {
    render(<Harness onPlace={onPlace} />);
    stubRect(page(), { left: 0, top: 0, width: 200, height: 400 });
    return userEvent.setup();
  }

  it('stays armed after a click places a field, so the next click places another', async () => {
    const placed: Array<{ type: string }> = [];
    const user = armed((i) => placed.push(i as never));

    await user.click(screen.getByRole('button', { name: 'Signature' }));
    clickPage(40, 40);
    clickPage(40, 200);

    expect(placed.map((p) => p.type)).toEqual(['signature', 'signature']);
    expect(screen.getByRole('button', { name: 'Signature' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('is the type picked last, whether it was picked by pointer or by keyboard', async () => {
    const placed: Array<{ type: string }> = [];
    const user = armed((i) => placed.push(i as never));

    await user.click(screen.getByRole('button', { name: 'Signature' }));
    screen.getByRole('button', { name: 'Initials' }).focus();
    await user.keyboard('{Enter}');
    clickPage(40, 200);

    expect(placed.map((p) => p.type)).toEqual(['initials', 'initials']);
    expect(screen.getByRole('button', { name: 'Signature' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('stays armed when the Escape was already used, as by a dialog closing', async () => {
    const onPlace = vi.fn();
    const user = armed(onPlace);
    await user.click(screen.getByRole('button', { name: 'Signature' }));

    // Radix overlays take Escape on the way down and mark it handled.
    const overlay = (e: Event) => e.preventDefault();
    document.addEventListener('keydown', overlay, true);
    await user.keyboard('{Escape}');
    document.removeEventListener('keydown', overlay, true);

    expect(screen.getByRole('button', { name: 'Signature' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('is put down by Escape, wherever the focus is', async () => {
    const onPlace = vi.fn();
    const user = armed(onPlace);

    await user.click(screen.getByRole('button', { name: 'Signature' }));
    (document.activeElement as HTMLElement).blur();
    await user.keyboard('{Escape}');
    clickPage(40, 40);

    expect(onPlace).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Signature' })).toHaveAttribute('aria-pressed', 'false');
  });
});

describe('resizing a placed field by dragging its corner', () => {
  /** jsdom has no PointerEvent, and dnd-kit starts a drag only for the primary pointer. */
  class Pointer extends MouseEvent {
    isPrimary = true;
    pointerId = 1;
  }
  const pointer = (target: Element | Document, type: string, clientX: number, clientY: number) =>
    fireEvent(target, new Pointer(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY }));

  async function drag(by: { x: number; y: number }) {
    const { container } = render(<Harness initial={[field({ x: 10, y: 10, width: 20, height: 5 })]} />);
    stubRect(screen.getByTestId('field-overlay-page'), { left: 0, top: 0, width: 200, height: 400 });
    const user = userEvent.setup();
    const marker = screen.getByRole('button', { name: /^Signature field for Ann Alvarez/ });
    await user.click(marker);
    const handle = container.querySelector('[data-resize-handle="f1"]') as HTMLElement;
    expect(handle).not.toBeNull();
    pointer(handle, 'pointerdown', 0, 0);
    // The first move past 4px starts the drag; the next one is the distance.
    pointer(document, 'pointermove', by.x, by.y);
    pointer(document, 'pointermove', by.x, by.y);
    pointer(document, 'pointerup', by.x, by.y);
    return marker.parentElement as HTMLElement;
  }

  it('grows it by the distance dragged, as a share of the page, without moving it', async () => {
    const wrapper = await drag({ x: 40, y: 40 });
    await waitFor(() => expect(wrapper.style.width).toBe('40%'));
    expect(wrapper.style.height).toBe('15%');
    expect(wrapper.style.left).toBe('10%');
    expect(wrapper.style.top).toBe('10%');
  });

  it('stops at the page edge', async () => {
    const wrapper = await drag({ x: 2000, y: 4000 });
    await waitFor(() => expect(wrapper.style.width).toBe('90%'));
    expect(wrapper.style.height).toBe('90%');
    expect(wrapper.style.left).toBe('10%');
  });

  it('never shrinks to nothing', async () => {
    const wrapper = await drag({ x: -2000, y: -4000 });
    await waitFor(() => expect(wrapper.style.width).toBe('1%'));
    expect(wrapper.style.height).toBe('1%');
  });
});

describe('the selected field panel', () => {
  async function open(initial: EsignFieldDefinition[]) {
    render(<Harness initial={initial} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^(?:Signature|Initials|Text|Checkbox|Date signed|Date to fill in) field for Ann Alvarez/ }));
    return { user, panel: screen.getByRole('region', { name: 'Selected field' }) };
  }

  it('reassigns the field to another recipient, shown by name', async () => {
    const { user, panel } = await open([field()]);
    await user.selectOptions(within(panel).getByLabelText('Recipient'), 'r-bob');
    expect(screen.getByRole('button', { name: /^Signature field for Bob Brown/ })).toBeDefined();
  });

  it('turns required off and back on', async () => {
    const { user, panel } = await open([field()]);
    const toggle = within(panel).getByRole('switch', { name: 'Required' });
    expect(toggle).toBeChecked();
    await user.click(toggle);
    expect(toggle).not.toBeChecked();
    // The field's own name now says so.
    expect(screen.getByRole('button', { name: /^Signature field for Ann Alvarez, optional/ })).toBeDefined();
  });

  it('labels the field, and the label is in its name', async () => {
    const { user, panel } = await open([field({ type: 'text' })]);
    await user.type(within(panel).getByLabelText('Label'), 'Unit');
    expect(screen.getByRole('button', { name: /^Text field for Ann Alvarez, Unit/ })).toBeDefined();
  });

  it('resizes, keeping the field on the page', async () => {
    const { user, panel } = await open([field({ x: 90, width: 10 })]);
    const width = within(panel).getByLabelText('Width (% of page)');
    await user.clear(width);
    await user.type(width, '30');
    const wrapper = screen.getByRole('button', { name: /^(?:Signature|Initials|Text|Checkbox|Date signed|Date to fill in) field for Ann Alvarez/ }).parentElement as HTMLElement;
    expect(wrapper.style.width).toBe('30%');
    expect(wrapper.style.left).toBe('70%');
  });

  it('does not offer to make the date signed optional, because the server stamps it', async () => {
    const { panel } = await open([field({ type: 'date' })]);
    expect(within(panel).queryByRole('switch')).toBeNull();
    expect(within(panel).getByText(/Filled in automatically/)).toBeDefined();
  });

  it('removes from the panel too', async () => {
    const { user, panel } = await open([field()]);
    await user.click(within(panel).getByRole('button', { name: 'Remove Field' }));
    expect(screen.queryByRole('button', { name: /^(?:Signature|Initials|Text|Checkbox|Date signed|Date to fill in) field for Ann Alvarez/ })).toBeNull();
  });
});


describe('the selected date field', () => {
  async function openDate(type: 'date' | 'date_entry', required = true) {
    render(<Harness initial={[field({ type, required })]} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^(?:Date signed|Date to fill in) field for Ann Alvarez/ }));
    return { user, panel: screen.getByRole('region', { name: 'Selected field' }) };
  }

  it('switches between the date signed and a date the signer fills in', async () => {
    const { user, panel } = await openDate('date');
    await user.selectOptions(within(panel).getByLabelText('Date'), 'date_entry');
    expect(screen.getByRole('button', { name: /^Date to fill in field for Ann Alvarez/ })).toBeDefined();
    // A date the signer picks can be optional.
    expect(within(panel).getByRole('switch', { name: 'Required' })).toBeDefined();
  });

  it('makes an optional date to fill in required once it becomes the date signed', async () => {
    const { user, panel } = await openDate('date_entry', false);
    await user.selectOptions(within(panel).getByLabelText('Date'), 'date');
    expect(screen.getByRole('button', { name: /^Date signed field for Ann Alvarez$/ })).toBeDefined();
    expect(within(panel).queryByRole('switch')).toBeNull();
  });

  it('offers no date choice for other field types', async () => {
    render(<Harness initial={[field()]} />);
    await userEvent.setup().click(screen.getByRole('button', { name: /^Signature field for Ann Alvarez/ }));
    expect(within(screen.getByRole('region', { name: 'Selected field' })).queryByLabelText('Date')).toBeNull();
  });
});

describe('fields on pages the document does not have', () => {
  it('lists them with a Remove button and takes them out', async () => {
    viewer.pages = 1;
    render(<Harness initial={[field({ id: 'ok' }), field({ id: 'gone', page: 3, label: 'Witness' })]} />);
    const list = await screen.findByRole('region', { name: 'Fields beyond the last page' });
    expect(list.textContent).toContain('page 4');
    expect(list.textContent).toContain('1 page');
    await userEvent.setup().click(within(list).getByRole('button', { name: /Remove/ }));
    expect(screen.queryByRole('region', { name: 'Fields beyond the last page' })).toBeNull();
  });

  it('says nothing when every field is on a page the document has', () => {
    viewer.pages = 2;
    render(<Harness initial={[field({ page: 1 })]} />);
    expect(screen.queryByRole('region', { name: 'Fields beyond the last page' })).toBeNull();
  });
});
