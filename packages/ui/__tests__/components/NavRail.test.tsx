/**
 * P0-03: NavRail component tests
 */

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { NavRail } from "../../src/components/NavRail";
import type { NavRailItem, NavRailSection } from "../../src/components/NavRail";

function TestIcon({ size = 20, color = "currentColor" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} data-testid="test-icon">
      <circle cx={size / 2} cy={size / 2} r={size / 2} fill={color} />
    </svg>
  );
}

const defaultItems: NavRailItem[] = [
  { id: "dashboard", label: "Dashboard", icon: TestIcon, href: "#dashboard" },
  { id: "documents", label: "Documents", icon: TestIcon, href: "#documents" },
  {
    id: "compliance",
    label: "Compliance",
    icon: TestIcon,
    href: "#compliance",
    badge: 3,
    badgeVariant: "danger",
  },
  { id: "settings", label: "Settings", icon: TestIcon, href: "#settings" },
];

const sectionItems: NavRailSection[] = [
  {
    label: "Home",
    items: [{ id: "dashboard", label: "Dashboard", icon: TestIcon, href: "#dashboard" }],
  },
  {
    label: "Community",
    items: [
      { id: "announcements", label: "Announcements", icon: TestIcon, href: "#announcements", badge: 2 },
      { id: "meetings", label: "Meetings", icon: TestIcon, href: "#meetings" },
    ],
  },
  {
    label: "Admin",
    items: [{ id: "governance", label: "Governance", icon: TestIcon, href: "#governance" }],
  },
];

const renderLink: React.ComponentProps<typeof NavRail>["renderLink"] = ({ children, ...props }) => (
  <a {...props}>{children}</a>
);

function renderNavRail(overrides: Partial<React.ComponentProps<typeof NavRail>> = {}) {
  const props = {
    sections: [{ label: "Main", items: defaultItems }],
    activeView: "dashboard",
    onViewChange: vi.fn(),
    expanded: true,
    renderLink,
    ...overrides,
  };

  return {
    ...render(<NavRail {...props} />),
    props,
  };
}

describe("NavRail", () => {
  describe("Basic rendering", () => {
    it("renders nav with aria-label and all items", () => {
      renderNavRail();

      expect(screen.getByRole("navigation").getAttribute("aria-label")).toBe(
        "Main navigation",
      );
      for (const item of defaultItems) {
        // A badged item's name carries its count (see the badge tests).
        expect(screen.getByLabelText(item.badge ? `${item.label}, ${item.badge}` : item.label)).toBeTruthy();
      }

      const listItems = screen.getAllByRole("listitem");
      expect(listItems).toHaveLength(defaultItems.length);
    });

    it("renders the light nav surface and right border, not a hardcoded dark bg", () => {
      renderNavRail();
      const nav = screen.getByRole("navigation").className;
      expect(nav).toContain("bg-[var(--nav-surface)]");
      expect(nav).toContain("border-r");
      expect(nav).not.toContain("dark:bg-gray-900");
    });

    it("keeps the overflow rail on the browser's native scrollbar", () => {
      const { container } = renderNavRail({
        sections: [
          {
            label: "Main",
            items: Array.from({ length: 24 }, (_, index) => ({
              id: `item-${index}`,
              label: `Item ${index}`,
              icon: TestIcon,
              href: `#item-${index}`,
            })),
          },
        ],
      });

      const scrollRail = container.querySelector('.overflow-y-auto');
      expect(scrollRail).toBeTruthy();
      expect(scrollRail?.className).not.toContain('[scrollbar-width:none]');
      expect(scrollRail?.className).not.toContain('[-ms-overflow-style:none]');
      expect(scrollRail?.className).not.toContain('[&::-webkit-scrollbar]:hidden');
    });

    it("uses a token-driven focus ring (not ring-white) so it shows on a light bg", () => {
      renderNavRail();
      const item = screen.getByLabelText("Documents");
      expect(item.className).toContain("focus-visible:ring-[var(--border-focus)]");
      expect(item.className).not.toContain("ring-white");
    });

    it("uses nav semantic tokens for item treatments", () => {
      renderNavRail();

      const activeItem = screen.getByLabelText("Dashboard");
      const inactiveItem = screen.getByLabelText("Documents");

      expect(activeItem.className).toContain("bg-[var(--nav-bg-active)]");
      expect(inactiveItem.className).toContain("text-[var(--nav-text-inactive)]");
      expect(inactiveItem.className).toContain("hover:bg-[var(--nav-bg-hover)]");
    });
  });

  describe("Active state", () => {
    it("marks active item with aria-current=page", () => {
      renderNavRail({ activeView: "documents" });
      expect(screen.getByLabelText("Documents").getAttribute("aria-current")).toBe(
        "page",
      );
      expect(screen.getByLabelText("Dashboard").getAttribute("aria-current")).toBeNull();
    });

    it("renders active indicator", () => {
      renderNavRail({ activeView: "dashboard" });
      const active = screen.getByLabelText("Dashboard");
      expect(active.querySelector(".w-\\[4px\\]")).toBeTruthy();
    });
  });

  describe("Click and keyboard navigation", () => {
    it("clicking item triggers onViewChange", () => {
      const { props } = renderNavRail();
      fireEvent.click(screen.getByLabelText("Documents"));
      expect(props.onViewChange).toHaveBeenCalledWith("documents");
    });

    it("ArrowDown and ArrowUp move focus", () => {
      renderNavRail();

      const dashboard = screen.getByLabelText("Dashboard");
      const documents = screen.getByLabelText("Documents");
      const settings = screen.getByLabelText("Settings");

      dashboard.focus();
      fireEvent.keyDown(dashboard, { key: "ArrowDown" });
      expect(document.activeElement).toBe(documents);

      fireEvent.keyDown(documents, { key: "ArrowUp" });
      expect(document.activeElement).toBe(dashboard);

      fireEvent.keyDown(dashboard, { key: "ArrowUp" });
      expect(document.activeElement).toBe(settings);
    });
  });

  describe("Expanded/collapsed states", () => {
    it("uses expanded width classes", () => {
      renderNavRail({ expanded: true });
      const nav = screen.getByRole("navigation");
      expect(nav.className).toContain("w-[16.25rem]");
      expect(nav.className).toContain("min-w-[16.25rem]");
    });

    it("uses collapsed width classes", () => {
      renderNavRail({ expanded: false });
      const nav = screen.getByRole("navigation");
      expect(nav.className).toContain("w-[4.5rem]");
      expect(nav.className).toContain("min-w-[4.5rem]");
    });

    it("label container toggles opacity class", () => {
      renderNavRail({ expanded: true });
      const expandedButton = screen.getByLabelText("Dashboard");
      expect(expandedButton.querySelector(".opacity-100")).toBeTruthy();

      renderNavRail({ expanded: false });
      const collapsedButton = screen.getAllByLabelText("Dashboard")[1];
      expect(collapsedButton?.querySelector(".opacity-0")).toBeTruthy();
    });
  });

  describe("Section-based rendering", () => {
    it("renders every section label and item when expanded", () => {
      renderNavRail({ sections: sectionItems });

      const labels = screen.getAllByTestId("section-label");
      expect(labels.map((label) => label.textContent)).toEqual(["Home", "Community", "Admin"]);
      expect(labels[0]!.className).toContain("uppercase");
      expect(screen.getAllByRole("listitem")).toHaveLength(4);
    });

    it("renders dividers between sections, not before the first", () => {
      renderNavRail({ sections: sectionItems });

      expect(screen.getAllByTestId("section-divider")).toHaveLength(2);
    });

    it("hides section labels when collapsed", () => {
      renderNavRail({ sections: sectionItems, expanded: false });

      expect(screen.queryAllByTestId("section-label")).toHaveLength(0);
    });
  });

  describe("Badge behavior", () => {
    it("speaks the badge with the label — the aria-label replaces the visible count", () => {
      renderNavRail({
        sections: [
          {
            label: "Main",
            items: [
              { id: "directory", label: "Directory", icon: TestIcon, href: "#d", badge: 3 },
              { id: "docs", label: "Docs", icon: TestIcon, href: "#docs", badge: 0 },
            ],
          },
        ],
      });
      expect(screen.getByRole("link", { name: "Directory, 3" })).toBeTruthy();
      // No badge, no suffix.
      expect(screen.getByRole("link", { name: "Docs" })).toBeTruthy();
    });

    it("shows badge count when expanded", () => {
      renderNavRail({ expanded: true });
      expect(screen.getByText("3")).toBeTruthy();
    });

    it("shows badge dot when collapsed", () => {
      renderNavRail({ expanded: false });
      const compliance = screen.getByLabelText("Compliance, 3");
      expect(compliance.querySelector(".size-2.rounded-full")).toBeTruthy();
    });

    // PropertyPro admin review (Finding 7, first bullet): the expanded pill
    // used to special-case only `badgeVariant === "danger"`, so `"warning"`
    // fell through to the same neutral classes as an unset variant — a
    // warning-toned nav item (e.g. Billing, Deletion requests) looked
    // identical to one with no severity at all once the rail was expanded,
    // even though the COLLAPSED dot (previous test) already honoured it via
    // `badgeDotClasses`. Asserts the expanded pill gets its own solid tone
    // too, distinct from a neutral/unset badge.
    it("gives a warning badge its own solid tone when expanded, distinct from neutral", () => {
      renderNavRail({
        sections: [
          {
            label: "Main",
            items: [
              { id: "billing", label: "Billing", icon: TestIcon, href: "#billing", badge: 2, badgeVariant: "warning" },
              { id: "settings", label: "Settings", icon: TestIcon, href: "#settings", badge: 4 },
            ],
          },
        ],
        expanded: true,
      });

      const warningPill = screen.getByText("2");
      const neutralPill = screen.getByText("4");
      expect(warningPill.className).toContain("bg-[var(--status-warning)]");
      expect(warningPill.className).not.toBe(neutralPill.className);
    });
  });
});
