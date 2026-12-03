import Link from 'next/link';
import { AlertTriangle, Calendar, FileText, Megaphone, PenLine, User, Wrench, type LucideIcon } from 'lucide-react';
import { Section, SectionHeader } from '@propertypro/ui/components/shared/section';
import type { QuickAction } from '@/lib/dashboard/quick-actions';

const ICONS: Record<QuickAction['icon'], LucideIcon> = {
  megaphone: Megaphone,
  file: FileText,
  calendar: Calendar,
  pen: PenLine,
  wrench: Wrench,
  alert: AlertTriangle,
  user: User,
};

export function QuickActions({ actions }: { actions: QuickAction[] }) {
  if (actions.length === 0) return null;
  return (
    <Section aria-label="Quick actions">
      <SectionHeader title="Quick actions" />
      {/* Plain links in the section's one box: no card per action. */}
      <ul className="grid gap-1 p-2 cq-sm:grid-cols-2 cq-lg:grid-cols-4">
        {actions.map((action) => {
          const Icon = ICONS[action.icon];
          return (
            <li key={action.id}>
              <Link
                href={action.href}
                className="flex min-h-11 items-center gap-3 rounded-sm px-2 text-base font-medium text-content hover:bg-surface-hover"
              >
                <Icon size={20} className="shrink-0 text-content-secondary" aria-hidden="true" />
                {action.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
