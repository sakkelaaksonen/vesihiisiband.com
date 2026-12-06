import { expect, test } from '@playwright/test';
import { front, frontFace, open, settled } from './helpers.js';

// Reduced motion (?reduced=1) keeps turns short and skips the intro roll;
// auto=0 keeps the auto-rotator out of the way.
const STILL = 'reduced=1&auto=0';

test('faces get their themes and extra layers', async ({ page }) => {
  await open(page, STILL, 1);
  const faces = await page.evaluate(() =>
    [...document.querySelectorAll('.cube__face')].map((f) => ({
      face: f.dataset.face,
      theme: f.dataset.theme,
      lofi: f.querySelectorAll('.lofi').length,
      mist: f.querySelectorAll('.mist').length,
    })),
  );
  expect(faces.map((f) => f.theme)).toEqual([
    'logo',
    'toad',
    'thundra',
    'dozen',
    'portrait',
    'grid',
  ]);
  expect(faces.map((f) => f.lofi)).toEqual([0, 0, 0, 0, 2, 0]);
  expect(faces.map((f) => f.mist)).toEqual([0, 0, 0, 0, 0, 1]);
});

test('arrow keys turn the cube in die order', async ({ page }) => {
  await open(page, STILL, 1);
  const seen = [await front(page)];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('ArrowLeft');
    await settled(page);
    await expect.poll(() => front(page)).not.toBe(seen.at(-1));
    seen.push(await front(page));
  }
  expect(seen).toEqual(['1', '4', '6', '3', '1']);
});

for (const n of ['1', '2', '3', '4', '5', '6']) {
  test(`#${n} opens on face ${n}`, async ({ page }) => {
    await open(page, STILL, n);
    expect(await front(page)).toBe(n);
  });
}

test('changing the hash turns to that face, even the opposite one', async ({ page }) => {
  await open(page, STILL, 1);
  await page.evaluate(() => {
    location.hash = '#6';
  });
  await expect.poll(() => front(page)).toBe('6');
  await expect(page).toHaveURL(/#6$/);
});

test('the hash follows the front face', async ({ page }) => {
  await open(page, STILL, 1);
  await page.keyboard.press('ArrowLeft');
  await expect(page).toHaveURL(/#4$/);
});

test('social menu opens, and closes with Escape', async ({ page }) => {
  await open(page, STILL, 1);
  const toggle = frontFace(page).locator('.social__toggle');
  const links = frontFace(page).locator('.social__link');
  await expect(links.first()).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  for (let i = 0; i < 3; i++) await expect(links.nth(i)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(links.first()).toBeHidden();
});

test('play/pause reloads with ?auto flipped and keeps the face', async ({ page }) => {
  await open(page, 'reduced=1&auto=1', 2);
  await expect(page.locator('html')).toHaveClass(/auto-on/);
  await frontFace(page).locator('.autoplay').click();
  await expect(page).toHaveURL(/auto=0.*#2$/);
  await expect(page.locator('html')).not.toHaveClass(/auto-on/);
  expect(await front(page)).toBe('2');
});

test('the (i) button links to the info page', async ({ page }) => {
  await open(page, STILL, 1);
  await frontFace(page).locator('.info').click();
  await expect(page).toHaveURL(/info\.html$/);
  await expect(page.getByRole('heading', { name: 'Technical Rider' })).toBeVisible();
});

test('iddqd goes inside the cube; (x), Escape and iddqd come back out', async ({ page }) => {
  const doomed = page.locator('.doomed');
  const html = page.locator('html');
  await open(page, STILL, 3);
  await expect(doomed).toBeHidden();

  await page.keyboard.type('iddqd');
  await expect(html).toHaveClass(/\binside\b/);
  await expect(doomed).toBeVisible();
  await expect(page).toHaveURL(/#3$/); // a secret: not in the URL

  await page.locator('.doomed__close').click();
  await expect(doomed).toBeHidden();
  await settled(page);
  expect(await front(page)).toBe('1'); // always back out through face 1
  await expect(page).toHaveURL(/#1$/);

  await page.keyboard.type('iddqd');
  await expect(html).toHaveClass(/\binside\b/);
  await page.keyboard.press('Escape');
  await expect(doomed).toBeHidden();

  await page.keyboard.type('iddqd');
  await expect(html).toHaveClass(/\binside\b/);
  await page.keyboard.type('iddqd');
  await expect(doomed).toBeHidden();
  expect(await front(page)).toBe('1');
});

test('arrow keys turn the room inside the doomed cube, then it rests', async ({ page }) => {
  await open(page, STILL, 2);
  await page.keyboard.type('iddqd');
  await expect(page.locator('html')).toHaveClass(/\binside\b/);
  const room = page.locator('.doomed__room');
  // Record every turn the room takes (a turn is over in ~250ms).
  await page.evaluate(() => {
    window.roomTurns = new Set();
    const el = document.querySelector('.doomed__room');
    new MutationObserver(() => {
      const m = /rotate([XY])/.exec(el.style.transform);
      if (m) window.roomTurns.add(m[1]);
    }).observe(el, { attributes: true, attributeFilter: ['style'] });
  });
  for (const [key, axis] of [
    ['ArrowLeft', 'Y'],
    ['ArrowUp', 'X'],
  ]) {
    await page.keyboard.press(key);
    await expect.poll(() => page.evaluate((a) => window.roomTurns.has(a), axis)).toBe(true);
    await expect(room).not.toHaveAttribute('style', /rotate/); // back at rest
    await expect(page.locator('.doomed__wall--copy').first()).toHaveCSS('visibility', 'hidden');
  }
  // Still inside, and the cube outside hasn't turned.
  await expect(page.locator('html')).toHaveClass(/\binside\b/);
  expect(await front(page)).toBe('2');
});

test('six taps on the moon go inside the cube', async ({ page }) => {
  await open(page, STILL, 6);
  const moon = frontFace(page).locator('.moon');
  for (let i = 0; i < 5; i++) await moon.click();
  await expect(page.locator('.doomed')).toBeHidden();
  await moon.click();
  await expect(page.locator('html')).toHaveClass(/\binside\b/);
  await expect(page.locator('.doomed')).toBeVisible();
});

test('?faceid=1 shows the badges, ?nologo=1 hides the social links', async ({ page }) => {
  await open(page, `${STILL}&faceid=1&nologo=1`, 1);
  await expect(frontFace(page).locator('.cube__debug')).toBeVisible();
  await expect(frontFace(page).locator('.social')).toBeHidden();
});

test('reduced motion follows ?reduced', async ({ page }) => {
  await open(page, 'reduced=1&auto=0', 3);
  await expect(page.locator('html')).toHaveClass(/motion-reduced/);
  await open(page, 'reduced=0&auto=0', 3);
  await expect(page.locator('html')).not.toHaveClass(/motion-reduced/);
});

test('the star picture loads only on the face that shows it', async ({ page }) => {
  const starRequests = (face) => {
    const urls = [];
    const onRequest = (r) => /grumbaum/.test(r.url()) && urls.push(r.url());
    page.on('request', onRequest);
    return async () => {
      await open(page, STILL, face);
      await page.waitForLoadState('networkidle');
      page.off('request', onRequest);
      return urls.length;
    };
  };
  expect(await starRequests(2)()).toBe(0); // toad: no star
  expect(await starRequests(1)()).toBe(1); // logo: the star
});

test('the portrait backdrop tiles fit whole halftone dots (seamless scroll)', async ({ page }) => {
  await open(page, STILL, 5);
  const r = await page.evaluate(() => {
    const layer = document.querySelector('.lofi--bg > .lofi__halftone');
    const dots = layer.querySelector('.lofi__dots');
    const [dot, photo] = getComputedStyle(dots).backgroundSize.split(', ');
    const [tw, th] = photo.split(' ').map(Number.parseFloat);
    return {
      dot,
      tw,
      th,
      layerW: Number.parseFloat(getComputedStyle(layer).width),
      viewport: innerWidth,
    };
  });
  const whole = (n) => Math.abs(n / 7 - Math.round(n / 7)) < 1e-6;
  expect(r.dot).toBe('7px 7px');
  expect(whole(r.tw) && whole(r.th)).toBe(true);
  expect(Math.abs(r.tw - r.viewport)).toBeLessThanOrEqual(3.5); // ~ the face width
  expect(r.layerW).toBeCloseTo(2 * r.tw, 3);
  expect(Math.abs(r.tw / r.th / (960 / 769) - 1)).toBeLessThan(0.01); // photo shape kept
});

test('no errors in the console', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  for (const n of [1, 2, 3, 4, 5, 6]) await open(page, 'reduced=0&auto=0', n);
  expect(errors).toEqual([]);
});
