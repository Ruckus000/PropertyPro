import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeCanvas } from './helpers/fake-canvas';

// jsdom has no canvas 2D context, which signature_pad needs at construction.
const { pads, FakePad } = vi.hoisted(() => {
  class FakePad {
    empty = true;
    strokes: unknown[] = [];
    listeners = new Map<string, () => void>();
    fromDataCalls: unknown[][] = [];
    constructor(public canvas: HTMLCanvasElement) {
      pads.push(this);
    }
    addEventListener(name: string, fn: () => void) {
      this.listeners.set(name, fn);
    }
    off() {}
    isEmpty() {
      return this.empty;
    }
    toData() {
      return [...this.strokes];
    }
    fromData(data: unknown[]) {
      this.fromDataCalls.push(data);
      this.strokes = data;
      this.empty = data.length === 0;
    }
    clear() {
      this.strokes = [];
      this.empty = true;
    }
    stroke() {
      this.strokes.push({ points: [] });
      this.empty = false;
      this.listeners.get('endStroke')?.();
    }
  }
  const pads: FakePad[] = [];
  return { pads, FakePad };
});
vi.mock('signature_pad', () => ({ default: FakePad }));

import { SignatureCapture } from '../../src/components/esign/signature-capture';
import { SIGNATURE_FONT_FAMILY } from '../../src/lib/esign/signature-font';

describe('SignatureCapture', () => {
  beforeEach(() => {
    pads.length = 0;
    installFakeCanvas();
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 300, height: 200, top: 0, left: 0, right: 300, bottom: 200, x: 0, y: 0, toJSON: () => ({}),
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it('creates the pad once the canvas mounts, and Confirm enables after a stroke', async () => {
    const onCapture = vi.fn();
    render(<SignatureCapture mode="signature" onCapture={onCapture} onCancel={vi.fn()} />);

    await waitFor(() => expect(pads).toHaveLength(1));
    expect(pads[0]?.canvas.width).toBe(300);
    const confirm = screen.getByRole('button', { name: 'Confirm' });
    expect(confirm).toBeDisabled();

    act(() => pads[0]?.stroke());
    expect(confirm).toBeEnabled();

    await userEvent.click(confirm);
    expect(onCapture).toHaveBeenCalledWith(expect.stringMatching(/^data:image\/png;base64,/));
  });

  it('labels the canvas and tells people they can type instead', async () => {
    render(<SignatureCapture mode="signature" onCapture={vi.fn()} onCancel={vi.fn()} />);
    await waitFor(() => expect(pads).toHaveLength(1));
    expect(screen.getByLabelText(/Signature drawing area/)).toBeInTheDocument();
    expect(screen.getByText(/Not working for you\? Choose the Type tab/)).toBeInTheDocument();
  });

  it('keeps the strokes when the window is resized or rotated', async () => {
    render(<SignatureCapture mode="signature" onCapture={vi.fn()} onCancel={vi.fn()} />);
    await waitFor(() => expect(pads).toHaveLength(1));
    act(() => pads[0]?.stroke());
    const before = pads[0]?.fromDataCalls.length ?? 0;
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(pads[0]?.fromDataCalls.length).toBeGreaterThan(before);
    expect(pads[0]?.strokes).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled();
  });

  it('prefills Type with the signer name and previews the stored image', async () => {
    render(
      <SignatureCapture mode="signature" defaultText="Ana Ruiz" onCapture={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(screen.getByLabelText('Your full name')).toHaveValue('Ana Ruiz');
    expect(await screen.findByAltText(/Preview of your typed signature/)).toHaveAttribute(
      'src',
      expect.stringMatching(/^data:image\/png/),
    );
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled();
  });

  it('shows a clear message for a file it cannot use', async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(<SignatureCapture mode="signature" onCapture={vi.fn()} onCancel={vi.fn()} />);
    await user.click(screen.getByRole('tab', { name: /Upload/ }));
    const input = screen.getByLabelText(/Upload a picture of your signature/);
    await user.upload(input, new File(['x'], 'doc.pdf', { type: 'application/pdf' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Use a PNG, JPG, GIF, BMP or WebP image.');
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
    expect(input).not.toHaveClass('hidden');
    expect(input).not.toHaveAttribute('hidden');
  });

  // C45: a known name is the signature already; adopting it is the field tap and Confirm.
  it('opens on Type with the name filled in, so Confirm is the only tap left', async () => {
    const onCapture = vi.fn();
    const user = userEvent.setup();
    render(
      <SignatureCapture mode="signature" defaultText="Ana Ruiz" onCapture={onCapture} onCancel={vi.fn()} />,
    );
    expect(screen.getByRole('tab', { name: /Type/ })).toHaveAttribute('aria-selected', 'true');
    await user.click(await screen.findByRole('button', { name: 'Confirm' }));
    expect(onCapture).toHaveBeenCalledWith(expect.stringMatching(/^data:image\/png/));
  });

  it('still opens on Draw when there is no name to type', async () => {
    render(<SignatureCapture mode="signature" defaultText="" onCapture={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole('tab', { name: /Draw/ })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(pads).toHaveLength(1));
  });

  // C45: the typed signature used the device's own script font, so Android drew another signature.
  it('draws a typed signature in the face the app ships, never a device font', async () => {
    const canvas = installFakeCanvas();
    render(
      <SignatureCapture mode="signature" defaultText="Maria Guadalupe Fernandez-Villanueva" onCapture={vi.fn()} onCancel={vi.fn()} />,
    );
    await screen.findByAltText(/Preview of your typed signature/);
    expect(canvas.fonts.length).toBeGreaterThan(0);
    for (const font of canvas.fonts) {
      expect(font).toMatch(new RegExp(`^italic 400 \\d+px ${SIGNATURE_FONT_FAMILY}$`));
      expect(font).not.toMatch(/cursive|Brush Script|Segoe Script/);
    }
  });

  it('waits for the face before drawing, so the fallback is never what gets adopted', async () => {
    let release!: () => void;
    const load = vi.fn(() => new Promise<FontFace[]>((resolve) => { release = () => resolve([{} as FontFace]); }));
    Object.defineProperty(document, 'fonts', { configurable: true, value: { load } });
    try {
      render(
        <SignatureCapture mode="signature" defaultText="Ana Ruiz" onCapture={vi.fn()} onCancel={vi.fn()} />,
      );
      expect(load).toHaveBeenCalledWith(expect.stringContaining(SIGNATURE_FONT_FAMILY));
      expect(screen.queryByAltText(/Preview of your typed signature/)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
      await act(async () => release());
      expect(await screen.findByAltText(/Preview of your typed signature/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled();
    } finally {
      delete (document as { fonts?: unknown }).fonts;
    }
  });

  // C45: initials were a second dialog with another blank field.
  it('adopts initials made from the typed name along with the signature when asked', async () => {
    const onCapture = vi.fn();
    const canvas = installFakeCanvas();
    const user = userEvent.setup();
    render(
      <SignatureCapture mode="signature" adoptInitials defaultText="Ana Ruiz" onCapture={onCapture} onCancel={vi.fn()} />,
    );
    expect(await screen.findByAltText('Preview of your initials, AR')).toBeInTheDocument();
    expect(screen.getByText(/Confirm also adopts these initials/)).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Your full name'));
    await user.keyboard('Rosa Maria Delgado');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onCapture).toHaveBeenCalledWith(
      expect.stringMatching(/^data:image\/png/),
      expect.stringMatching(/^data:image\/png/),
    );
    expect(canvas.fonts.some((f) => f.endsWith(SIGNATURE_FONT_FAMILY))).toBe(true);
    // The initials follow what was typed, not the name the dialog opened with.
    const drawnText = (HTMLCanvasElement.prototype.getContext as unknown as { mock: { results: { value: { fillText: { mock: { calls: unknown[][] } } } }[] } })
      .mock.results.flatMap((r) => r.value.fillText.mock.calls.map((c) => c[0]));
    expect(drawnText).toContain('RMD');
  });

  it('adopts only the signature when not asked for initials', async () => {
    const onCapture = vi.fn();
    const user = userEvent.setup();
    render(<SignatureCapture mode="signature" defaultText="Ana Ruiz" onCapture={onCapture} onCancel={vi.fn()} />);
    expect(screen.queryByAltText(/^Preview of your initials/)).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Confirm' }));
    expect(onCapture.mock.calls[0]).toHaveLength(1);
  });

  // C35: on a phone on its side the pad filled the dialog and Undo and Clear fell below it,
  // where a finger on the pad cannot scroll to them.
  it('keeps Undo and Clear above the pad, and shrinks the pad and the chrome on a short window', async () => {
    const user = userEvent.setup();
    render(<SignatureCapture mode="signature" defaultText="Ana Ruiz" onCapture={vi.fn()} onCancel={vi.fn()} />);
    await user.click(screen.getByRole('tab', { name: /Draw/ }));
    const pad = screen.getByLabelText(/Signature drawing area/);
    for (const name of ['Undo', 'Clear']) {
      const button = screen.getByRole('button', { name });
      expect(button.compareDocumentPosition(pad) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(pad).toHaveClass('h-48', 'short:h-24');
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveClass('short:h-[calc(100dvh-0.5rem)]', 'md:max-h-[calc(100dvh-1rem)]');
    // The shared dialog's own caps (85dvh from sm) would hold a phone on its side to 85% again.
    expect(dialog).toHaveClass('max-h-[calc(100dvh-0.5rem)]', 'sm:max-h-[calc(100dvh-0.5rem)]');
    expect(dialog).not.toHaveClass('sm:max-h-[85dvh]');
    expect(screen.getByRole('button', { name: 'Confirm' }).parentElement).toHaveClass('short:py-1');
  });
});
