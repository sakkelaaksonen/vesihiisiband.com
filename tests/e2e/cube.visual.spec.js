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

// Shading while turning: held mid-drag. Reduced motion, so there's no
// speed-dependent stretch and the picture is repeatable.
for (const [name, dx, dy] of [
  ['left-right', -0.35, 0],
  ['up-down', 0, 0.3],
]) {
  test(`mid-turn ${name}`, async ({ page }) => {
    await open(page, 'reduced=1&auto=0', 1);
    await page.addStyleTag({ content: HIDE_FLICKER });
    const { width, height } = page.viewportSize();
    await page.mouse.move(width / 2, height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) {
      await page.mouse.move(width / 2 + (dx * width * i) / 10, height / 2 + (dy * height * i) / 10);
    }
    await freeze(page, 0);
    await expect(page).toHaveScreenshot(`mid-turn-${name}.png`);
    await page.mouse.up();
  });
}

// The intro roll's first frame: three faces, tilted. The roll (a CSS
// animation) is paused from the start, and the clock is held so cube.js's
// fallback timer can't end the intro.
test('intro start', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '.cube[data-axis="intro"] { animation-play-state: paused !important }';
      document.head.append(style);
    });
  });
  await open(page, 'reduced=0&auto=0', 1);
  await page.waitForFunction(() => document.querySelector('.cube').dataset.axis === 'intro');
  await page.addStyleTag({ content: `${HIDE_FLICKER} .cube-fade { display: none }` });
  await freeze(page, 0);
  // Keep only the roll (paused at its start) and cancel the other animations,
  // as Playwright's default would; but its default would also fast-forward
  // the roll to its end, hence 'allow'.
  await page.evaluate(() => {
    for (const a of document.getAnimations()) if (a.animationName !== 'intro-roll') a.cancel();
  });
  await expect(page).toHaveScreenshot('intro-start.png', { animations: 'allow' });
});
