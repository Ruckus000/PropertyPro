import { describe, expect, it, vi } from "vitest";

vi.mock("@sentry/nextjs", () => ({
  withSentryConfig: (config: { redirects?: () => Promise<unknown[]> }) => config,
}));

// Regression: `www.getpropertypro.com/terms` and `/privacy` 308'd to
// `terms.` / `privacy.getpropertypro.com`, which render "Community not found".
// Middleware reads an unknown one-segment apex path as a retired community
// slug; a config redirect runs first and sends the short form to the real page.
describe("next.config legal short links", () => {
  it.each(["terms", "privacy", "accessibility"])(
    "permanently redirects /%s to its /legal page",
    async (page) => {
      const nextConfig = (await import("../../next.config")).default;
      const redirects = await nextConfig.redirects!();

      expect(redirects).toContainEqual({
        source: `/${page}`,
        destination: `/legal/${page}`,
        permanent: true,
      });
    },
  );
});
