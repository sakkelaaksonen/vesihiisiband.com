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

// Flying out of the doomed cube lands on face 1, which should look just like
// face 1 on a fresh load (same baseline).
for (const from of [1, 6]) {
  test(`face 1 after the doomed cube, entered from face ${from}`, async ({ page }) => {
    await open(page, 'reduced=0&auto=0', from);
    await settled(page);
    await page.keyboard.type('iddqd');
    await expect(page.locator('html')).toHaveClass(/\binside\b/); // flown in
    await page.keyboard.press('Escape');
    await expect(page.locator('.doomed')).toBeHidden();
    await settled(page);
    await page.waitForTimeout(100); // the redraw after landing
    await page.addStyleTag({ content: HIDE_FLICKER });
    await freeze(page, 0);
    await expect(page).toHaveScreenshot('face-1-t0.png');
  });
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

// Inside the doomed cube, held mid-drag: two walls meeting at a corner, the
// one turning away darker, with the ceiling and floor (or side walls). The
// video is hidden: it keeps playing, so its frame would differ every run.
for (const [name, dx, dy] of [
  ['left-right', -0.4, 0],
  ['up-down', 0, 0.35],
]) {
  test(`inside mid-turn ${name}`, async ({ page }) => {
    await open(page, 'reduced=1&auto=0', 1);
    await page.keyboard.type('iddqd');
    await expect(page.locator('html')).toHaveClass(/\binside\b/);
    await page.addStyleTag({
      content: `${HIDE_FLICKER} .doomed__video { visibility: hidden !important }`,
    });
    const { width, height } = page.viewportSize();
    await page.mouse.move(width / 3, height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) {
      await page.mouse.move(width / 3 + (dx * width * i) / 10, height / 2 + (dy * height * i) / 10);
    }
    await freeze(page, 0);
    await expect(page).toHaveScreenshot(`inside-mid-turn-${name}.png`);
    await page.mouse.up();
  });
}

// The intro roll's first frame: three faces, tilted. The roll runs on
// requestAnimationFrame (cube.js), which the held clock stops at its start.
test('intro start', async ({ page }) => {
  await page.clock.install();
  await open(page, 'reduced=0&auto=0', 1);
  await page.locator('.cube__face[data-slot="intro-left"]').waitFor({ state: 'attached' });
  await page.addStyleTag({ content: `${HIDE_FLICKER} .cube-fade { display: none }` });
  await freeze(page, 0);
  await expect(page).toHaveScreenshot('intro-start.png');
});
