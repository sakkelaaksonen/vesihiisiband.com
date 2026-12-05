import { expect, test } from '@playwright/test';
import { open } from './helpers.js';

/*
  The turning geometry lives in cube.css (data-axis, data-slot, --angle,
  --stretch). Check it against the transforms written out directly: drag
  the cube part way, hold, and compare the browser's computed matrices for
  the cube and each visible face with reference transforms for the same
  angle and stretch.
*/

const SLOT_ANGLES = { front: 0, turn: 90, back: 180, anti: -90 };

async function holdDrag(page, dx, dy) {
  const { width, height } = page.viewportSize();
  await page.mouse.move(width / 2, height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(width / 2 + (dx * i) / 10, height / 2 + (dy * i) / 10);
  }
}

// Computed matrices of the cube and its shown faces, next to the matrices of
// reference transforms (applied to a probe element of the same size).
const compare = (page) =>
  page.evaluate((slotAngles) => {
    const cube = document.querySelector('.cube');
    const axis = cube.dataset.axis;
    const rot = axis === 'x' ? 'rotateX' : 'rotateY';
    const depth = (axis === 'x' ? innerHeight : innerWidth) / 2;
    const angle = cube.style.getPropertyValue('--angle');
    const s = Number(cube.style.getPropertyValue('--stretch'));
    const [sx, sy] = axis === 'x' ? [1 - s / 2, 1 + s] : [1 + s, 1 - s / 2];
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;inset:0';
    cube.parentElement.append(probe);
    const matrix = (transform) => {
      probe.style.transform = transform;
      return new DOMMatrix(getComputedStyle(probe).transform).toFloat64Array();
    };
    const pairs = [
      [
        new DOMMatrix(getComputedStyle(cube).transform).toFloat64Array(),
        matrix(`scale(${sx}, ${sy}) translateZ(${-depth}px) ${rot}(${angle})`),
      ],
    ];
    for (const face of cube.querySelectorAll('.cube__face[data-slot]')) {
      pairs.push([
        new DOMMatrix(getComputedStyle(face).transform).toFloat64Array(),
        matrix(`${rot}(${slotAngles[face.dataset.slot]}deg) translateZ(${depth}px)`),
      ]);
    }
    probe.remove();
    return {
      axis,
      faces: pairs.length - 1,
      worst: Math.max(...pairs.flatMap(([a, b]) => Array.from(a, (v, i) => Math.abs(v - b[i])))),
    };
  }, SLOT_ANGLES);

for (const [name, dx, dy, axis] of [
  ['left/right', -200, 0, 'y'],
  ['up/down', 0, 150, 'x'],
]) {
  test(`mid-turn geometry, ${name}`, async ({ page }) => {
    await open(page, 'reduced=0&auto=0', 1);
    await page.waitForFunction(() => !document.querySelector('.cube').dataset.axis); // intro done
    await holdDrag(page, dx, dy);
    const r = await compare(page);
    expect(r.axis).toBe(axis);
    expect(r.faces).toBe(4);
    expect(r.worst).toBeLessThan(0.01);
    await page.mouse.up();
  });
}
