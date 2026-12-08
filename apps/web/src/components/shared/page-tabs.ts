/**
 * The page-tab look shared by Documents, Meetings, Reports and Website:
 * left-aligned underline tabs, ink when selected (coral is for actions). The list
 * wraps, so a long row never runs off a phone. TabsList and TabsTrigger carry a
 * pill look by default; these classes override it (tailwind-merge drops the
 * defaults in the same variant).
 */
export const PAGE_TABS_LIST =
  'h-auto w-full justify-start gap-1 rounded-none border-b border-edge-strong bg-transparent p-0 text-content-tertiary';
export const PAGE_TAB =
  'rounded-none border-b-2 border-transparent px-3 py-2 hover:text-content data-[state=active]:border-content data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:text-content data-[state=active]:shadow-none';
