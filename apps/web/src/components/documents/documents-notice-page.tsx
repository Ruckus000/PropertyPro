'use client';

/**
 * The Documents page's answer when it cannot show a library: no community in
 * the URL, or a community id that is not a number. Same header as the library,
 * the message in a Section, so the page keeps one frame whatever it says.
 */
import { FileText } from 'lucide-react';
import { PageLayout } from '@propertypro/ui/components/shared/page-layout';
import { Section } from '@propertypro/ui/components/shared/section';
import { PageHeader } from '@/components/shared/page-header';

export function DocumentsNoticePage({ children }: { children: React.ReactNode }) {
  return (
    <PageLayout template="focus" header={<PageHeader title="Documents" icon={<FileText />} />}>
      <Section>
        <div className="p-4 text-sm">{children}</div>
      </Section>
    </PageLayout>
  );
}
