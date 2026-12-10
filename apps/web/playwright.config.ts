import { defineConfig } from "@playwright/test";

const PORT = 3277;

// Runs against the system's Microsoft Edge (no browser download). WebGL is rendered on the
// CPU so the tests behave the same on machines without a GPU; VALENCE_GPU=1 uses the real one.
export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: "msedge",
    headless: true,
    viewport: { width: 1440, height: 900 },
    launchOptions: { args: process.env.VALENCE_GPU ? ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] },
    trace: "retain-on-failure",
  },
  webServer: {
    command: `npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
