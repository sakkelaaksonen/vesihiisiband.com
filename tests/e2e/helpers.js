/* Shared helpers for the browser tests. */

/** Open the site with query flags and a face, e.g. open(page, 'reduced=1', 3). */
export async function open(page, query, face) {
  await page.goto(`/?${query}${face ? `#${face}` : ''}`);
  await page.locator('.cube__face').nth(5).waitFor({ state: 'attached' });
}

/** The die number of the face currently in front (the only one shown). */
export const front = (page) =>
  page.evaluate(() => document.querySelector('.cube__face:not([hidden])')?.dataset.face);

/** Wait until the cube is at rest (only the front face shown). */
export const settled = (page) =>
  page.waitForFunction(() => document.querySelectorAll('.cube__face:not([hidden])').length === 1);

/** Pause every animation at time t (ms), for repeatable screenshots. */
export const freeze = (page, t = 0) =>
  page.evaluate((t) => {
    for (const a of document.getAnimations()) {
      a.pause();
      a.currentTime = t;
    }
  }, t);

/** The front face's element locator. */
export const frontFace = (page) => page.locator('.cube__face:not([hidden])');
