// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BareFrame } from '@/components/shared/bare-frame';

describe('BareFrame', () => {
  it('shows the name in the bar, and the name is not a heading', () => {
    render(
      <BareFrame name="Sunset Condos">
        <h1>Page</h1>
      </BareFrame>,
    );
    expect(screen.getByText('Sunset Condos')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sunset Condos' })).toBeNull();
    expect(screen.getAllByRole('heading')).toHaveLength(1);
  });

  it('shows the logo only when logoUrl is set, and it is decorative', () => {
    const { container, rerender } = render(<BareFrame name="A">x</BareFrame>);
    expect(container.querySelector('img')).toBeNull();
    rerender(
      <BareFrame name="A" logoUrl="https://example.com/l.png">
        x
      </BareFrame>,
    );
    const img = container.querySelector('img');
    expect(img).toHaveAttribute('src', 'https://example.com/l.png');
    expect(img).toHaveAttribute('alt', '');
  });

  it('has exactly one main#main-content holding the children', () => {
    const { container } = render(
      <BareFrame name="A">
        <p>inside</p>
      </BareFrame>,
    );
    const mains = container.querySelectorAll('main');
    expect(mains).toHaveLength(1);
    expect(mains[0]).toHaveAttribute('id', 'main-content');
    expect(mains[0]).toContainElement(screen.getByText('inside'));
  });

  it('narrows the column on request', () => {
    const { container } = render(
      <BareFrame name="A" width="narrow">
        x
      </BareFrame>,
    );
    expect(container.querySelector('main > div')?.className).toContain('max-w-2xl');
  });

  it('sizes the bar column like the main column for each width', () => {
    const { container, rerender } = render(<BareFrame name="A">x</BareFrame>);
    const bar = () => container.querySelector('header > div') as HTMLElement;
    const col = () => container.querySelector('main > div') as HTMLElement;
    expect(bar().className).toContain('max-w-5xl');
    expect(col().className).toContain('max-w-5xl');
    rerender(
      <BareFrame name="A" width="narrow">
        x
      </BareFrame>,
    );
    expect(bar().className).toContain('max-w-2xl');
    expect(bar().className).not.toContain('max-w-5xl');
    expect(col().className).toContain('max-w-2xl');
  });
});
