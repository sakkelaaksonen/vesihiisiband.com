/*
  Browser tests. Playwright starts the server itself:
    npm run test:e2e        - the Vite dev server (the source, src/)
    npm run test:e2e:build  - a fresh production build (dist/), via vite
                              preview, to check the built site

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

// Own ports, so the tests can run next to `npm run dev` (Vite allows one dev
// server per project unless told otherwise: --bypass-lock).
const BUILD = Boolean(process.env.E2E_BUILD);
const PORT = BUILD ? 5180 : 5179;
const SERVER = BUILD
  ? `npx vite build && npx vite preview --port ${PORT} --strictPort`
  : `npx vite --port ${PORT} --strictPort --bypass-lock`;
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
    command: SERVER,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !BUILD, // a build run always builds fresh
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
