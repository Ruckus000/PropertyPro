import { Section, SectionHeader } from '@propertypro/ui/components/shared/section';
import { StatusGlyph } from '@propertypro/ui/components/shared/status-glyph';

interface Props {
  passwordProtected: boolean;
  individualCredentials: boolean;
}

function renderBooleanItem(label: string, value: boolean) {
  return (
    <li className="flex items-center justify-between gap-3 px-4 py-3">
      <span className="text-sm font-medium text-content">{label}</span>
      <StatusGlyph
        kind={value ? 'done' : 'not-started'}
        label={value ? 'Active' : 'Not available'}
      />
    </li>
  );
}

export function PortalStatusSection({
  passwordProtected,
  individualCredentials,
}: Props) {
  return (
    <Section aria-labelledby="transparency-access">
      <SectionHeader
        id="transparency-access"
        title="Access Controls"
        description="Platform-level access controls"
      />
      <ul className="divide-y divide-edge">
        {renderBooleanItem('Password-protected portal', passwordProtected)}
        {renderBooleanItem('Individual owner credentials', individualCredentials)}
      </ul>
    </Section>
  );
}
