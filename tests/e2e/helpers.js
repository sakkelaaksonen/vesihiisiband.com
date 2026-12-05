/* Shared helpers for the browser tests. */

/**
 * Open the site with query flags and a face, e.g. open(page, 'reduced=1', 3),
 * and wait until cube.js has placed a face (faces have a data-slot once
 * they're shown).
 */
export async function open(page, query, face) {
  await page.goto(`/?${query}${face ? `#${face}` : ''}`);
  await page.locator('.cube__face[data-slot]').first().waitFor({ state: 'attached' });
}

/** The die number of the face in front. */
export const front = (page) =>
  page.evaluate(() => document.querySelector('.cube__face[data-slot="front"]')?.dataset.face);

/** Wait until the cube is at rest (only the front face shown). */
export const settled = (page) =>
  page.waitForFunction(() => document.querySelectorAll('.cube__face[data-slot]').length === 1);

/** Pause every animation at time t (ms), for repeatable screenshots. */
export const freeze = (page, t = 0) =>
  page.evaluate((t) => {
    for (const a of document.getAnimations()) {
      a.pause();
      a.currentTime = t;
    }
  }, t);

/** The front face's element locator. */
export const frontFace = (page) => page.locator('.cube__face[data-slot="front"]');
