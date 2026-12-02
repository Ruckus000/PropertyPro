import { afterEach, describe, expect, it, vi } from "vitest";

// `next build` empties its folder except `cache/` (recursiveDelete(distDir, /^cache/)).
// A dev server writing into what it empties makes Next 15.5.29 retry forever.
const configs = {
  web: () => import("../../next.config"),
  admin: () => import("../../../admin/next.config"),
};

async function distDir(app: keyof typeof configs, nodeEnv: "development" | "production") {
  vi.stubEnv("NODE_ENV", nodeEnv);
  vi.resetModules();
  return (await configs[app]()).default.distDir;
}

describe.each(["web", "admin"] as const)("%s build folder", (app) => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("builds into .next, where Vercel, turbo and perf-check look for it", async () => {
    expect(await distDir(app, "production")).toBe(".next");
  });

  it("keeps the dev server out of everything a build empties", async () => {
    expect(await distDir(app, "development")).toMatch(/^\.next\/cache\/./);
  });
});
