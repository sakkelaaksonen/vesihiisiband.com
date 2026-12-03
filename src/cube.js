/*
  The cube: drag/swipe, arrow keys, #1-#6 links or the auto-rotator turn
  between six faces, numbered like a die (opposites sum to 7). Faces are
  styled by theme (index.html .cube data-themes, cube.css).

  Each face fills the viewport, so the solid isn't a literal cube: when a
  horizontal rotation starts, the four faces around the Y axis are laid out
  with depth = viewport width; for vertical, the four around the X axis use
  depth = viewport height. At rest only the front face is rendered.

  Sections: settings, faces, stage (layout + lighting), turning, routing
  (#hash), auto-rotation, input, intro, start. Pure logic lives in js/:
  die.js (orientation), spring.js (snap physics), flags.js (URL flags),
  effects.js (CSS effect helpers), controls.js (buttons).
*/
import { initPlayButton, initSocialMenu } from './js/controls.js';
import { opposite, pathTo, turn, turnAll } from './js/die.js';
import { fitBackdropTiles, randomizeFlicker } from './js/effects.js';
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

// Lighting. Direction toward the light (CSS axes: x right, y down, z toward
// the viewer): upper left, mostly in front.
const LIGHT = normalise([-0.35, -0.45, 0.82]);
const BEVEL_PX = 22; // width of the dark edge band
const BEVEL_LIT = 0.35; // max black alpha on edges facing the light
const BEVEL_SHADOW = 0.6; // max black alpha on edges facing away
const FACE_SHADOW = 0.6; // max darkening as a face turns from the light
const FACE_GLOW = 0.4; // max brightening as a face turns toward it

// Themes whose hue tint restarts each time the face comes into view
// (the rest are kept in phase with the page clock).
const HUE_RESTART_THEMES = new Set(['grid']);

const flags = readFlags(location.search, matchMedia('(prefers-reduced-motion: reduce)').matches);
applyFlags(document.documentElement, flags);

// --- Faces ------------------------------------------------------------

const scene = document.querySelector('.cube-scene');
const cube = scene.querySelector('.cube');

// Build faces 2-6 as copies of face 1, and give each its theme from the
// list in index.html (in die order). Then add each theme's extra layers
// from <template id="extras-THEME">.
const themes = cube.dataset.themes.split(/\s+/);
const faces = [null]; // faces[1..6]
faces[1] = cube.querySelector('.cube__face');
for (let n = 2; n <= 6; n++) {
  const face = faces[1].cloneNode(true);
  face.dataset.face = String(n);
  face.querySelector('.cube__debug').textContent = String(n);
  cube.appendChild(face);
  faces[n] = face;
}
for (let n = 1; n <= 6; n++) {
  faces[n].dataset.theme = themes[n - 1];
  const extras = document.getElementById(`extras-${themes[n - 1]}`);
  if (extras) faces[n].prepend(extras.content.cloneNode(true));
}

const backdrop = cube.querySelector('.lofi--bg');
if (backdrop) fitBackdropTiles(backdrop);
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
  ring: { axis: 'y', angles: new Map() }, // laid-out faces: face -> angle
  auto: { timer: 0, moves: [], active: false, start: 0, wait: 0 },
};

// --- Stage: layout and lighting ---------------------------------------

const rotateFn = (axis) => (axis === 'x' ? 'rotateX' : 'rotateY');
const depthFor = (axis) => (axis === 'x' ? window.innerHeight : window.innerWidth) / 2;
const setPerspective = () => {
  scene.style.perspective = `${Math.max(window.innerWidth, window.innerHeight) * 1.5}px`;
};

function normalise(v) {
  const m = Math.hypot(...v);
  return v.map((c) => c / m);
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// A rotation about one axis, as a DOMMatrix (same conventions as CSS).
const rotation = (axis, deg) =>
  axis === 'x'
    ? new DOMMatrix().rotateAxisAngle(1, 0, 0, deg)
    : new DOMMatrix().rotateAxisAngle(0, 1, 0, deg);

// Shade face n, whose orientation (from facing the viewer) is the rotation
// matrix m: dark bevel edges by how much each edge faces the light, and a
// whole-face tone relative to how lit it is when facing the viewer.
function lightFace(n, m) {
  const dir = (x, y, z) => {
    const p = m.transformPoint(new DOMPoint(x, y, z));
    return [p.x, p.y, p.z];
  };
  const lx = dot(LIGHT, dir(1, 0, 0));
  const ly = dot(LIGHT, dir(0, 1, 0));
  const edges = [
    ['to right', -lx], // left edge
    ['to bottom', -ly], // top edge
    ['to left', lx], // right edge
    ['to top', ly], // bottom edge
  ];
  const layers = edges.map(([to, facing]) => {
    const a = facing > 0 ? facing * BEVEL_LIT : -facing * BEVEL_SHADOW;
    return `linear-gradient(${to}, rgba(0,0,0,${a.toFixed(3)}) 0, rgba(0,0,0,${(a * 0.35).toFixed(3)}) ${BEVEL_PX * 0.4}px, rgba(0,0,0,0) ${BEVEL_PX}px)`;
  });
  const rest = LIGHT[2];
  const d = Math.max(0, dot(LIGHT, dir(0, 0, 1))) - rest;
  const tone =
    d < 0
      ? `rgba(0,0,0,${((-d / rest) * FACE_SHADOW).toFixed(3)})`
      : `rgba(255,255,255,${(d * FACE_GLOW).toFixed(3)})`;
  faces[n].querySelector('.cube__shade').style.background = `${layers.join(',')}, ${tone}`;
}

function lightRing(angle) {
  for (const [n, a] of state.ring.angles) lightFace(n, rotation(state.ring.axis, a + angle));
}

// Hidden faces restart their CSS animations when shown. Pin the hue tint
// to the page clock so faces stay in phase. Must run after unhiding.
function syncHue(face) {
  if (HUE_RESTART_THEMES.has(face.dataset.theme)) return;
  for (const anim of face.querySelector('.huerotate').getAnimations()) {
    if (anim.animationName.startsWith('hue-')) anim.currentTime = document.timeline.currentTime;
  }
}

// Show only the faces in `placed` (face -> transform); only the front face
// can be interacted with.
function showOnly(placed) {
  for (let n = 1; n <= 6; n++) {
    const face = faces[n];
    face.hidden = !placed.has(n);
    face.inert = n !== state.die.front;
    if (placed.has(n)) {
      syncHue(face); // no-op for faces already in phase
      face.style.transform = placed.get(n);
    }
  }
}

function layoutRest() {
  cube.style.transform = 'none';
  showOnly(new Map([[state.die.front, 'none']]));
  state.ring.angles = new Map([[state.die.front, 0]]);
  lightRing(0);
}

// Lay out the four faces around `axis` for a turn.
function layoutRing(axis) {
  const { front, top, right } = state.die;
  const turnFace = axis === 'x' ? top : right; // the face at +90deg
  state.ring.axis = axis;
  state.ring.angles = new Map([
    [front, 0],
    [turnFace, 90],
    [opposite(front), 180],
    [opposite(turnFace), -90],
  ]);
  const d = depthFor(axis);
  const placed = new Map();
  for (const [n, a] of state.ring.angles) {
    placed.set(n, `${rotateFn(axis)}(${a}deg) translateZ(${d}px)`);
  }
  setPerspective();
  showOnly(placed);
  setAngle(axis, 0);
}

// Turn the laid-out ring to `angle`. `velocity` (deg/ms) drives a slight
// stretch along the direction of travel, at roughly constant area.
function setAngle(axis, angle, velocity = 0) {
  const s = flags.reduced ? 0 : Math.min(STRETCH_MAX, Math.abs(velocity) * STRETCH);
  const [sx, sy] = axis === 'x' ? [1 - s / 2, 1 + s] : [1 + s, 1 - s / 2];
  cube.style.transform =
    `scale(${sx.toFixed(4)}, ${sy.toFixed(4)}) ` +
    `translateZ(${-depthFor(axis)}px) ${rotateFn(axis)}(${angle}deg)`;
  lightRing(angle);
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
// showing), rolls down-left onto the screen in 0.35s easing in, then a
// spring takes over with part of that speed so it swings a little past and
// settles. Skipped with reduced motion.

const INTRO_ANGLE = 35; // total tilt along the diagonal
const INTRO_MS = 350;
const INTRO_BOUNCE = 0.4; // share of the arrival speed carried into the bounce
const SPRING_INTRO = spring(0.014, 0.65); // quicker than a normal turn
const easeIn = (t) => t * t;

// Turning about both axes at once shows three faces, so lay the cube out as
// a solid box W x H x W: front, left (W x H, depth W) and bottom
// (stretched from H to W deep).
function layoutIntro() {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const { front, top, right } = state.die;
  setPerspective();
  showOnly(
    new Map([
      [front, `translateZ(${W / 2}px)`],
      [opposite(right), `rotateY(-90deg) translateZ(${W / 2}px)`],
      [opposite(top), `rotateX(-90deg) translateZ(${H / 2}px) scaleY(${W / H})`],
    ]),
  );
  state.ring.angles = new Map(); // lighting is done by setIntroTilt
}

// Tilt `deg` along the diagonal: positive rotateX and rotateY push the
// front face toward the top right.
function setIntroTilt(deg) {
  const { front, top, right } = state.die;
  const a = deg / Math.SQRT2;
  cube.style.transform = `translateZ(${-window.innerWidth / 2}px) rotateX(${a}deg) rotateY(${a}deg)`;
  const base = new DOMMatrix().rotateAxisAngle(1, 0, 0, a).rotateAxisAngle(0, 1, 0, a);
  lightFace(front, base);
  lightFace(opposite(right), base.rotateAxisAngle(0, 1, 0, -90));
  lightFace(opposite(top), base.rotateAxisAngle(1, 0, 0, -90));
}

function playIntro() {
  state.busy = true; // no dragging until the intro has settled
  layoutIntro();
  setIntroTilt(INTRO_ANGLE);
  const done = () => {
    layoutRest();
    state.busy = false;
    writeHash();
  };
  let t0 = null;
  const step = (now) => {
    t0 ??= now;
    const t = (now - t0) / INTRO_MS;
    if (t >= 1) {
      // Speed at the end of the ease-in A(1 - t^2): -2A / INTRO_MS deg/ms.
      const arrival = (-2 * INTRO_ANGLE) / INTRO_MS;
      return runSpring(0, arrival * INTRO_BOUNCE, 0, SPRING_INTRO, setIntroTilt, done);
    }
    setIntroTilt(INTRO_ANGLE * (1 - easeIn(t)));
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// --- Start ------------------------------------------------------------------

socialMenu = initSocialMenu(cube);
playButton = initPlayButton(cube, flags.auto, autoProgress);

// Open on the face named in the URL, or a random one if there isn't one.
const initial = faceFromHash() ?? 1 + Math.floor(Math.random() * 6);
state.die = turnAll(state.die, pathTo(state.die, initial));
layoutRest();
writeHash();
// The first face's animation may (re)start after this script runs.
requestAnimationFrame(() => requestAnimationFrame(() => syncHue(faces[state.die.front])));

if (!flags.reduced) playIntro();
scheduleAuto(randomAutoDelay());
