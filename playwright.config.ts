import { defineConfig, devices } from "@playwright/test";

// BASE_URL=https://karavayki.github.io/capybara-roam-web/ npm run e2e   checks the live site instead of a local build
const live = process.env.BASE_URL;

export default defineConfig({
  testDir: "e2e",
  timeout: 240_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: live ?? "http://localhost:4173/",
    viewport: { width: 1024, height: 640 },
    // CHROMIUM_PATH lets a machine without Playwright's own browser use another Chromium
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist", "--no-sandbox"] },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1024, height: 640 } } }],
  webServer: live ? undefined : { command: "npm run preview", url: "http://localhost:4173/", reuseExistingServer: true, timeout: 120_000 },
});
