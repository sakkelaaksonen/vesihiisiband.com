import { expect, test } from '@playwright/test';
import { freeze, frontFace, open, settled } from './helpers.js';

/*
  Screenshot every face with all animations paused at fixed times, so
  layout and effects can be compared before and after a change. The flicker
  is hidden (its cycle length is random on each load), and so is the film
  grain: noise doesn't compress, and it made the baseline images ~5x
  bigger.
*/
const HIDE_FLICKER = '.texture__flicker, .texture__grain { display: none !important }';

for (const face of [1, 2, 3, 4, 5, 6]) {
  for (const t of [0, 7000]) {
    test(`face ${face} at ${t / 1000}s`, async ({ page }) => {
      await open(page, 'reduced=0&auto=0', face);
      await settled(page);
      await page.addStyleTag({ content: HIDE_FLICKER });
      await freeze(page, t);
      await expect(page).toHaveScreenshot(`face-${face}-t${t / 1000}.png`);
    });
  }
}

test('controls with the social menu open', async ({ page }) => {
  await open(page, 'reduced=0&auto=1', 1);
  await settled(page);
  await frontFace(page).locator('.social__toggle').click();
  await page.waitForTimeout(500); // menu slide-out
  await page.addStyleTag({ content: HIDE_FLICKER });
  await freeze(page, 0);
  await page.evaluate(() =>
    document.querySelectorAll('.autoplay').forEach((b) => {
      b.style.setProperty('--autoplay-p', '90deg');
    }),
  );
  await expect(page).toHaveScreenshot('controls.png');
});

for (const face of [3, 4, 6]) {
  test(`face ${face} with reduced motion`, async ({ page }) => {
    await open(page, 'reduced=1&auto=0', face);
    await page.addStyleTag({ content: HIDE_FLICKER });
    await freeze(page, 0);
    await expect(page).toHaveScreenshot(`face-${face}-reduced.png`);
  });
}
