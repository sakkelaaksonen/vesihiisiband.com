/*
  Browser tests (npm run test:e2e). Runs against the Vite dev server, which
  it starts itself (ES modules don't load from file:// URLs).

  Browser: $CHROMIUM if set, else the system Chromium at /usr/bin/chromium
  if there is one, else Playwright's own (npx playwright install chromium;
  always used on CI).

  Projects:
    behaviour       - tests/e2e/*.behaviour.spec.js
    visual-desktop  - tests/e2e/*.visual.spec.js at 960x540
    visual-phone    - the same at 390x844
  The screenshot baselines (tests/e2e/screenshots) are local, not in git:
  create them with npm run test:visual:update before a change, then run
  npm run test:e2e after it. Refresh them after an intended visual change.
*/
import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

const PORT = 5179;
const systemChromium =
  !process.env.CI && existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined;
const chromium = process.env.CHROMIUM ?? systemChromium;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    launchOptions: chromium ? { executablePath: chromium } : {},
  },
  expect: {
    // Small rendering noise between runs is fine; real changes are bigger.
    toHaveScreenshot: { maxDiffPixelRatio: 0.01 },
  },
  snapshotPathTemplate: 'tests/e2e/screenshots/{projectName}/{arg}{ext}',
  webServer: {
    // Own port, so it can run next to `npm run dev` (Vite allows one dev
    // server per project unless told otherwise).
    command: `npx vite public --port ${PORT} --strictPort --bypass-lock`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
  },
  projects: [
    {
      name: 'behaviour',
      testMatch: /\.behaviour\.spec\.js$/,
      use: { viewport: { width: 800, height: 450 } },
    },
    {
      // 16:9 like a laptop, but smaller, to keep the baseline images light.
      name: 'visual-desktop',
      testMatch: /\.visual\.spec\.js$/,
      use: { viewport: { width: 960, height: 540 } },
    },
    {
      name: 'visual-phone',
      testMatch: /\.visual\.spec\.js$/,
      use: { viewport: { width: 390, height: 844 } },
    },
  ],
});
