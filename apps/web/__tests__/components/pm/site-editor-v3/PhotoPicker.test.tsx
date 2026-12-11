import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PhotoPicker } from '@/components/pm/site-editor-v3/panels/PhotoPicker';

const PHOTOS = [
  { path: 'a/one', name: 'one.jpg', useCount: 1 },
  { path: 'a/two', name: 'two.jpg', useCount: 2 },
] as never;

describe('PhotoPicker selection', () => {
  it('draws the selected photo in ink with a check, and says so to assistive tech', () => {
    const { container } = render(<PhotoPicker photos={PHOTOS} selectedPath="a/one" onSelect={vi.fn()} />);
    const [one, two] = screen.getAllByRole('button');
    expect(one).toHaveAttribute('aria-pressed', 'true');
    expect(one).toHaveClass('border-content', 'ring-content');
    expect(one!.outerHTML).not.toMatch(/interactive/);
    expect(one!.querySelector('svg')).toBeTruthy();
    expect(two).toHaveAttribute('aria-pressed', 'false');
    expect(two!.className).not.toMatch(/interactive/);
    expect(container.querySelectorAll('svg')).toHaveLength(1);
  });
});
