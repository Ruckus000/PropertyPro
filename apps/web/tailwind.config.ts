import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/**/*.{ts,tsx}",
    "../../packages/ui/src/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)", "Inter", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto", "sans-serif"],
        mono: ["var(--font-mono)", "JetBrains Mono", "SF Mono", "ui-monospace", "monospace"],
        display: ["var(--font-display)", "Fraunces", "Georgia", "serif"],
        heading: ["var(--theme-font-heading, Inter)", "var(--font-sans)", "sans-serif"],
        body: ["var(--theme-font-body, Inter)", "var(--font-sans)", "sans-serif"],
      },
      fontSize: {
        xs: "var(--font-size-xs, 0.6875rem)",
        sm: "var(--font-size-sm, 0.8125rem)",
        base: "var(--font-size-base, 1rem)",
        lg: "var(--font-size-lg, 1.125rem)",
        xl: "var(--font-size-xl, 1.25rem)",
        "2xl": "var(--font-size-2xl, 1.5rem)",
        "3xl": "var(--font-size-3xl, 1.875rem)",
      },
      // rem, so the fluid app root (globals.css, [data-app-shell]) scales spacing
      // with text. Identical to the old px values wherever the root is 16px.
      spacing: {
        "1": "0.25rem", // 4px at a 16px root
        "2": "0.5rem", // 8px at a 16px root
        "3": "0.75rem", // 12px at a 16px root
        "4": "1rem", // 16px at a 16px root
        "5": "1.25rem", // 20px at a 16px root
        "6": "1.5rem", // 24px at a 16px root
        "7": "1.75rem", // 28px at a 16px root
        "8": "2rem", // 32px at a 16px root
        "9": "2.25rem", // 36px at a 16px root
        "10": "2.5rem", // 40px at a 16px root
        "11": "2.75rem", // 44px at a 16px root
        "12": "3rem", // 48px at a 16px root
        "14": "3.5rem", // 56px at a 16px root
        "16": "4rem", // 64px at a 16px root
        "20": "5rem", // 80px at a 16px root
      },
      borderRadius: {
        xs: "var(--radius-xs)",
        sm: "var(--radius-sm)",
        md: "var(--radius-md)",
        lg: "var(--radius-lg)",
        xl: "var(--radius-xl)",
        "2xl": "var(--radius-2xl)",
      },
      boxShadow: {
        // Elevation ladder — values live in packages/tokens (static.ts) and are
        // consumed via the generated CSS variables. Do not hardcode values here.
        e0: "var(--elevation-e0)",
        e1: "var(--elevation-e1)",
        e2: "var(--elevation-e2)",
        e3: "var(--elevation-e3)",
        // Fold Tailwind's default utilities into the ladder so existing
        // shadow-sm / shadow / shadow-md / shadow-lg usages obey E0–E3
        // (E2/E3 are overlays only — see DESIGN.md).
        sm: "var(--elevation-e1)",
        DEFAULT: "var(--elevation-e1)",
        md: "var(--elevation-e2)",
        lg: "var(--elevation-e3)",
        xl: "var(--elevation-e3)",
        "2xl": "var(--elevation-e3)",
        none: "none",
      },
      colors: {
        // ── Legacy primitives (kept during migration, remove after) ──
        primary: {
          DEFAULT: 'var(--interactive-primary)',
          hover: 'var(--interactive-primary-hover)',
          light: 'var(--brand-accent)',
        },
        secondary: {
          DEFAULT: 'var(--text-secondary)',
        },
        accent: {
          DEFAULT: 'var(--brand-accent)',
        },
        blue: {
          50: "#EFF6FF",
          100: "#DBEAFE",
          200: "#BFDBFE",
          300: "#93C5FD",
          400: "#60A5FA",
          500: "#3B82F6",
          600: "#2563EB",
          700: "#1D4ED8",
          800: "#1E40AF",
          900: "#1E3A8A",
          950: "#172554",
        },
        gray: {
          0: "#FFFFFF",
          25: "#FCFCFD",
          50: "#F9FAFB",
          100: "#F3F4F6",
          200: "#E5E7EB",
          300: "#D1D5DB",
          400: "#9CA3AF",
          500: "#6B7280",
          600: "#4B5563",
          700: "#374151",
          800: "#1F2937",
          900: "#111827",
          950: "#0D1117",
        },

        // ── Semantic: Content (text colors) ──
        // Usage: text-content, text-content-secondary, text-content-tertiary, etc.
        content: {
          DEFAULT: 'var(--text-primary)',
          secondary: 'var(--text-secondary)',
          tertiary: 'var(--text-tertiary)',
          disabled: 'var(--text-disabled)',
          placeholder: 'var(--text-placeholder)',
          inverse: 'var(--text-inverse)',
          brand: 'var(--text-brand)',
          link: 'var(--text-link)',
          'link-hover': 'var(--text-link-hover)',
        },

        // ── Semantic: Surfaces (background colors) ──
        // Usage: bg-surface-page, bg-surface-card, bg-surface-muted, etc.
        surface: {
          page: 'var(--surface-page)',
          card: 'var(--surface-card)',
          subtle: 'var(--surface-subtle)',
          muted: 'var(--surface-muted)',
          elevated: 'var(--surface-elevated)',
          sunken: 'var(--surface-sunken)',
          hover: 'var(--surface-hover)',
          inverse: 'var(--surface-inverse)',
          'inverse-subtle': 'var(--surface-inverse-subtle)',
        },

        // ── Semantic: Edges (border colors) ──
        // Usage: border-edge, border-edge-subtle, border-edge-strong, etc.
        edge: {
          DEFAULT: 'var(--border-default)',
          subtle: 'var(--border-subtle)',
          strong: 'var(--border-strong)',
          control: 'var(--border-control)',
          muted: 'var(--border-muted)',
          focus: 'var(--border-focus)',
          error: 'var(--border-error)',
        },

        // ── Semantic: Interactive ──
        // Usage: bg-interactive, hover:bg-interactive-hover, etc.
        interactive: {
          DEFAULT: 'var(--interactive-primary)',
          hover: 'var(--interactive-primary-hover)',
          active: 'var(--interactive-primary-active)',
          disabled: 'var(--interactive-disabled)',
          subtle: 'var(--interactive-subtle)',
          'subtle-hover': 'var(--interactive-subtle-hover)',
          muted: 'var(--interactive-muted)',
        },

        // ── Semantic: Status ──
        // Usage: text-status-success, bg-status-success-bg, border-status-success-border
        status: {
          success: 'var(--status-success)',
          'success-bg': 'var(--status-success-bg)',
          'success-border': 'var(--status-success-border)',
          'success-subtle': 'var(--status-success-subtle)',

          warning: 'var(--status-warning)',
          'warning-bg': 'var(--status-warning-bg)',
          'warning-border': 'var(--status-warning-border)',
          'warning-subtle': 'var(--status-warning-subtle)',

          danger: 'var(--status-danger)',
          'danger-bg': 'var(--status-danger-bg)',
          'danger-border': 'var(--status-danger-border)',
          'danger-subtle': 'var(--status-danger-subtle)',

          info: 'var(--status-info)',
          'info-bg': 'var(--status-info-bg)',
          'info-border': 'var(--status-info-border)',
          'info-subtle': 'var(--status-info-subtle)',

          neutral: 'var(--status-neutral)',
          'neutral-bg': 'var(--status-neutral-bg)',
          'neutral-border': 'var(--status-neutral-border)',
          'neutral-subtle': 'var(--status-neutral-subtle)',

          brand: 'var(--status-brand)',
          'brand-bg': 'var(--status-brand-bg)',
          'brand-border': 'var(--status-brand-border)',
          'brand-subtle': 'var(--status-brand-subtle)',

          // `owner` (violet) and `board` (pink) are StatusVariant members in
          // packages/ui and their tokens are defined in tokens.css, but this
          // config never declared them — so getStatusClasses('owner') returned
          // classes that emitted NO CSS and StatusDot rendered invisibly.
          // apps/admin/tailwind.config.ts already carries them for the same
          // reason. Guarded by `pnpm guard:web-semantic-css`.
          owner: 'var(--status-owner)',
          'owner-bg': 'var(--status-owner-bg)',
          'owner-border': 'var(--status-owner-border)',
          'owner-subtle': 'var(--status-owner-subtle)',

          board: 'var(--status-board)',
          'board-bg': 'var(--status-board-bg)',
          'board-border': 'var(--status-board-border)',
          'board-subtle': 'var(--status-board-subtle)',

          premium: 'var(--status-premium)',
          'premium-bg': 'var(--status-premium-bg)',
          'premium-border': 'var(--status-premium-border)',
          'premium-subtle': 'var(--status-premium-subtle)',
        },

        // ── Semantic: Navigation ──
        nav: {
          'text-active': 'var(--nav-text-active)',
          'text-inactive': 'var(--nav-text-inactive)',
          'text-muted': 'var(--nav-text-muted)',
          'bg-active': 'var(--nav-bg-active)',
          'bg-hover': 'var(--nav-bg-hover)',
        },
      },

      // ── Ring colors (focus ring utilities) ──
      ringColor: {
        focus: 'var(--border-focus)',
        error: 'var(--border-error)',
      },

      // ── Motion: transition durations ──
      transitionDuration: {
        instant: 'var(--motion-duration-instant)',
        micro: 'var(--motion-duration-micro)',
        quick: 'var(--motion-duration-quick)',
        standard: 'var(--motion-duration-standard)',
        slow: 'var(--motion-duration-slow)',
        expressive: 'var(--motion-duration-expressive)',
      },

      // ── Motion: easing functions ──
      transitionTimingFunction: {
        standard: 'var(--ease-standard)',
        enter: 'var(--ease-enter)',
        exit: 'var(--ease-exit)',
        bounce: 'var(--ease-bounce)',
      },

      keyframes: {
        draw: {
          to: { strokeDashoffset: '0' },
        },
      },
      animation: {
        draw: 'draw 600ms ease-out forwards',
      },
    },
  },
  plugins: [
    /*
     * Site-frame breakpoints. The public-site components respond to the width
     * of their `.site-frame` container, not the window, so the editor canvas
     * can render a true phone or tablet layout inside a desktop browser (v4
     * device preview). `site-md:` is `md:` with the same 768px threshold,
     * measured against the frame.
     *
     * On the public site the frame spans the viewport, so behaviour there is
     * unchanged — with one hairline difference: a container's width excludes
     * the vertical scrollbar and a media query's does not.
     *
     * Every render root of public-site components must carry `site-frame`,
     * because a variant with no container to query never matches, and the
     * page would collapse to its phone layout on every screen.
     * `__tests__/public-site/site-frame.test.ts` enforces both halves.
     */
    plugin(({ addUtilities, addVariant, theme }) => {
      addUtilities({
        ".site-frame": { "container-type": "inline-size", "container-name": "site" },
      });
      const screens = theme("screens") as Record<string, string>;
      for (const [name, width] of Object.entries(screens)) {
        addVariant(`site-${name}`, `@container site (min-width: ${width})`);
      }
    }),
    /*
     * Container-query variants. `.cq` makes an element a size container named
     * `cq`; `cq-sm|md|lg|xl:` then apply from 480 / 720 / 960 / 1280px of THAT element's
     * width, not the window's. Use them for components whose room depends on
     * the shell (sidebar, top nav) rather than the device. Touch heights stay
     * on viewport `md:` — touch size follows the device, not the box.
     *
     * The name is `cq`, never `site`, so these cannot match the public site's
     * `.site-frame` container. A `cq-*` variant with no `.cq` ancestor never
     * matches; `__tests__/styles/container-queries.test.ts` enforces that every
     * consumer carries one. KEEP IDENTICAL to the matching block in
     * `apps/admin/tailwind.config.ts`.
     */
    plugin(({ addUtilities, addVariant }) => {
      addUtilities({
        ".cq": { "container-type": "inline-size", "container-name": "cq" },
      });
      addVariant("cq-sm", "@container cq (min-width: 480px)");
      addVariant("cq-md", "@container cq (min-width: 720px)");
      addVariant("cq-lg", "@container cq (min-width: 960px)");
      addVariant("cq-xl", "@container cq (min-width: 1280px)");
    }),

    /**
     * The sidebar's form, by CSS alone. The sidebar's root carries
     * `data-form` (auto | rail | drawer) and `data-expanded` (the saved
     * choice); `auto` is the rail below 1280px and the saved choice from there.
     * `nav-full:` is the full sidebar and the drawer, `nav-rail:` is exactly the
     * rest: `not all and (min-width: 1280px)` is the complement of
     * `(min-width: 1280px)`, so no width falls in both or in neither. Each
     * variant reaches the root itself and everything inside it. The server's
     * HTML is right for both forms because nothing here runs in the browser's
     * script. Pinned by `__tests__/styles/nav-variants.test.ts`.
     */
    plugin(({ addVariant }) => {
      addVariant("nav-full", [
        '&[data-form="drawer"]',
        '[data-form="drawer"] &',
        '@media (min-width: 1280px) { &[data-form="auto"][data-expanded="true"] }',
        '@media (min-width: 1280px) { [data-form="auto"][data-expanded="true"] & }',
      ]);
      addVariant("nav-rail", [
        '&[data-form="rail"]',
        '[data-form="rail"] &',
        '&[data-form="auto"][data-expanded="false"]',
        '[data-form="auto"][data-expanded="false"] &',
        '@media not all and (min-width: 1280px) { &[data-form="auto"] }',
        '@media not all and (min-width: 1280px) { [data-form="auto"] & }',
      ]);
    }),

    /**
     * `short:` applies when the window is at most 32rem (512px) tall: a phone on
     * its side, a laptop at 200% zoom, a desktop at 400%. Use it for things that
     * take height for granted, such as a sticky bar or a fixed-height drawing
     * pad, so they give the page back when there is little of it. Tailwind
     * emits it BEFORE the width screens, so where both match an `md:` class
     * beats a `short:` one: do not set one property with both
     * (`__tests__/styles/short-variant.test.ts`).
     */
    plugin(({ addVariant }) => {
      addVariant("short", "@media (max-height: 32rem)");
    }),
  ],
};

export default config;
