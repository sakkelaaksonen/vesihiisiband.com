/*
  The cube: drag/swipe, arrow keys, #1-#6 links or the auto-rotator turn
  between six faces, numbered like a die (opposites sum to 7). The faces are
  static HTML in index.html, styled by theme (cube.css).

  Each face fills the viewport, so the solid isn't a literal cube: when a
  horizontal rotation starts, the four faces around the Y axis are laid out
  with depth = viewport width; for vertical, the four around the X axis use
  depth = viewport height. At rest only the front face is rendered.

  The geometry and lighting are in cube.css; this file sets each shown
  face's position (data-slot), the turning axis (data-axis) and, while
  turning, --angle and --stretch.

  Sections: settings, faces, stage (positions), turning, routing
  (#hash), auto-rotation, input, intro, start. Pure logic lives in js/:
  die.js (orientation), spring.js (snap physics), flags.js (URL flags),
  effects.js (CSS effect helpers), controls.js (buttons).
*/
import { initPlayButton, initSocialMenu } from './js/controls.js';
import { opposite, pathTo, turn, turnAll } from './js/die.js';
import { randomizeFlicker } from './js/effects.js';
import { applyFlags, readFlags } from './js/flags.js';
import { runSpring, spring } from './js/spring.js';

// --- Settings ---------------------------------------------------------

const DRAG_THRESHOLD = 8; // px before a pointer move counts as a drag
const COMMIT_ANGLE = 30; // degrees past which a release completes the turn
const FLICK_MS = 150; // how far ahead velocity projects the release angle
const FLICK_PAUSE_MS = 80; // a pause this long before release cancels a flick

// Soft drag start: the cube trails the finger at first and catches up.
// Larger = more give. At 8: finger 8deg -> cube 5deg, 20 -> 18, 30 -> 29.
// r * (1 - e^(-|r|/F)) starts at a fraction of the finger speed and eases
// into 1:1 tracking.
const FLEX_ANGLE = 8;
const soften = (r) => r * (1 - Math.exp(-Math.abs(r) / FLEX_ANGLE));

// Squash-and-stretch with speed: scale gain per deg/ms, and its cap.
// A brisk drag (~0.3 deg/ms) stretches ~3%; fast flicks cap at 5%.
const STRETCH = 0.1;
const STRETCH_MAX = 0.05;

// Snap springs. Full: damping ratio 0.65 gives a ~7% overshoot; it crosses
// the target ~350ms after a release from rest. Reduced motion: critically
// damped (no bounce), settles in ~250ms.
const SPRING_FULL = spring(0.0086, 0.65);
const SPRING_REDUCED = spring(0.02, 1, true);

// Auto-rotation: every 20-120s, turn up / down / not at all, plus left /
// right / not at all (a diagonal is two quarter turns in a row). Neither:
// stay and pick a new time. A face change by the user resets the wait.
const AUTO_MIN_MS = 20000;
const AUTO_MAX_MS = 120000;
const AUTO_AFTER_USER_MS = 30000;
const AUTO_VERTICAL = [['x', 1], ['x', -1], null]; // up, down, none
const AUTO_HORIZONTAL = [['y', -1], ['y', 1], null]; // left, right, none

// Arrow keys: the direction matches the swipe direction.
const KEY_MOVES = {
  ArrowRight: ['y', 1],
  ArrowLeft: ['y', -1],
  ArrowDown: ['x', -1],
  ArrowUp: ['x', 1],
};

const flags = readFlags(location.search, matchMedia('(prefers-reduced-motion: reduce)').matches);
applyFlags(document.documentElement, flags);

// --- Faces ------------------------------------------------------------

const scene = document.querySelector('.cube-scene');
const cube = scene.querySelector('.cube');

// The six faces are static HTML (index.html),
// in die order. A face is shown when it has a position (data-slot); the
// geometry is all in cube.css.
const faces = [null, ...cube.querySelectorAll('.cube__face')]; // faces[1..6]
const shades = faces.map((face) => face?.querySelector('.cube__shade'));
let shownShades = []; // the lighting layers of the faces shown (see place)

randomizeFlicker(cube.querySelectorAll('.texture__flicker'));

// --- State --------------------------------------------------------------

const state = {
  // Die orientation. Faces 3 and 4 are swapped from a standard die (4 on
  // the right of 1), so it's a mirror-image die.
  die: { front: 1, top: 2, right: 4 },
  busy: false, // a turn or the intro is animating; input waits
  drag: null, // the current drag, if any
  suppressClick: false, // the last gesture was a drag, not a tap
  targetFace: null, // face being turned to after a hash change
  auto: { timer: 0, moves: [], active: false, start: 0, wait: 0 },
};

// --- Stage: positions (cube.css does the geometry and lighting) ----------

// Position the cube: `axis` on the cube ('x', 'y', 'intro', or null at
// rest) and a slot for each face to show (face -> slot); the rest are
// hidden. Only the front face can be interacted with. cube.css does the
// geometry.
function place(axis, slots) {
  if (axis) cube.dataset.axis = axis;
  else delete cube.dataset.axis;
  for (let n = 1; n <= 6; n++) {
    const face = faces[n];
    if (slots.has(n)) face.dataset.slot = slots.get(n);
    else delete face.dataset.slot;
    face.inert = n !== state.die.front;
  }
  shownShades = [...slots.keys()].map((n) => shades[n]);
}

function layoutRest() {
  place(null, new Map([[state.die.front, 'front']]));
}

// Lay out the four faces around `axis` for a turn.
function layoutRing(axis) {
  const { front, top, right } = state.die;
  const turnFace = axis === 'x' ? top : right; // the face at +90deg
  place(
    axis,
    new Map([
      [front, 'front'],
      [turnFace, 'turn'],
      [opposite(front), 'back'],
      [opposite(turnFace), 'anti'],
    ]),
  );
  setAngle(axis, 0);
}

// Turn the laid-out ring to `angle`. `velocity` (deg/ms) drives a slight
// stretch along the direction of travel (cube.css).
function setAngle(_axis, angle, velocity = 0) {
  const s = flags.reduced ? 0 : Math.min(STRETCH_MAX, Math.abs(velocity) * STRETCH);
  cube.style.setProperty('--angle', `${angle}deg`);
  cube.style.setProperty('--stretch', s.toFixed(4));
  // The shown faces' lighting, set directly: passing it down from the cube
  // would restyle every element of every shown face, each frame.
  for (const shade of shownShades) shade.style.setProperty('--angle', `${angle}deg`);
}

// --- Turning ------------------------------------------------------------

// Spring from `from` to `target` (0 = back to flat, +-90 = a quarter
// turn), starting at the release velocity so a flick carries straight into
// the settle. When it settles, a quarter turn updates the die.
function snapTo(axis, from, target, velocity = 0) {
  state.busy = true;
  runSpring(
    from,
    velocity,
    target,
    flags.reduced ? SPRING_REDUCED : SPRING_FULL,
    (x, v) => setAngle(axis, x, v),
    () => {
      if (target !== 0) state.die = turn(state.die, axis, Math.sign(target));
      layoutRest();
      state.busy = false;
      afterTurn(target !== 0);
    },
  );
}

// A full quarter turn (keys, routing, auto-rotation).
function rotate(axis, dir) {
  if (state.busy || state.drag) return;
  layoutRing(axis);
  snapTo(axis, 0, dir * 90);
}

// After the cube settles: continue whatever was turning it (auto-rotation
// or a hash change), or record the new face. A face change by the user
// resets the auto-rotation wait.
function afterTurn(turned) {
  if (state.auto.active) return continueAuto();
  if (state.targetFace !== null) return continueToTarget();
  writeHash();
  if (turned) scheduleAuto(AUTO_AFTER_USER_MS);
}

// --- Routing: #1-#6 tracks the front face ---------------------------------

const faceFromHash = () => {
  const m = /^#([1-6])$/.exec(location.hash);
  return m ? Number(m[1]) : null;
};

let playButton; // set up in "Start"; its link follows the hash

// Replace rather than push, so turning doesn't fill the back button.
function writeHash() {
  const hash = `#${state.die.front}`;
  if (location.hash !== hash) history.replaceState(history.state, '', hash);
  playButton?.updateHref();
}

// Take the next quarter turn toward the target face; afterTurn calls back
// here until it's in front.
function continueToTarget() {
  if (state.targetFace === null || state.busy || state.drag) return;
  if (state.die.front === state.targetFace) {
    state.targetFace = null;
    writeHash();
    scheduleAuto(AUTO_AFTER_USER_MS);
    return;
  }
  rotate(...pathTo(state.die, state.targetFace)[0]);
}

window.addEventListener('hashchange', () => {
  const n = faceFromHash();
  if (n === null) return writeHash(); // unknown hash: show the current face
  state.targetFace = n;
  continueToTarget();
});

// --- Auto-rotation --------------------------------------------------------

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const randomAutoDelay = () => AUTO_MIN_MS + Math.random() * (AUTO_MAX_MS - AUTO_MIN_MS);

function scheduleAuto(ms) {
  clearTimeout(state.auto.timer);
  if (!flags.auto) return;
  state.auto.start = performance.now();
  state.auto.wait = ms;
  state.auto.timer = setTimeout(autoTick, ms);
}

function autoTick() {
  if (document.hidden) return scheduleAuto(randomAutoDelay());
  // The user is mid-gesture or something is already moving: don't turn the
  // cube out from under them.
  if (state.busy || state.drag || state.targetFace !== null) {
    return scheduleAuto(AUTO_AFTER_USER_MS);
  }
  state.auto.moves = [pick(AUTO_VERTICAL), pick(AUTO_HORIZONTAL)].filter(Boolean);
  if (state.auto.moves.length === 0) return scheduleAuto(randomAutoDelay());
  state.auto.active = true;
  state.auto.wait = 0; // the progress ring shows full while turning
  rotate(...state.auto.moves.shift());
}

function continueAuto() {
  if (state.auto.moves.length) return rotate(...state.auto.moves.shift());
  state.auto.active = false;
  writeHash();
  scheduleAuto(randomAutoDelay());
}

// 0-1 through the current wait, for the play button's ring.
const autoProgress = () =>
  state.auto.wait ? Math.min(1, (performance.now() - state.auto.start) / state.auto.wait) : 1;

// --- Input: pointer (touch + mouse) and keys ----------------------------

scene.addEventListener('pointerdown', (e) => {
  state.suppressClick = false;
  if (state.busy || state.drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
  state.drag = {
    id: e.pointerId,
    x0: e.clientX,
    y0: e.clientY,
    axis: null, // decided once the pointer has moved far enough
    angle: 0,
    velocity: 0, // deg per ms
    lastAngle: 0,
    lastTime: e.timeStamp,
  };
});

scene.addEventListener('pointermove', (e) => {
  const drag = state.drag;
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x0;
  const dy = e.clientY - drag.y0;

  if (!drag.axis) {
    if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    drag.axis = Math.abs(dx) > Math.abs(dy) ? 'y' : 'x';
    scene.setPointerCapture(e.pointerId);
    scene.classList.add('is-dragging');
    layoutRing(drag.axis);
  }

  const raw = drag.axis === 'y' ? (dx / window.innerWidth) * 90 : (-dy / window.innerHeight) * 90;
  const angle = Math.max(-90, Math.min(90, soften(raw)));
  const dt = e.timeStamp - drag.lastTime;
  if (dt > 0) {
    // Lightly smoothed so one jittery event doesn't decide the flick.
    drag.velocity = 0.7 * ((angle - drag.lastAngle) / dt) + 0.3 * drag.velocity;
    drag.lastAngle = angle;
    drag.lastTime = e.timeStamp;
  }
  drag.angle = angle;
  setAngle(drag.axis, angle, drag.velocity);
});

function endDrag(e) {
  const drag = state.drag;
  if (!drag || e.pointerId !== drag.id) return;
  state.drag = null;
  scene.classList.remove('is-dragging');
  if (!drag.axis) return; // was a tap; let the click through

  state.suppressClick = true;
  const cancelled = e.type === 'pointercancel';
  const paused = e.timeStamp - drag.lastTime > FLICK_PAUSE_MS;
  const velocity = cancelled || paused ? 0 : drag.velocity;
  const projected = cancelled ? 0 : drag.angle + velocity * FLICK_MS;
  const target = Math.abs(projected) > COMMIT_ANGLE ? Math.sign(projected) * 90 : 0;
  snapTo(drag.axis, drag.angle, target, velocity);
}

scene.addEventListener('pointerup', endDrag);
scene.addEventListener('pointercancel', endDrag);

// Don't follow a link when the gesture was a drag.
scene.addEventListener(
  'click',
  (e) => {
    if (!state.suppressClick) return;
    e.preventDefault();
    e.stopPropagation();
    state.suppressClick = false;
  },
  true,
);

// Stop native link/image drag-and-drop from hijacking the gesture.
scene.addEventListener('dragstart', (e) => e.preventDefault());

let socialMenu; // set up in "Start"

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') return socialMenu?.close();
  const move = KEY_MOVES[e.key];
  if (!move) return;
  e.preventDefault();
  rotate(...move);
});

// --- Intro: the chosen face rolls in diagonally from the top right --------
// It opens tilted 35deg along the diagonal (its left and bottom neighbours
// showing), rolls down-left onto the screen easing in, swings a little past
// and settles: a CSS animation (cube.css, intro-roll). Skipped with reduced
// motion.

// Turning about both axes at once shows three faces: front, left and
// bottom, laid out as a solid box by cube.css (data-axis="intro"). The
// bottom face is stretched from the screen's height to its width deep.
function layoutIntro() {
  const { front, top, right } = state.die;
  cube.style.setProperty('--intro-squash', String(window.innerWidth / window.innerHeight));
  place(
    'intro',
    new Map([
      [front, 'front'],
      [opposite(right), 'intro-left'],
      [opposite(top), 'intro-bottom'],
    ]),
  );
}

// The layout starts the CSS animation; when it ends, settle on the face.
// A fallback timer covers a missed animationend (e.g. animations off).
function playIntro() {
  state.busy = true; // no dragging until the intro has settled
  let finished = false;
  const done = () => {
    if (finished) return;
    finished = true;
    cube.removeEventListener('animationend', onEnd);
    clearTimeout(fallback);
    layoutRest();
    state.busy = false;
    writeHash();
  };
  const onEnd = (e) => {
    if (e.target === cube && e.animationName === 'intro-roll') done();
  };
  cube.addEventListener('animationend', onEnd);
  const fallback = setTimeout(done, 2000);
  layoutIntro();
}

// --- Start ------------------------------------------------------------------

socialMenu = initSocialMenu(cube);
playButton = initPlayButton(cube, flags.auto, autoProgress);

// Open on the face picked in index.html (the URL's #1-#6, or a random one;
// its picture is already loading).
const initial =
  Number(document.documentElement.dataset.startFace) ||
  (faceFromHash() ?? 1 + Math.floor(Math.random() * 6));
state.die = turnAll(state.die, pathTo(state.die, initial));
layoutRest();
writeHash();

if (!flags.reduced) playIntro();
scheduleAuto(randomAutoDelay());
