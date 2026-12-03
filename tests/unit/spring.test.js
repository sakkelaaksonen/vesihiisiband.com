import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { spring, stepSpring } from '../../dist/js/spring.js';

// The site's springs (cube.js).
const FULL = spring(0.0086, 0.65);
const REDUCED = spring(0.02, 1, true);

// Run a spring at 60fps until it settles; return the path and the time.
function simulate(params, x0, target, v0 = 0) {
  const side = Math.sign(x0 - target);
  let state = { x: x0, v: v0 };
  const xs = [x0];
  for (let t = 0; t < 10000; t += 1000 / 60) {
    const next = stepSpring(state, target, params, 1000 / 60, side);
    if (next.settled) return { xs, ms: t };
    state = next;
    xs.push(state.x);
  }
  throw new Error('did not settle');
}

describe('spring', () => {
  test('settles at the target', () => {
    const { xs } = simulate(FULL, 0, 90);
    assert.ok(Math.abs(xs.at(-1) - 90) < 0.5);
  });

  test('full motion overshoots a little (about 7%), then settles within a second', () => {
    const { xs, ms } = simulate(FULL, 0, 90);
    const overshoot = Math.max(...xs) - 90;
    assert.ok(overshoot > 3 && overshoot < 10, `overshoot ${overshoot.toFixed(2)}deg`);
    assert.ok(ms < 1000, `settled after ${ms.toFixed(0)}ms`);
  });

  test('reduced motion never overshoots, even after a hard flick', () => {
    for (const v0 of [0, 0.5, 2]) {
      const { xs } = simulate(REDUCED, 0, 90, v0);
      assert.ok(Math.max(...xs) <= 90, `flick ${v0}: max ${Math.max(...xs)}`);
    }
  });

  test('reduced motion is quicker than full motion', () => {
    assert.ok(simulate(REDUCED, 0, 90).ms < simulate(FULL, 0, 90).ms);
  });

  test('springs back to flat from a partial drag', () => {
    const { xs } = simulate(FULL, 21, 0);
    assert.ok(Math.abs(xs.at(-1)) < 0.5);
  });

  test('a long frame is capped, so a stall does not blow it up', () => {
    const next = stepSpring({ x: 0, v: 0 }, 90, FULL, 5000, -1);
    assert.ok(Number.isFinite(next.x) && Math.abs(next.x) < 200);
  });
});
