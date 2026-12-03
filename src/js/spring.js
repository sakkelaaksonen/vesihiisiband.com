/*
  Damped spring for the cube's snaps (angles in degrees, time in ms).

  spring(w, zeta) builds the constants: w is the natural frequency (rad/ms)
  and zeta the damping ratio (< 1 overshoots, 1 is critically damped).
  noOvershoot stops the motion the moment it reaches the target (used for
  reduced motion, where a hard flick could still carry it past).
*/

export const spring = (w, zeta, noOvershoot = false) => ({
  k: w * w,
  c: 2 * zeta * w,
  noOvershoot,
});

// Below these the remaining motion is imperceptible.
const SETTLE_DISTANCE = 0.3; // deg
const SETTLE_SPEED = 0.005; // deg/ms

/**
 * Advance a spring by dt ms, in fixed substeps (stable on slow or dropped
 * frames). Returns the new { x, v } and whether it has settled.
 */
export function stepSpring({ x, v }, target, { k, c, noOvershoot }, dt, side) {
  let rest = Math.min(dt, 64);
  while (rest > 0) {
    const h = Math.min(rest, 4);
    v += (-k * (x - target) - c * v) * h;
    x += v * h;
    rest -= h;
  }
  const crossed = noOvershoot && Math.sign(x - target) !== side;
  const settled = crossed || (Math.abs(x - target) < SETTLE_DISTANCE && Math.abs(v) < SETTLE_SPEED);
  return { x, v, settled };
}

/**
 * Run a spring from x0 (velocity v0) to target on animation frames,
 * calling onFrame(x, v) each frame and onDone() once it has settled.
 * `frame` is the scheduler (requestAnimationFrame in the browser).
 */
export function runSpring(x0, v0, target, params, onFrame, onDone, frame = requestAnimationFrame) {
  const side = Math.sign(x0 - target);
  let state = { x: x0, v: v0 };
  let last = performance.now();
  const step = (now) => {
    const next = stepSpring(state, target, params, now - last, side);
    last = now;
    if (next.settled) return onDone();
    state = next;
    onFrame(state.x, state.v);
    frame(step);
  };
  frame(step);
}
