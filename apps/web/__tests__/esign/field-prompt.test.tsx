import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EsignFieldDefinition } from '@propertypro/shared';
import { FieldPrompt, keyboardInset } from '../../src/components/esign/sign/field-prompt';

const field = (over: Partial<EsignFieldDefinition>): EsignFieldDefinition =>
  ({
    id: 'f1',
    type: 'text',
    signerRole: 'owner',
    page: 0,
    x: 10,
    y: 10,
    width: 30,
    height: 5,
    required: true,
    ...over,
  }) as EsignFieldDefinition;

const SENTENCE =
  'I have received and read the community rules, and I agree to follow them while I live here.';

describe('FieldPrompt', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('draws nothing while no field is active', () => {
    const { container } = render(<FieldPrompt field={null} value={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('states the whole tick sentence and whether it is ticked, in words', () => {
    const tick = field({ id: 'chk', type: 'checkbox', label: SENTENCE });
    const { rerender } = render(<FieldPrompt field={tick} value={undefined} />);
    const strip = screen.getByTestId('field-prompt');
    expect(strip).toHaveTextContent(SENTENCE);
    expect(strip).toHaveTextContent('Not ticked');
    expect(strip).toHaveTextContent('Required');
    // The sentence is set at the size the review asks for, not the caption size.
    expect(screen.getByText(SENTENCE)).toHaveClass('text-base');

    rerender(
      <FieldPrompt field={tick} value={{ fieldId: 'chk', type: 'checkbox', value: 'true', signedAt: 'x' }} />,
    );
    expect(strip).toHaveTextContent('Ticked');
    expect(strip).not.toHaveTextContent('Not ticked');
  });

  it("keeps a text box's label after something is typed in it", () => {
    const box = field({ id: 'unit', type: 'text', label: 'Unit number', required: false });
    const { rerender } = render(<FieldPrompt field={box} value={undefined} />);
    expect(screen.getByText('Unit number')).toBeInTheDocument();
    expect(screen.getByTestId('field-prompt')).toHaveTextContent('Optional');

    rerender(
      <FieldPrompt field={box} value={{ fieldId: 'unit', type: 'text', value: '204B', signedAt: 'x' }} />,
    );
    expect(screen.getByText('Unit number')).toBeInTheDocument();
  });

  it('names a date box by its label', () => {
    render(<FieldPrompt field={field({ type: 'date_entry', label: 'Move-in date' })} value={undefined} />);
    expect(screen.getByText('Move-in date')).toBeInTheDocument();
  });

  it('says "Sign here" for a signature, with the box\'s own name beside it', () => {
    const sig = field({ id: 'sig', type: 'signature', label: 'Owner Signature' });
    const { rerender } = render(<FieldPrompt field={sig} value={undefined} />);
    const strip = screen.getByTestId('field-prompt');
    expect(screen.getByText('Sign here')).toHaveClass('text-base');
    expect(strip).toHaveTextContent('Owner Signature');
    expect(strip).toHaveTextContent('Not signed yet');

    rerender(
      <FieldPrompt field={sig} value={{ fieldId: 'sig', type: 'signature', value: 'data:x', signedAt: 'x' }} />,
    );
    expect(strip).toHaveTextContent('Signed');
    expect(strip).not.toHaveTextContent('Not signed yet');
  });

  it('says "Sign here" once, not twice, when the signature box has no name of its own', () => {
    render(<FieldPrompt field={field({ type: 'signature', label: '' })} value={undefined} />);
    expect(screen.getAllByText('Sign here')).toHaveLength(1);
  });

  it('says "Initial here" for an initials box', () => {
    const ini = field({ id: 'ini', type: 'initials', label: 'Initials, page 2' });
    render(<FieldPrompt field={ini} value={undefined} />);
    expect(screen.getByText('Initial here')).toBeInTheDocument();
    expect(screen.getByTestId('field-prompt')).toHaveTextContent('Initials, page 2');
    expect(screen.queryByText('Sign here')).not.toBeInTheDocument();
  });

  it('says whether the date signed has been added', () => {
    const date = field({ id: 'dt', type: 'date', label: 'Date signed' });
    const { rerender } = render(<FieldPrompt field={date} value={undefined} />);
    const strip = screen.getByTestId('field-prompt');
    expect(strip).toHaveTextContent('Date signed');
    expect(strip).toHaveTextContent('Not added yet');

    rerender(
      <FieldPrompt field={date} value={{ fieldId: 'dt', type: 'date', value: '2026-12-06', signedAt: 'x' }} />,
    );
    expect(strip).toHaveTextContent('Date added');
    expect(strip).not.toHaveTextContent('Not added yet');
  });

  it('pins itself above the on-screen keyboard while one is open', () => {
    const listeners: Record<string, () => void> = {};
    const viewport = {
      height: 812,
      offsetTop: 0,
      scale: 1,
      addEventListener: (type: string, fn: () => void) => {
        listeners[type] = fn;
      },
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal('visualViewport', viewport);
    vi.stubGlobal('innerHeight', 812);
    render(<FieldPrompt field={field({ label: 'Unit number' })} value={undefined} />);
    const strip = screen.getByTestId('field-prompt');
    expect(strip).not.toHaveClass('fixed');

    viewport.height = 476; // a 336px keyboard
    act(() => listeners.resize?.());
    expect(strip).toHaveClass('fixed');
    expect(strip.style.bottom).toBe('336px');

    viewport.height = 812;
    act(() => listeners.resize?.());
    expect(strip).not.toHaveClass('fixed');
  });
});

describe('keyboardInset', () => {
  it('is the height the visual viewport lost at the bottom', () => {
    expect(keyboardInset({ height: 476, offsetTop: 0, scale: 1 }, 812)).toBe(336);
    // Scrolled while the keyboard is up: the visible area starts lower down.
    expect(keyboardInset({ height: 476, offsetTop: 100, scale: 1 }, 812)).toBe(236);
  });

  it('ignores a browser toolbar and a pinch zoom, which are not a keyboard', () => {
    expect(keyboardInset({ height: 760, offsetTop: 0, scale: 1 }, 812)).toBe(0);
    expect(keyboardInset({ height: 400, offsetTop: 0, scale: 2 }, 812)).toBe(0);
  });
});
