import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { MOVES, opposite, pathTo, positions, turn, turnAll } from '../../dist/js/die.js';

// The site's starting orientation (cube.js): 4 on the right of 1, which
// makes it a mirror-image die.
const START = { front: 1, top: 2, right: 4 };

// Every reachable orientation, found by turning from START.
function allOrientations() {
  const seen = new Map([[JSON.stringify(START), START]]);
  const queue = [START];
  while (queue.length) {
    const o = queue.shift();
    for (const m of MOVES) {
      const next = turn(o, ...m);
      const key = JSON.stringify(next);
      if (!seen.has(key)) {
        seen.set(key, next);
        queue.push(next);
      }
    }
  }
  return [...seen.values()];
}

describe('die', () => {
  test('opposite faces sum to 7', () => {
    for (let n = 1; n <= 6; n++) assert.equal(n + opposite(n), 7);
  });

  test('a die has exactly 24 orientations, each showing all six faces', () => {
    const all = allOrientations();
    assert.equal(all.length, 24);
    for (const o of all) {
      assert.deepEqual(Object.values(positions(o)).sort(), [1, 2, 3, 4, 5, 6]);
    }
  });

  test('turning one way and back again returns to the start', () => {
    for (const o of allOrientations()) {
      for (const [axis, dir] of MOVES) {
        assert.deepEqual(turn(turn(o, axis, dir), axis, -dir), o);
      }
    }
  });

  test('four turns the same way go all the way round', () => {
    for (const o of allOrientations()) {
      for (const m of MOVES) assert.deepEqual(turnAll(o, [m, m, m, m]), o);
    }
  });

  test('turns bring the expected face to the front', () => {
    const p = positions(START);
    assert.equal(turn(START, 'y', 1).front, p.left);
    assert.equal(turn(START, 'y', -1).front, p.right);
    assert.equal(turn(START, 'x', -1).front, p.top);
    assert.equal(turn(START, 'x', 1).front, p.bottom);
  });

  test('turning keeps the axis faces in place', () => {
    assert.equal(turn(START, 'y', 1).top, START.top); // left/right turn
    assert.equal(turn(START, 'x', 1).right, START.right); // up/down turn
  });

  test("the site's face order (mirror die, 4 right of 1)", () => {
    // From 1, swiping left four times: 1 -> 4 -> 6 -> 3 -> 1.
    const fronts = [START];
    for (let i = 0; i < 4; i++) fronts.push(turn(fronts.at(-1), 'y', -1));
    assert.deepEqual(
      fronts.map((o) => o.front),
      [1, 4, 6, 3, 1],
    );
  });

  test('pathTo finds the shortest route to every face from every orientation', () => {
    for (const o of allOrientations()) {
      for (let n = 1; n <= 6; n++) {
        const path = pathTo(o, n);
        assert.equal(turnAll(o, path).front, n);
        const expected = n === o.front ? 0 : n === opposite(o.front) ? 2 : 1;
        assert.equal(path.length, expected);
      }
    }
  });

  test('turn does not mutate its input', () => {
    const o = { ...START };
    turn(o, 'y', 1);
    pathTo(o, 6);
    assert.deepEqual(o, START);
  });
});
