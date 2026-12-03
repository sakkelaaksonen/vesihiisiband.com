/*
  The die: which face is at the front, top and right. Opposite faces sum to
  7, so those three decide all six. Orientations are plain immutable
  values; turn() returns a new one.

  Moves are [axis, dir], matching the cube's rotation (cube.js):
    ['y',  1] the left face comes to the front  (drag/swipe right)
    ['y', -1] the right face comes to the front (drag/swipe left)
    ['x', -1] the top face comes to the front   (drag/swipe down)
    ['x',  1] the bottom face comes to the front (drag/swipe up)
*/

export const opposite = (n) => 7 - n;

export const MOVES = [
  ['y', 1],
  ['y', -1],
  ['x', -1],
  ['x', 1],
];

/** The orientation after one quarter turn. */
export function turn({ front, top, right }, axis, dir) {
  if (axis === 'y') {
    return dir > 0
      ? { front: opposite(right), top, right: front }
      : { front: right, top, right: opposite(front) };
  }
  return dir < 0
    ? { front: top, top: opposite(front), right }
    : { front: opposite(top), top: front, right };
}

/** All six faces' positions, for checks and debugging. */
export function positions({ front, top, right }) {
  return {
    front,
    back: opposite(front),
    top,
    bottom: opposite(top),
    right,
    left: opposite(right),
  };
}

/**
 * Shortest list of moves that brings face n to the front: none if it's
 * already there, one for a neighbour, two for the opposite face.
 */
export function pathTo(orientation, n) {
  if (orientation.front === n) return [];
  for (const m of MOVES) {
    if (turn(orientation, ...m).front === n) return [m];
  }
  for (const m1 of MOVES) {
    for (const m2 of MOVES) {
      if (turn(turn(orientation, ...m1), ...m2).front === n) return [m1, m2];
    }
  }
  return [];
}

/** Apply a list of moves. */
export const turnAll = (orientation, moves) => moves.reduce((o, m) => turn(o, ...m), orientation);
