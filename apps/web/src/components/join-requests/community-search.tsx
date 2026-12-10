'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { COMMUNITY_TYPE_DISPLAY_NAMES } from '@propertypro/shared';
import { Section, SectionHeader } from '@propertypro/ui/components/shared/section';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

export interface CommunitySearchResult {
  id: number;
  name: string;
  city: string | null;
  state: string | null;
  communityType: string;
  memberCount: number;
}

interface CommunitySearchProps {
  onSelect: (community: CommunitySearchResult) => void;
}

export function CommunitySearch({ onSelect }: CommunitySearchProps) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  // Debounce the search query by 300ms so we don't fire a request on every
  // keystroke.
  useEffect(() => {
    const handle = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(handle);
  }, [query]);

  const { data, isLoading, isError } = useQuery<{ data: CommunitySearchResult[] }>({
    queryKey: ['community-search', debouncedQuery],
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/public/communities/search?q=${encodeURIComponent(debouncedQuery)}`,
      );
      if (!res.ok) throw new Error('Search failed');
      return res.json();
    },
    enabled: debouncedQuery.trim().length >= 2,
  });

  const results = data?.data ?? [];

  const searching = query.trim().length >= 2;

  return (
    <Section aria-labelledby="community-search-heading">
      <SectionHeader id="community-search-heading" title="Find your community" />
      <div className="px-4 py-4">
        <label htmlFor="community-search-input" className="mb-2 block text-sm font-medium">
          Search for your community
        </label>
        <Input
          id="community-search-input"
          placeholder="Enter community name (minimum 2 characters)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
        />
      </div>

      {searching && (
        <div className="border-t border-edge">
          {isLoading && <p className="px-4 py-3 text-sm text-content-secondary">Searching…</p>}
          {isError && (
            <p role="alert" className="px-4 py-3 text-sm text-status-danger">
              We couldn&apos;t load search results. Please try again.
            </p>
          )}
          {!isLoading && !isError && results.length === 0 && (
            <p className="px-4 py-3 text-sm text-content-secondary">
              No communities found. Try a different search.
            </p>
          )}
          {results.length > 0 && (
            <ul>
              {results.map((c) => {
                const location = [c.city, c.state].filter(Boolean).join(', ') || 'Location not listed';
                const typeWord = (COMMUNITY_TYPE_DISPLAY_NAMES as Record<string, string>)[c.communityType] ?? c.communityType;
                return (
                  <li
                    key={c.id}
                    className="flex items-center justify-between gap-4 border-b border-edge px-4 py-3 last:border-b-0"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="truncate text-base font-medium text-content">{c.name}</p>
                      <p className="text-sm text-content-secondary">
                        {typeWord} · {location}
                        {c.memberCount > 0 ? ` · ${c.memberCount}+ members` : ''}
                      </p>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => onSelect(c)} className="shrink-0">
                      Request to join
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </Section>
  );
}
