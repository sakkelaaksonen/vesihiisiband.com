/*
  The cube: drag/swipe, arrow keys, #1-#6 links or the auto-rotator turn
  between six faces, numbered like a die (opposites sum to 7). The faces are
  static HTML in index.html, styled by theme (cube.css).

  Each face fills the viewport, so the solid isn't a literal cube: when a
  horizontal rotation starts, the four faces around the Y axis are laid out
  with depth = viewport width; for vertical, the four around the X axis use
  depth = viewport height. At rest only the front face is rendered.

  This file does the geometry and lighting: each frame of a turn or the
  intro writes finished transform and gradient strings. CSS only hides the
  faces without a data-slot.

  Sections: settings, faces, stage (layout + lighting), turning, routing
  (#hash), auto-rotation, inside (the doomed cube), input, intro, start.
  Pure logic lives in js/: die.js (orientation), spring.js (snap physics),
  flags.js (URL flags), effects.js (CSS effect helpers), controls.js
  (buttons), codeword.js (typed code words).
*/
import { codeWord } from './js/codeword.js';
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
// Inside the doomed cube: critically damped and stopped at the target, so
// it never swings past (see snapTo).
const SPRING_ROOM = spring(0.012, 1, true);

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
// the viewer): upper left, mostly in front. normalise(-0.35, -0.45, 0.82).
// The bevel edges are fixed (cube.css); the face tone follows the turn.
const [LX, LY, LZ] = [-0.350456, -0.450586, 0.821069];
const FACE_SHADOW = 0.6; // max darkening as a face turns from the light
const FACE_GLOW = 0.4; // max brightening as a face turns toward it

const flags = readFlags(location.search, matchMedia('(prefers-reduced-motion: reduce)').matches);
applyFlags(document.documentElement, flags);

// --- Faces ------------------------------------------------------------

const scene = document.querySelector('.cube-scene');
const cube = scene.querySelector('.cube');

// The six faces are static HTML (index.html), in die order. A face is
// shown when it has a slot (data-slot, set by place).
const faces = [null, ...cube.querySelectorAll('.cube__face')]; // faces[1..6]
const shades = faces.map((face) => face?.querySelector('.cube__shade'));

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
  inside: false, // in the doomed cube (or flying in or out of it)
};

// --- Stage: layout and lighting ---------------------------------------
// Every frame of a turn writes one transform string (px) on the cube, and
// two numbers per shown face: the opacity of its shade's black and white
// layers (cube.css). Opacity changes need no repaint, and nothing is
// allocated per frame, so there's nothing to collect mid-turn.

const rotateFn = (axis) => (axis === 'x' ? 'rotateX' : 'rotateY');
const depthFor = (axis) => (axis === 'x' ? window.innerHeight : window.innerWidth) / 2;
const setPerspective = () => {
  scene.style.perspective = `${Math.max(window.innerWidth, window.innerHeight) * 1.5}px`;
};
const RAD = Math.PI / 180;

// Tone face n by `ln`, how much the light falls straight onto it (the light
// direction's component along the face's normal): darker as it turns from
// the light, brighter as it turns toward it, relative to facing the viewer
// (ln = LZ, no tone). Writes only when a value changes.
const shadeTone = faces.map(() => ({ shadow: '', glow: '' })); // last written
function toneFace(n, ln) {
  const d = Math.max(0, ln) - LZ;
  const shadow = d < 0 ? ((-d / LZ) * FACE_SHADOW).toFixed(3) : '0';
  const glow = d > 0 ? (d * FACE_GLOW).toFixed(3) : '0';
  const last = shadeTone[n];
  if (last.shadow !== shadow) {
    last.shadow = shadow;
    shades[n].style.setProperty('--shadow', shadow);
  }
  if (last.glow !== glow) {
    last.glow = glow;
    shades[n].style.setProperty('--glow', glow);
  }
}

// The ring's faces at the cube's `angle`: each face's normal, turned by its
// place in the ring plus the angle, dotted with the light.
function lightRing(angle) {
  for (const [n, a] of state.ring.angles) {
    const t = (a + angle) * RAD;
    const ln =
      state.ring.axis === 'x'
        ? LZ * Math.cos(t) - LY * Math.sin(t)
        : LX * Math.sin(t) + LZ * Math.cos(t);
    toneFace(n, ln);
  }
}

// Show only the faces in `placed` (face -> [slot, transform]); the rest are
// hidden (cube.css hides faces without a data-slot). Only the front face
// can be interacted with.
function place(placed) {
  for (let n = 1; n <= 6; n++) {
    const face = faces[n];
    face.inert = n !== state.die.front;
    if (!placed.has(n)) {
      delete face.dataset.slot;
      continue;
    }
    const [slot, transform] = placed.get(n);
    face.dataset.slot = slot;
    face.style.transform = transform;
  }
}

function layoutRest() {
  cube.style.transform = 'none';
  place(new Map([[state.die.front, ['front', 'none']]]));
  state.ring.angles = new Map([[state.die.front, 0]]);
  lightRing(0);
}

// Lay out the four faces around `axis` for a turn.
function layoutRing(axis) {
  if (state.inside) return layoutRoom(axis);
  const { front, top, right } = state.die;
  const turnFace = axis === 'x' ? top : right; // the face at +90deg
  state.ring.axis = axis;
  state.ring.angles = new Map([
    [front, 0],
    [turnFace, 90],
    [opposite(front), 180],
    [opposite(turnFace), -90],
  ]);
  const slots = { 0: 'front', 90: 'turn', 180: 'back', '-90': 'anti' };
  const d = depthFor(axis);
  const placed = new Map();
  for (const [n, a] of state.ring.angles) {
    placed.set(n, [slots[a], `${rotateFn(axis)}(${a}deg) translateZ(${d}px)`]);
  }
  setPerspective();
  place(placed);
  setAngle(axis, 0);
}

// Turn the laid-out ring to `angle`. `velocity` (deg/ms) drives a slight
// stretch along the direction of travel, at roughly constant area.
function setAngle(axis, angle, velocity = 0) {
  if (state.inside) return setRoomAngle(axis, angle);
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
// the settle. When it settles, a quarter turn updates the die. Inside the
// doomed cube every wall is the same: nothing to update, and no bounce
// (only two walls exist, so swinging past 90deg would show a gap).
function snapTo(axis, from, target, velocity = 0) {
  state.busy = true;
  const inside = state.inside;
  runSpring(
    from,
    velocity,
    target,
    flags.reduced ? SPRING_REDUCED : inside ? SPRING_ROOM : SPRING_FULL,
    (x, v) => setAngle(axis, x, v),
    () => {
      if (inside) {
        roomRest();
        state.busy = false;
        return;
      }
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
  // Inside: wait; leaving comes back here.
  if (state.targetFace === null || state.busy || state.drag || state.inside) return;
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
  if (state.inside) return; // leaving reschedules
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

// --- Inside: the doomed cube (face 7) --------------------------------------
// A secret: typing "iddqd", or tapping face 6's moon six times in a row,
// flies through the front face into the cube, whose wall shows doomed.html's
// view (.doomed in index.html, cube.css section 8). The (x) button, Escape
// or "iddqd" again fly back out through face 1. Not in the URL: a reload
// lands outside. Inside, drag and arrow keys turn the room: every wall is
// the same (see "Turning inside" below).

const FLY_MS = 1100; // the flight in or out
const FADE_MS = 400; // reduced motion: a plain crossfade instead
// How close the face comes to the viewer, as a share of the perspective
// distance: at the end it shows ~12x its size (it has faded out by then).
const FLY_DEPTH = 0.92;
const MOON_TAPS = 6;
const MOON_TAP_GAP_MS = 1500; // a longer pause starts the count over

const doomed = document.querySelector('.doomed');
const doomedVideo = doomed.querySelector('.doomed__video');
const doomedClose = doomed.querySelector('.doomed__close');
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const between = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a)));

// The flight at `p`, 0 (outside, at rest) to 1 (inside): the front face comes
// toward the viewer and fades out; the wall behind grows to full size and
// fades in. Reduced motion: only the fades.
function setFly(p) {
  const face = faces[state.die.front];
  if (flags.reduced) {
    face.style.opacity = (1 - p).toFixed(3);
    doomed.style.opacity = p.toFixed(3);
    return;
  }
  const distance = Math.max(window.innerWidth, window.innerHeight) * 1.5; // = perspective
  cube.style.transform = `translateZ(${(p * FLY_DEPTH * distance).toFixed(1)}px)`;
  face.style.opacity = (1 - between(0.45, 0.85, p)).toFixed(3);
  doomed.style.opacity = between(0.35, 0.9, p).toFixed(3);
  doomed.style.transform = `scale(${(0.6 + 0.4 * p).toFixed(4)})`;
}

function fly(inward, done) {
  state.busy = true;
  setPerspective();
  const ms = flags.reduced ? FADE_MS : FLY_MS;
  let t0 = null;
  const step = (now) => {
    t0 ??= now;
    const t = Math.min(1, (now - t0) / ms);
    const e = easeInOut(t);
    setFly(inward ? e : 1 - e);
    if (t < 1) return requestAnimationFrame(step);
    state.busy = false;
    done();
  };
  requestAnimationFrame(step);
}

function enterInside() {
  if (state.inside || state.busy || state.drag) return;
  state.inside = true;
  clearTimeout(state.auto.timer);
  socialMenu?.close();
  doomed.hidden = false;
  setFly(0);
  // Muted, so browsers allow it; if no source loads, the wall shows without
  // the video.
  doomedVideo.play().catch(() => {});
  fly(true, () => {
    document.documentElement.classList.add('inside'); // hides the scene
    scene.inert = true;
    doomedClose.focus({ preventScroll: true });
  });
}

// Leaving comes out through face 1, whichever face went in. Face 1 is put in
// front and shown at rest for two frames first, under the wall (.doomed--over),
// so the browser draws it at its normal size before the flight. Otherwise
// its first drawing would be right at the camera, ~12x its size and at low
// resolution, which the cube's will-change: transform (cube.css) makes
// Chrome keep: the face stayed broken after landing. (Flying in, the face
// is already drawn.) The wall is a hair transparent meanwhile, so the
// browser doesn't skip drawing what it covers.
function leaveInside() {
  if (!state.inside || state.busy || state.drag) return;
  state.busy = true;
  faces[state.die.front].style.opacity = '';
  state.die = turnAll(state.die, pathTo(state.die, 1));
  layoutRest();
  doomed.classList.add('doomed--over');
  doomed.style.opacity = '0.99';
  document.documentElement.classList.remove('inside');
  scene.inert = false;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      doomed.classList.remove('doomed--over');
      setFly(1);
      fly(false, landed);
    }),
  );
}

function landed() {
  state.inside = false;
  doomed.hidden = true;
  doomedVideo.pause();
  doomed.style.opacity = '';
  doomed.style.transform = '';
  faces[state.die.front].style.opacity = '';
  layoutRest();
  // A face asked for (#1-#6) while inside, or the usual wait.
  if (state.targetFace !== null) continueToTarget();
  else {
    writeHash();
    scheduleAuto(AUTO_AFTER_USER_MS);
  }
}

doomedClose.addEventListener('click', leaveInside);

// Turning inside. The camera sits in the room's centre: the perspective
// equals the wall's distance (half the screen width for left/right turns,
// half its height for up/down), so a wall facing the camera fills the
// screen exactly. The room has two walls, the front one and a copy put 90deg
// to the side the turn heads for (it moves across if a drag changes
// direction). Turned a full 90deg, the copy is in front; it looks the same
// as the front wall, so the room just goes back to rest. The copy's video
// is a canvas, drawn from the front wall's video while turning.
//
// The room turns the opposite way to the cube: seen from inside, that keeps
// the wall moving with the finger, as outside.

// The room is a box (W x H x W for left/right turns, W x H x H for up/down),
// so the walls also show the two caps across the turn's axis: ceiling and
// floor for left/right, the side walls for up/down. Without them, seen
// from inside, black wedges opened above and below (or beside) the corner.
// The caps are clones of the copy wall, made now, so their animations run in
// step too; for a turn they're sized to the box's square end.

const ROOM_SHADE = 0.6; // darkening of a wall turned fully side-on
const CAP_SHADE = 0.45; // the caps, seen at a slant
const MIRROR_SCALE = 0.5; // the canvases copy the video at half size

const room = doomed.querySelector('.doomed__room');
const walls = [...room.querySelectorAll('.doomed__wall')]; // [front, copy]
const caps = [-90, 90].map((tilt) => {
  const cap = walls[1].cloneNode(true);
  cap.dataset.tilt = tilt;
  room.append(cap);
  return cap;
});
const wallShades = walls.map((w) => w.querySelector('.doomed__shade'));
const mirrors = [walls[1], ...caps].map((w) => w.querySelector('canvas'));
const roomTurn = { side: 0, mirroring: false };

function mirrorVideo() {
  if (!roomTurn.mirroring) return;
  const v = doomedVideo;
  if (v.readyState >= 2) {
    const w = Math.round(v.videoWidth * MIRROR_SCALE);
    const h = Math.round(v.videoHeight * MIRROR_SCALE);
    for (const canvas of mirrors) {
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      canvas.getContext('2d').drawImage(v, 0, 0, w, h);
    }
  }
  requestAnimationFrame(mirrorVideo);
}

function layoutRoom(axis) {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const d = depthFor(axis);
  doomed.style.perspective = `${d}px`;
  walls[0].style.transform = `translateZ(${-d}px)`;
  walls[1].style.visibility = 'visible';
  // Caps: square, centred, tilted to the box's ends across the turn's axis.
  const [size, capRotate, capDepth] = axis === 'y' ? [W, 'rotateX', H / 2] : [H, 'rotateY', W / 2];
  for (const cap of caps) {
    Object.assign(cap.style, {
      inset: 'auto',
      left: `${(W - size) / 2}px`,
      top: `${(H - size) / 2}px`,
      width: `${size}px`,
      height: `${size}px`,
      transform: `${capRotate}(${cap.dataset.tilt}deg) translateZ(${-capDepth}px)`,
      visibility: 'visible',
    });
    cap.querySelector('.doomed__shade').style.opacity = String(CAP_SHADE);
  }
  roomTurn.side = 0;
  roomTurn.mirroring = true;
  mirrorVideo();
  setRoomAngle(axis, 0);
}

function setRoomAngle(axis, angle) {
  const d = depthFor(axis);
  const rot = rotateFn(axis);
  const theta = -Math.max(-90, Math.min(90, angle));
  const side = Math.sign(theta) || roomTurn.side || 1;
  if (side !== roomTurn.side) {
    roomTurn.side = side;
    walls[1].style.transform = `${rot}(${-side * 90}deg) translateZ(${-d}px)`;
  }
  room.style.transform = `translateZ(${d}px) ${rot}(${theta}deg)`;
  const s = Math.sin(theta * RAD);
  wallShades[0].style.opacity = (ROOM_SHADE * Math.abs(s)).toFixed(3);
  wallShades[1].style.opacity = (ROOM_SHADE * Math.sqrt(1 - s * s)).toFixed(3);
}

function roomRest() {
  roomTurn.mirroring = false;
  room.style.transform = '';
  for (const w of walls) w.style.transform = '';
  walls[1].style.visibility = '';
  for (const s of wallShades) s.style.opacity = '';
  for (const cap of caps) cap.style.cssText = ''; // hidden again (cube.css)
}

// The moon: each tap pulses the sphere, each pulse bigger and brighter than
// the last; the sixth opens the inside. The ::after picture is pulsed with
// the Web Animations API, over its own (CSS) animation. Reduced motion:
// brightness only.
const moonFace = cube.querySelector('.cube__face[data-theme="grid"]');
const moon = { taps: 0, last: -Infinity };
moonFace.querySelector('.moon').addEventListener('click', (e) => {
  if (state.busy || state.inside) return;
  moon.taps = e.timeStamp - moon.last < MOON_TAP_GAP_MS ? moon.taps + 1 : 1;
  moon.last = e.timeStamp;
  const scale = flags.reduced ? 1 : 1 + 0.04 * moon.taps;
  const brightness = `brightness(${1 + 0.15 * moon.taps})`;
  moonFace.animate(
    [
      { scale: 1, filter: 'brightness(1)' },
      { scale, filter: brightness, offset: 0.3 },
      { scale: 1, filter: 'brightness(1)' },
    ],
    { duration: 500, easing: 'ease-out', pseudoElement: '::after' },
  );
  if (moon.taps < MOON_TAPS) return;
  moon.taps = 0;
  enterInside();
});

// --- Input: pointer (touch + mouse) and keys ----------------------------
// Drags work on the cube and, inside the doomed cube, on its room (only one
// of them is shown and not inert at a time).

const surfaces = [scene, doomed];

function startDrag(e) {
  state.suppressClick = false;
  if (state.busy || state.drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
  state.drag = {
    el: e.currentTarget,
    id: e.pointerId,
    x0: e.clientX,
    y0: e.clientY,
    axis: null, // decided once the pointer has moved far enough
    angle: 0,
    velocity: 0, // deg per ms
    lastAngle: 0,
    lastTime: e.timeStamp,
  };
}

function moveDrag(e) {
  const drag = state.drag;
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x0;
  const dy = e.clientY - drag.y0;

  if (!drag.axis) {
    if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    drag.axis = Math.abs(dx) > Math.abs(dy) ? 'y' : 'x';
    drag.el.setPointerCapture(e.pointerId);
    drag.el.classList.add('is-dragging');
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
}

function endDrag(e) {
  const drag = state.drag;
  if (!drag || e.pointerId !== drag.id) return;
  state.drag = null;
  drag.el.classList.remove('is-dragging');
  if (!drag.axis) return; // was a tap; let the click through

  state.suppressClick = true;
  const cancelled = e.type === 'pointercancel';
  const paused = e.timeStamp - drag.lastTime > FLICK_PAUSE_MS;
  const velocity = cancelled || paused ? 0 : drag.velocity;
  const projected = cancelled ? 0 : drag.angle + velocity * FLICK_MS;
  const target = Math.abs(projected) > COMMIT_ANGLE ? Math.sign(projected) * 90 : 0;
  snapTo(drag.axis, drag.angle, target, velocity);
}

// Don't follow a link (or press a button) when the gesture was a drag.
function suppressClick(e) {
  if (!state.suppressClick) return;
  e.preventDefault();
  e.stopPropagation();
  state.suppressClick = false;
}

for (const el of surfaces) {
  el.addEventListener('pointerdown', startDrag);
  el.addEventListener('pointermove', moveDrag);
  el.addEventListener('pointerup', endDrag);
  el.addEventListener('pointercancel', endDrag);
  el.addEventListener('click', suppressClick, true);
  // Stop native link/image drag-and-drop from hijacking the gesture.
  el.addEventListener('dragstart', (e) => e.preventDefault());
}

let socialMenu; // set up in "Start"
const iddqd = codeWord('iddqd');

window.addEventListener('keydown', (e) => {
  if (!e.ctrlKey && !e.metaKey && !e.altKey && iddqd(e.key)) {
    return state.inside ? leaveInside() : enterInside();
  }
  if (e.key === 'Escape') return state.inside ? leaveInside() : socialMenu?.close();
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
  place(
    new Map([
      [front, ['front', `translateZ(${W / 2}px)`]],
      [opposite(right), ['intro-left', `rotateY(-90deg) translateZ(${W / 2}px)`]],
      [opposite(top), ['intro-bottom', `rotateX(-90deg) translateZ(${H / 2}px) scaleY(${W / H})`]],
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
  // The light turned back by -a about x (l1), then -a about y (l2); the
  // left and bottom faces add their own quarter turn.
  const [c, s] = [Math.cos(a * RAD), Math.sin(a * RAD)];
  const l1y = LY * c + LZ * s;
  const l1z = LZ * c - LY * s;
  const l2x = LX * c - l1z * s;
  const l2z = LX * s + l1z * c;
  toneFace(front, l2z);
  toneFace(opposite(right), -l2x);
  toneFace(opposite(top), l1y);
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
