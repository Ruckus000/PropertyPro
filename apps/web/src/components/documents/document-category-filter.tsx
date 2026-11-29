'use client';

import React from 'react';
import { QuickFilterTabs } from '@/components/shared/quick-filter-tabs';
import { useDocumentCategories } from '@/hooks/use-document-categories';

interface DocumentCategoryFilterProps {
  communityId: number;
  selectedCategoryId: number | null;
  onCategoryChange: (categoryId: number | null) => void;
}

export function DocumentCategoryFilter({
  communityId,
  selectedCategoryId,
  onCategoryChange,
}: DocumentCategoryFilterProps) {
  const { categories, isLoading } = useDocumentCategories(communityId);

  if (isLoading) {
    return (
      <div className="flex gap-2">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-8 w-20 animate-pulse rounded-full bg-surface-muted"
          />
        ))}
      </div>
    );
  }

  if (categories.length === 0) {
    return (
      <div className="flex flex-col gap-2">
        <QuickFilterTabs
          tone="ink"
          active="all"
          onChange={() => onCategoryChange(null)}
          tabs={[{ label: 'All', value: 'all' }]}
        />
        <p className="text-sm text-content-secondary">
          No categories configured yet.
        </p>
      </div>
    );
  }

  // The same ink-toned pills as the record filter above the table, so the two
  // rows read as one system. Values are strings; "all" is the null selection.
  return (
    <QuickFilterTabs
      tone="ink"
      active={selectedCategoryId === null ? 'all' : String(selectedCategoryId)}
      onChange={(value) => onCategoryChange(value === 'all' ? null : Number(value))}
      tabs={[
        { label: 'All', value: 'all' },
        ...categories.map((category) => ({ label: category.name, value: String(category.id) })),
      ]}
    />
  );
}
