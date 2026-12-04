/*
  Generates the intro roll's CSS animation (cube.css, "Intro roll"):
  node build/intro-easing.js

  The roll tilts the cube from START degrees to 0: an ease-in (t^2) over
  EASE_MS, then a spring that carries BOUNCE of the arrival speed past 0
  and settles. The whole motion is sampled into one linear() easing, so it
  plays as a single CSS animation. Change the numbers here, re-run, and
  paste the output into cube.css.
*/
import { spring, stepSpring } from '../src/js/spring.js';

const START = 35; // deg, tilt along the diagonal
const EASE_MS = 350;
const BOUNCE = 0.4; // share of the arrival speed carried into the bounce
const SPRING = spring(0.014, 0.65); // quicker than a normal turn
const STEP_MS = 20; // sample spacing

// Angle over time: the ease-in, then the spring until it settles.
const angles = [];
for (let t = 0; t < EASE_MS; t += STEP_MS) angles.push(START * (1 - (t / EASE_MS) ** 2));
let state = { x: 0, v: ((-2 * START) / EASE_MS) * BOUNCE };
for (;;) {
  angles.push(state.x);
  const next = stepSpring(state, 0, SPRING, STEP_MS, Math.sign(state.v) || 1);
  if (Math.abs(next.x) < 0.3 && Math.abs(next.v) < 0.005) break;
  state = next;
}
angles.push(0);

// Progress 0-1 (1 = flat; above 1 = past it), at each sample's share of
// the total time.
const total = (angles.length - 1) * STEP_MS;
const points = angles.map((a, i) => {
  const progress = (1 - a / START).toFixed(4).replace(/\.?0+$/, '');
  return `${progress} ${((i * STEP_MS * 100) / total).toFixed(1)}%`;
});

console.log(`/* ${total}ms, ${points.length} points (build/intro-easing.js) */`);
console.log(`animation: intro-roll ${total}ms linear(${points.join(', ')}) both;`);
