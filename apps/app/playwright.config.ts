import { defineConfig, devices } from "@playwright/test";

// Drives the built app in a real browser so UX regressions (blocking overlays,
// dead taps) get caught. Screenshots land in e2e/shots for eyeballing.
const PORT = 4319;
const BASE = `http://localhost:${PORT}/tapestry/`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  reporter: "line",
  use: {
    baseURL: BASE,
  },
  // Two portrait phones: a normal one and a small one to catch cramped layouts.
  projects: [
    { name: "pixel5", use: { ...devices["Pixel 5"] } },
    {
      name: "small",
      use: { viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    },
  ],
  webServer: {
    command: `pnpm exec vite build && pnpm exec vite preview --port ${PORT} --strictPort`,
    url: BASE,
    reuseExistingServer: false,
    timeout: 120000,
  },
});
