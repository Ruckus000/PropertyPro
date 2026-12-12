'use client';

/**
 * <PageHeaderHelpButton/> — labeled Help button rendered in every
 * PageHeader's actions row (and by the directory page). Lives here because the
 * top-bar utility icon was getting lost among notifications, search,
 * and community switcher icons.
 *
 * Renders `null` if no HelpWidgetProvider is mounted, or the provider says help
 * is unavailable (no community), so PageHeader remains safe to use outside the
 * authenticated AppShell and never opens an empty dialog.
 */
import { HelpCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useHelpWidgetOptional } from '@/components/help/help-widget-provider';

/**
 * Whether <PageHeaderHelpButton/> would render anything. PageHeader uses this
 * to decide whether its toolbar row exists at all: with the page title no
 * longer painted, a page with no actions and no Help would otherwise show an
 * empty band above its content.
 */
export function useHelpButtonAvailable(): boolean {
  const widget = useHelpWidgetOptional();
  return Boolean(widget?.available);
}

export function PageHeaderHelpButton() {
  const widget = useHelpWidgetOptional();
  if (!widget?.available) return null;

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={widget.toggle}
      data-print-hide
      aria-label="Open help for this page"
      title="Open help for this page (?)"
      // Touch target: the Button primitive is 44px below `md` and ghost+sm is
      // 28px from `md` up, where pointer precision is finer.
      className="text-content-secondary hover:bg-transparent hover:text-interactive"
    >
      <HelpCircle aria-hidden="true" />
      Help
    </Button>
  );
}
