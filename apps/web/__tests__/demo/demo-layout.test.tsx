/**
 * The demo route has no ancestor layout with React Query. UpgradeForm's hook
 * uses a mutation, so without DemoLayout the page 500s with "No QueryClient set".
 * The hook is deliberately NOT mocked here.
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import DemoLayout from '../../src/app/demo/layout';
import { UpgradeForm } from '../../src/app/demo/[slug]/upgrade/upgrade-form';

describe('demo layout', () => {
  it('lets UpgradeForm render with no other provider', () => {
    render(
      <DemoLayout>
        <UpgradeForm
          slug="s"
          communityName="Sunset"
          communityType={'condo_718' as never}
          plans={[{ id: 'starter', label: 'Starter', monthlyPriceUsd: 49, description: 'Small' }]}
        />
      </DemoLayout>,
    );
    expect(screen.getByRole('button', { name: 'Start Checkout' })).toBeDefined();
  });
});
