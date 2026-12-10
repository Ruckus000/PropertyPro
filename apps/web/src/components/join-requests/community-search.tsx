'use client';

import { useEffect, useState, type Ref } from 'react';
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
  /** So the page can return focus here after Back. */
  inputRef?: Ref<HTMLInputElement>;
}

export function CommunitySearch({ onSelect, inputRef }: CommunitySearchProps) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  // Debounce the search query by 300ms so we don't fire a request on every
  // keystroke.
  useEffect(() => {
    const handle = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(handle);
  }, [query]);

  const { data, isFetching, isError } = useQuery<{ data: CommunitySearchResult[] }>({
    queryKey: ['community-search', debouncedQuery],
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/public/communities/search?q=${encodeURIComponent(debouncedQuery)}`,
      );
      if (!res.ok) throw new Error('Search failed');
      return res.json();
    },
    enabled: debouncedQuery.trim().length >= 2,
    retry: 1,
  });

  const results = data?.data ?? [];

  const searching = query.trim().length >= 2;
  // The debounce lags the field by 300ms; until it catches up no search has run,
  // so nothing may be drawn as "empty" yet.
  const settled = debouncedQuery.trim() === query.trim();
  const loading = searching && (!settled || isFetching);
  const failed = searching && settled && isError && !isFetching;
  const empty = searching && settled && !isFetching && !isError && data !== undefined && results.length === 0;

  return (
    <Section aria-labelledby="community-search-heading">
      <SectionHeader id="community-search-heading" title="Find your community" />
      <div className="px-4 py-4">
        <label htmlFor="community-search-input" className="mb-2 block text-sm font-medium">
          Search for your community
        </label>
        <Input
          id="community-search-input"
          ref={inputRef}
          placeholder="Enter community name (minimum 2 characters)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
        />
      </div>

      {searching && (
        <div className="border-t border-edge">
          {loading && <p className="px-4 py-3 text-sm text-content-secondary">Searching…</p>}
          {failed && (
            <p role="alert" className="px-4 py-3 text-sm text-status-danger">
              We couldn&apos;t load search results. Please try again.
            </p>
          )}
          {empty && (
            <p className="px-4 py-3 text-sm text-content-secondary">
              No communities found. Try a different search.
            </p>
          )}
          {searching && settled && !isFetching && results.length > 0 && (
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
                      <p id={`community-result-${c.id}`} className="text-base font-medium text-content">
                        {c.name}
                      </p>
                      <p className="text-sm text-content-secondary">
                        {typeWord} · {location}
                        {c.memberCount > 0 ? ` · ${c.memberCount}+ members` : ''}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onSelect(c)}
                      aria-describedby={`community-result-${c.id}`}
                      className="shrink-0"
                    >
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
