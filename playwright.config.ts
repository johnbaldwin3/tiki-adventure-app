import { defineConfig, devices } from "@playwright/test";

const MOCK_SUPABASE_PORT = 54329;
const MOCK_SUPABASE_URL = `http://127.0.0.1:${MOCK_SUPABASE_PORT}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "on-first-retry",
  },
  projects: [
    // Signs in once; the projects below start from that session.
    {
      name: "setup",
      testMatch: /auth\.setup\.ts/,
      use: { launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } },
    },
    {
      name: "chromium",
      testIgnore: /(db-down|recipes|collections|styles|critique|rums|we-tried)\.spec\.ts/,
      dependencies: ["setup"],
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH },
        storageState: "e2e/.auth/john.json",
      },
    },
    // Chromium-based mobile viewport (avoids requiring a separate WebKit install).
    {
      name: "mobile-chrome",
      testIgnore: /(db-down|recipes|collections|styles|critique|rums|we-tried)\.spec\.ts/,
      dependencies: ["setup"],
      use: {
        ...devices["Pixel 7"],
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH },
        storageState: "e2e/.auth/john.json",
      },
    },
    // Adds, edits and deletes our own recipes, which changes the list every
    // other spec counts on -- so it runs on its own, after them.
    {
      name: "recipes",
      testMatch: /(recipes|collections|styles|critique|rums|we-tried)\.spec\.ts/,
      dependencies: ["chromium", "mobile-chrome"],
      fullyParallel: false,
      use: {
        ...devices["Pixel 7"],
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH },
        storageState: "e2e/.auth/john.json",
      },
    },
    // Flips the mock database "down", so it must run on its own after the
    // other projects finish (the mock server is shared).
    {
      name: "db-down",
      testMatch: /db-down\.spec\.ts/,
      dependencies: ["recipes"],
      fullyParallel: false,
      use: {
        ...devices["Pixel 7"],
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH },
        storageState: "e2e/.auth/john.json",
      },
    },
  ],
  // The app under test talks to a local PostgREST stand-in
  // (e2e/mock-supabase.mjs) seeded from seed-data/cocktails.json rather than
  // the real Supabase project: e2e runs stay deterministic, never touch
  // production data, and work in environments that can't reach supabase.co.
  // NEXT_PUBLIC_* vars are inlined at build time, so the e2e build goes to
  // its own dist dir (.next-e2e) and never clobbers a normal `.next` build.
  webServer: [
    {
      command: `node e2e/mock-supabase.mjs`,
      url: `${MOCK_SUPABASE_URL}/rest/v1/tasters`,
      env: { MOCK_SUPABASE_PORT: String(MOCK_SUPABASE_PORT) },
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: "npm run build && npm run start -- -p 3100",
      url: "http://127.0.0.1:3100",
      env: {
        NEXT_DIST_DIR: ".next-e2e",
        NEXT_PUBLIC_SUPABASE_URL: MOCK_SUPABASE_URL,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "e2e-mock-anon-key",
        // The AI recipe helper talks to the mock's OpenRouter stand-in, and
        // may fetch the mock's recipe page on 127.0.0.1.
        TIKI_OPEN_ROUTER_API_KEY: "e2e-openrouter-key",
        OPENROUTER_BASE_URL: `${MOCK_SUPABASE_URL}/__openrouter`,
        IMPORT_ALLOW_PRIVATE_HOSTS: "1",
        // Barcode lookups go to the mock's Open Food Facts / UPCitemdb stand-ins.
        OPEN_FOOD_FACTS_BASE_URL: `${MOCK_SUPABASE_URL}/__off`,
        UPCITEMDB_BASE_URL: `${MOCK_SUPABASE_URL}/__upcitemdb`,
        // App emails (invite approvals) go to the mock's Resend stand-in.
        RESEND_API_KEY: "e2e-resend-key",
        RESEND_BASE_URL: `${MOCK_SUPABASE_URL}/__resend`,
      },
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
  ],
});
