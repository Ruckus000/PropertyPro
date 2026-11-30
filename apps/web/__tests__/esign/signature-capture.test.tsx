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
    expect(screen.getByText(/Choose the Type tab to type it instead/)).toBeInTheDocument();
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
    const user = userEvent.setup();
    render(
      <SignatureCapture mode="signature" defaultText="Ana Ruiz" onCapture={vi.fn()} onCancel={vi.fn()} />,
    );
    await user.click(screen.getByRole('tab', { name: /Type/ }));
    expect(screen.getByLabelText('Your full name')).toHaveValue('Ana Ruiz');
    expect(screen.getByAltText(/Preview of your typed signature/)).toHaveAttribute(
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
});
