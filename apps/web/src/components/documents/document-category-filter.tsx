'use client';

import React from 'react';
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
        <button
          type="button"
          onClick={() => onCategoryChange(null)}
          aria-pressed={selectedCategoryId === null}
          className="min-h-11 md:min-h-0 w-fit rounded-full bg-surface-muted px-4 py-1.5 text-sm font-semibold text-content"
        >
          All
        </button>
        <p className="text-sm text-content-secondary">
          No categories configured yet.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        onClick={() => onCategoryChange(null)}
        aria-pressed={selectedCategoryId === null}
        className={`min-h-11 md:min-h-0 rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
          selectedCategoryId === null
            ? 'bg-surface-muted font-semibold text-content'
            : 'text-content-secondary hover:bg-surface-hover'
        }`}
      >
        All
      </button>
      {categories.map((category) => (
        <button
          key={category.id}
          type="button"
          onClick={() => onCategoryChange(category.id)}
          aria-pressed={selectedCategoryId === category.id}
          className={`min-h-11 md:min-h-0 rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
            selectedCategoryId === category.id
              ? 'bg-surface-muted font-semibold text-content'
              : 'text-content-secondary hover:bg-surface-hover'
          }`}
        >
          {category.name}
        </button>
      ))}
    </div>
  );
}
