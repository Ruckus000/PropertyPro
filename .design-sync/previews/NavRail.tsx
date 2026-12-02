import { useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CreditCard,
  FileText,
  LayoutDashboard,
  Megaphone,
  Vote,
} from 'lucide-react';
import {
  Box,
  Caption,
  Heading,
  HStack,
  NavRail,
  Paragraph,
  Text,
  VStack,
} from '@propertypro/design-system';
import type { ComponentProps } from 'react';

/**
 * NavRail is the admin console's sidebar. Feed it `sections`; each item carries
 * an id, a label, an href and a lucide-shaped icon component, plus an optional
 * badge. `renderLink` is required: the host supplies its router's link. It is
 * `h-full`, so the parent owns the height, and it sizes itself to 16.25rem
 * expanded / 4.5rem collapsed.
 */

const SECTIONS = [
  { label: 'Overview', items: [{ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, href: '#' }] },
  {
    label: 'Community',
    items: [
      { id: 'documents', label: 'Documents', icon: FileText, href: '#', badge: 3, badgeVariant: 'warning' as const },
      { id: 'meetings', label: 'Meetings', icon: Calendar, href: '#' },
      { id: 'announcements', label: 'Announcements', icon: Megaphone, href: '#', badge: 5, badgeVariant: 'neutral' as const },
      { id: 'board', label: 'Board', icon: Vote, href: '#' },
    ],
  },
  {
    label: 'Management',
    items: [
      { id: 'payments', label: 'Payments', icon: CreditCard, href: '#' },
      { id: 'violations', label: 'Violations', icon: AlertTriangle, href: '#', badge: 2, badgeVariant: 'danger' as const },
    ],
  },
];

const renderLink: ComponentProps<typeof NavRail>['renderLink'] = ({ children, ...props }) => (
  <a {...props}>{children}</a>
);

const Brand = ({ expanded }: { expanded: boolean }) => (
  <Box padding="sm" borderBottom>
    <HStack gap="sm" align="center">
      <Box
        background="var(--interactive-primary)"
        radius="md"
        width={32}
        height={32}
        display="flex"
        style={{ alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
      >
        <Text variant="bodySmall" weight="bold" color="var(--text-inverse)">
          SC
        </Text>
      </Box>
      {expanded && (
        <VStack gap={0} style={{ minWidth: 0 }}>
          <Text variant="bodySmall" weight="semibold" truncate>
            Sunset Condos
          </Text>
          <Caption>Professional · Miami</Caption>
        </VStack>
      )}
    </HStack>
  </Box>
);

const Profile = ({ expanded }: { expanded: boolean }) => (
  <Box padding="sm" borderTop>
    <HStack gap="sm" align="center">
      <Box
        background="var(--status-owner-bg)"
        border
        radius="full"
        width={32}
        height={32}
        display="flex"
        style={{ alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
      >
        <Text variant="caption" weight="semibold">
          EO
        </Text>
      </Box>
      {expanded && (
        <VStack gap={0} style={{ minWidth: 0 }}>
          <Text variant="bodySmall" weight="medium" truncate>
            Elena Ortiz
          </Text>
          <Caption>Property manager</Caption>
        </VStack>
      )}
    </HStack>
  </Box>
);

const PageArea = ({ title, blurb }: { title: string; blurb: string }) => (
  <Box background="page" padding="lg" style={{ flex: 1, minWidth: 0 }}>
    <VStack gap="md">
      <VStack gap="xs">
        <Caption transform="uppercase">Sunset Condos</Caption>
        <Heading level={1}>{title}</Heading>
        <Paragraph color="secondary">{blurb}</Paragraph>
      </VStack>
      <HStack gap="md">
        {(
          [
            ['94%', 'Compliance score'],
            ['3', 'Open violations'],
            ['18', 'Work orders'],
          ] as const
        ).map(([value, label]) => (
          <Box key={label} background="default" border radius="md" padding="md" style={{ flex: 1 }}>
            <VStack gap="xs">
              <Caption transform="uppercase">{label}</Caption>
              <Text variant="heading" size="lg">
                {value}
              </Text>
            </VStack>
          </Box>
        ))}
      </HStack>
    </VStack>
  </Box>
);

export const ExpandedSidebar = () => {
  const [activeView, setActiveView] = useState('documents');

  return (
    <Box border radius="md" overflow="hidden" height={648} background="default">
      <HStack gap={0} align="stretch" style={{ height: '100%' }}>
        <NavRail
          sections={SECTIONS}
          activeView={activeView}
          onViewChange={setActiveView}
          renderLink={renderLink}
          expanded
          header={<Brand expanded />}
          footer={<Profile expanded />}
        />
        <PageArea
          title="Documents"
          blurb="Association records posted under §718.111(12)(g). Three documents are inside the 30-day window."
        />
      </HStack>
    </Box>
  );
};

export const CollapsedRail = () => {
  const [activeView, setActiveView] = useState('violations');

  return (
    <Box border radius="md" overflow="hidden" height={648} background="default">
      <HStack gap={0} align="stretch" style={{ height: '100%' }}>
        <NavRail
          sections={SECTIONS}
          activeView={activeView}
          onViewChange={setActiveView}
          renderLink={renderLink}
          expanded={false}
          header={<Brand expanded={false} />}
          footer={<Profile expanded={false} />}
        />
        <PageArea
          title="Violations"
          blurb="Collapsed: labels drop away and an unread badge becomes a dot on the icon. Two violations are awaiting a hearing date."
        />
      </HStack>
    </Box>
  );
};
