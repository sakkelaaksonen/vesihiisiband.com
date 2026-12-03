/*
  Cube layout prototype: drag/swipe (or arrow keys) to rotate between six
  copies of the page. Faces are numbered like a die (opposites sum to 7).

  Each face fills the viewport, so the solid isn't a literal cube: when a
  horizontal rotation starts, the four faces around the Y axis are laid out
  with depth = viewport width; for vertical, the four around the X axis use
  depth = viewport height. At rest only the front face is rendered.
*/
(() => {
  const scene = document.querySelector('.cube-scene');
  const cube = scene.querySelector('.cube');
  const firstFace = cube.querySelector('.cube__face');

  const DRAG_THRESHOLD = 8; // px before a pointer move counts as a drag
  const COMMIT_ANGLE = 30; // degrees past which a release completes the turn
  // Soft drag start: the cube trails the finger at first and catches up.
  // Larger = more give. At 8: finger 8deg -> cube 5deg, 20 -> 18, 30 -> 29.
  const FLEX_ANGLE = 8;

  // r * (1 - e^(-|r|/F)): starts at a fraction of the finger speed, eases
  // into 1:1 tracking.
  const soften = (r) => r * (1 - Math.exp(-Math.abs(r) / FLEX_ANGLE));

  // Squash-and-stretch with speed: scale gain per deg/ms, and its cap.
  // A brisk drag (~0.3 deg/ms) stretches ~3%; fast flicks cap at 5%.
  const STRETCH = 0.1;
  const STRETCH_MAX = 0.05;

  // Snap springs (angle in deg, time in ms).
  // Full: damping ratio 0.65 gives a ~7% overshoot; it crosses the target
  // ~350ms after a release from rest.
  // Reduced motion: critically damped (no bounce), settles in ~250ms.
  const spring = (w, zeta, noOvershoot = false) => ({ k: w * w, c: 2 * zeta * w, noOvershoot });
  const SPRING_FULL = spring(0.0086, 0.65);
  const SPRING_REDUCED = spring(0.02, 1, true);

  const params = new URLSearchParams(location.search);
  // Reduced motion follows the OS setting (prefers-reduced-motion) by
  // default; ?reduced=1 forces it on and ?reduced=0 forces full motion.
  // Reduced: no bounce, no intro roll, no auto-rotation, and (via
  // .motion-reduced in cube.css) no pan, drift, grain or flicker.
  const reducedParam = params.get('reduced');
  const reduced =
    reducedParam === '1'
      ? true
      : reducedParam === '0'
        ? false
        : window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fullMotion = () => !reduced;
  if (reduced) document.documentElement.classList.add('motion-reduced');
  // ?faceid=1 shows the face number badges (debugging).
  if (params.get('faceid') === '1') document.documentElement.classList.add('show-faceid');
  // ?nologo=1 hides the social links on every face.
  if (params.get('nologo') === '1') document.documentElement.classList.add('hide-links');
  // Auto-rotate: ?auto=1 on, ?auto=0 off; by default on unless reduced
  // motion. The play/pause button switches it by reloading with the other
  // value, so no timer state survives a switch.
  const autoParam = params.get('auto');
  const autoOn = autoParam === '1' ? true : autoParam === '0' ? false : !reduced;
  document.documentElement.classList.toggle('auto-on', autoOn);
  const FLICK_MS = 150; // how far ahead velocity projects the release angle

  const opposite = (n) => 7 - n;

  // Build faces 2-6 as clones of face 1.
  const faces = { 1: firstFace };
  for (let n = 2; n <= 6; n++) {
    const face = firstFace.cloneNode(true);
    face.dataset.face = n;
    face.querySelector('.cube__debug').textContent = n;
    cube.appendChild(face);
    faces[n] = face;
  }

  // Face 5's duotone/halftone band photo (styled in cube.css). The grain,
  // flicker and vignette on every face are in the face markup (.lofi-fx).
  const lofi = document.createElement('div');
  lofi.className = 'lofi';
  lofi.setAttribute('aria-hidden', 'true');
  lofi.innerHTML =
    '<div class="lofi__duo"></div>' +
    '<div class="lofi__halftone"><div class="lofi__dots"></div></div>';
  faces[5].prepend(lofi);

  // Face 5's backdrop for the bars around the photo: the same
  // treatment, static 85% halftone, upside down and zoomed (cube.css
  // .lofi--bg). Before the photo so it sits behind it.
  const lofiBg = document.createElement('div');
  lofiBg.className = 'lofi lofi--bg';
  lofiBg.setAttribute('aria-hidden', 'true');
  lofiBg.innerHTML = lofi.innerHTML;
  faces[5].prepend(lofiBg);

  // The backdrop scrolls by one photo tile and loops. For the loop to be
  // seamless, the halftone dot grid must repeat with the tile: pick a dot
  // size near 7px that fits a whole number of times across the tile width
  // (the face width), and round the tile height to a whole number of dots
  // (a <1% stretch of the photo).
  function sizeBackdropTiles() {
    const w = window.innerWidth; // faces are the size of the viewport
    const dot = w / Math.max(1, Math.round(w / 7));
    const tileH = Math.max(1, Math.round((w * 769) / 960 / dot)) * dot;
    lofiBg.style.setProperty('--dot', `${dot}px`);
    lofiBg.style.setProperty('--tile-h', `${tileH}px`);
  }
  sizeBackdropTiles();
  window.addEventListener('resize', sizeBackdropTiles);

  // Face 6's roaming blur ring (styled in cube.css .bgroam).
  const bgroam = document.createElement('div');
  bgroam.className = 'bgroam';
  bgroam.setAttribute('aria-hidden', 'true');
  bgroam.innerHTML = '<div class="bgroam__img"></div>';
  faces[6].prepend(bgroam);

  // Flicker (cube.css .lofi__flicker): give every cycle on every face its
  // own random length, 1.30-1.75x the 7.9s base (10.3-13.8s, ~12s on
  // average: 4 dips, so ~3s between dips), so faces don't flicker in step
  // and the rhythm doesn't repeat.
  const FLICKER_BASE_S = 7.9;
  const flickerLength = () => `${(FLICKER_BASE_S * (1.3 + Math.random() * 0.45)).toFixed(2)}s`;
  for (const el of cube.querySelectorAll('.lofi__flicker')) {
    el.style.animationDuration = flickerLength();
    el.addEventListener('animationiteration', () => {
      el.style.animationDuration = flickerLength();
      // Start the new cycle from its beginning at the new length (changing
      // the length alone would jump to wherever the old time lands in it).
      for (const anim of el.getAnimations()) anim.currentTime = 0;
    });
  }

  // Die orientation. Opposite faces sum to 7. Faces 3 and 4 are swapped
  // from a standard die (4 on the right of 1, 3 on the left), so it's a
  // mirror-image die.
  let front = 1;
  let top = 2;
  let right = 4;

  let busy = false; // snapping animation in progress
  let drag = null;
  let suppressClick = false;

  function depthFor(axis) {
    return (axis === 'x' ? window.innerHeight : window.innerWidth) / 2;
  }

  // Hidden faces restart their CSS animations when shown. Pin the hue
  // animation to the page clock so every face runs in phase (see cube.css;
  // face 4 has its own rotatehue-face5 range). Must run after unhiding.
  // Face 6 is left out so its hue starts fresh from blue
  // each time it comes into view.
  const HUE_RESTART_FACES = new Set(['6']);
  function syncHue(face) {
    if (HUE_RESTART_FACES.has(face.dataset.face)) return;
    for (const anim of face.querySelector('.huerotate').getAnimations()) {
      if (anim.animationName.startsWith('rotatehue')) {
        anim.currentTime = document.timeline.currentTime;
      }
    }
  }

  // --- Lighting: bevel highlights/shadows and face shading ---

  // Direction toward the light (CSS axes: x right, y down, z toward viewer):
  // upper left, mostly in front.
  const LIGHT = (() => {
    const v = [-0.35, -0.45, 0.82];
    const m = Math.hypot(...v);
    return v.map((c) => c / m);
  })();
  const BEVEL_PX = 22; // width of the edge highlight/shadow band
  // All edges are dark; those facing away from the light are darker.
  const BEVEL_LIT = 0.35; // max black alpha on edges facing the light
  const BEVEL_SHADOW = 0.6; // max black alpha on edges facing away
  const FACE_SHADOW = 0.6; // max darkening as a face turns from the light
  const FACE_GLOW = 0.4; // max brightening as a face turns toward it

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  // A rotation about one axis ('x' or 'y'), as a DOMMatrix (same
  // conventions as CSS rotateX/rotateY).
  const rotation = (axis, deg) =>
    axis === 'x'
      ? new DOMMatrix().rotateAxisAngle(1, 0, 0, deg)
      : new DOMMatrix().rotateAxisAngle(0, 1, 0, deg);

  // Shade face n, whose orientation (from facing the viewer) is the
  // rotation matrix m.
  function lightFace(n, m) {
    // The face's own x/y axes and normal, in world space.
    const dir = (x, y, z) => {
      const p = m.transformPoint(new DOMPoint(x, y, z));
      return [p.x, p.y, p.z];
    };
    const X = dir(1, 0, 0);
    const Y = dir(0, 1, 0);
    const N = dir(0, 0, 1);
    const lx = dot(LIGHT, X);
    const ly = dot(LIGHT, Y);

    // Each edge is lit by how much the in-plane light points out through it.
    const edges = [
      ['to right', -lx], // left edge
      ['to bottom', -ly], // top edge
      ['to left', lx], // right edge
      ['to top', ly], // bottom edge
    ];
    const layers = edges.map(([dir, facing]) => {
      const a = facing > 0 ? facing * BEVEL_LIT : -facing * BEVEL_SHADOW;
      return `linear-gradient(${dir}, rgba(0,0,0,${a.toFixed(3)}) 0, rgba(0,0,0,${(a * 0.35).toFixed(3)}) ${BEVEL_PX * 0.4}px, rgba(0,0,0,0) ${BEVEL_PX}px)`;
    });

    // Whole-face tone relative to how lit it is when facing the viewer.
    const rest = LIGHT[2];
    const d = Math.max(0, dot(LIGHT, N)) - rest;
    const tone =
      d < 0
        ? `rgba(0,0,0,${((-d / rest) * FACE_SHADOW).toFixed(3)})`
        : `rgba(255,255,255,${(d * FACE_GLOW).toFixed(3)})`;

    faces[n].querySelector('.cube__shade').style.background = `${layers.join(',')}, ${tone}`;
  }

  // Ring position (degrees) of each face currently laid out, and its axis.
  let ring = {};
  let ringAxis = 'y';

  function lightRing(angle) {
    for (const n in ring) lightFace(n, rotation(ringAxis, ring[n] + angle));
  }

  function showOnly(visible) {
    for (let n = 1; n <= 6; n++) {
      const face = faces[n];
      face.hidden = !(n in visible);
      if (n in visible) syncHue(face); // no-op for faces already in phase
      face.inert = n !== front;
      face.setAttribute('aria-hidden', String(n !== front));
      if (n in visible) face.style.transform = visible[n];
    }
  }

  function layoutRest() {
    cube.style.transform = 'none';
    showOnly({ [front]: 'none' });
    ring = { [front]: 0 };
    lightRing(0);
  }

  function layoutRing(axis) {
    const d = depthFor(axis);
    const rot = axis === 'x' ? 'rotateX' : 'rotateY';
    const turnFace = axis === 'x' ? top : right; // the face at +90deg
    ring = {
      [front]: 0,
      [turnFace]: 90,
      [opposite(front)]: 180,
      [opposite(turnFace)]: -90,
    };
    ringAxis = axis;
    const placed = {};
    for (const n in ring) placed[n] = `${rot}(${ring[n]}deg) translateZ(${d}px)`;
    scene.style.perspective = `${Math.max(window.innerWidth, window.innerHeight) * 1.5}px`;
    showOnly(placed);
    setAngle(axis, 0);
  }

  // `velocity` (deg/ms) drives a slight stretch along the direction of travel.
  function setAngle(axis, angle, velocity = 0) {
    const rot = axis === 'x' ? 'rotateX' : 'rotateY';
    const s = fullMotion() ? Math.min(STRETCH_MAX, Math.abs(velocity) * STRETCH) : 0;
    // Keep roughly constant area: stretch one way, squeeze the other.
    const [sx, sy] = axis === 'x' ? [1 - s / 2, 1 + s] : [1 + s, 1 - s / 2];
    cube.style.transform =
      `scale(${sx.toFixed(4)}, ${sy.toFixed(4)}) ` +
      `translateZ(${-depthFor(axis)}px) ${rot}(${angle}deg)`;
    lightRing(angle);
  }

  // Update die orientation after a completed quarter turn.
  // y +1: left face comes to front; y -1: right face comes to front.
  // x -1: top face comes to front;  x +1: bottom face comes to front.
  function commit(axis, dir) {
    if (axis === 'y') {
      const oldFront = front;
      if (dir > 0) {
        front = opposite(right);
        right = oldFront;
      } else {
        front = right;
        right = opposite(oldFront);
      }
    } else {
      const oldFront = front;
      if (dir < 0) {
        front = top;
        top = opposite(oldFront);
      } else {
        front = opposite(top);
        top = oldFront;
      }
    }
  }

  // Run a damped spring from x0 (velocity v0) to `target`, calling
  // onFrame(x, v) each frame and onDone() once it has settled.
  function runSpring(x0, v0, target, { k, c, noOvershoot }, onFrame, onDone) {
    const side = Math.sign(x0 - target);
    let x = x0;
    let v = v0;
    let last = performance.now();
    const step = (now) => {
      // Fixed substeps keep the spring stable on slow or dropped frames.
      let dt = Math.min(now - last, 64);
      last = now;
      while (dt > 0) {
        const h = Math.min(dt, 4);
        v += (-k * (x - target) - c * v) * h;
        x += v * h;
        dt -= h;
      }
      // A hard flick can still carry a critically damped spring past the
      // target; with reduced motion, stop at it instead.
      if (noOvershoot && Math.sign(x - target) !== side) return onDone();
      // Stop once the remaining motion is imperceptible.
      if (Math.abs(x - target) < 0.3 && Math.abs(v) < 0.005) return onDone();
      onFrame(x, v);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // Animate from `from` to `target` with a damped spring, starting at the
  // release velocity so a flick carries straight into the settle. The same
  // spring drives both completing a turn and returning to flat.
  function snapTo(axis, from, target, velocity = 0) {
    busy = true;
    const finish = () => {
      if (target !== 0) commit(axis, Math.sign(target));
      layoutRest();
      busy = false;
      if (autoActive) return continueAuto();
      if (targetFace !== null) continueToTarget();
      else writeHash();
      // A face change by the user (drag, key or #n link) resets the
      // auto-rotator to 30s.
      if (target !== 0) scheduleAuto(AUTO_AFTER_USER_MS);
    };
    const spring = fullMotion() ? SPRING_FULL : SPRING_REDUCED;
    runSpring(from, velocity, target, spring, (x, v) => setAngle(axis, x, v), finish);
  }

  function rotate(axis, dir) {
    if (busy || drag) return;
    layoutRing(axis);
    snapTo(axis, 0, dir * 90);
  }

  // --- URL hash: #1..#6 tracks the front face ---

  const MOVES = [
    ['y', 1],
    ['y', -1],
    ['x', -1],
    ['x', 1],
  ];
  let targetFace = null; // face being rotated to after a hash change

  const faceFromHash = () => {
    const m = /^#([1-6])$/.exec(location.hash);
    return m ? Number(m[1]) : null;
  };

  // Replace rather than push, so turning doesn't fill the back button.
  function writeHash() {
    if (location.hash !== `#${front}`) history.replaceState(history.state, '', `#${front}`);
  }

  // Shortest sequence of quarter turns that brings face n to the front
  // (at most two: neighbours take one, the opposite face two).
  function pathTo(n) {
    if (n === front) return [];
    const start = [front, top, right];
    const restore = () => ([front, top, right] = start);
    for (const m of MOVES) {
      commit(...m);
      const hit = front === n;
      restore();
      if (hit) return [m];
    }
    for (const m1 of MOVES) {
      for (const m2 of MOVES) {
        commit(...m1);
        commit(...m2);
        const hit = front === n;
        restore();
        if (hit) return [m1, m2];
      }
    }
    return [];
  }

  // Take the next quarter turn toward targetFace; snapTo's finish calls
  // back here until it's in front.
  function continueToTarget() {
    if (targetFace === null || busy || drag) return;
    if (front === targetFace) {
      targetFace = null;
      writeHash();
      return;
    }
    rotate(...pathTo(targetFace)[0]);
  }

  window.addEventListener('hashchange', () => {
    const n = faceFromHash();
    if (n === null) return writeHash(); // unknown hash: show the current face
    targetFace = n;
    continueToTarget();
  });

  // --- Auto-rotator ---
  // Every 20-120s, turn up / down / not at all, plus left / right / not
  // at all (a diagonal is two quarter turns in a row). Neither: stay on
  // this face and pick a new time. A face change by the user resets the
  // wait to 30s. On/off via ?auto (see autoOn) and the play/pause button.

  const AUTO_MIN_MS = 20000;
  const AUTO_MAX_MS = 120000;
  const AUTO_AFTER_USER_MS = 30000;
  const VERTICAL = [['x', 1], ['x', -1], null]; // up, down, none
  const HORIZONTAL = [['y', -1], ['y', 1], null]; // left, right, none

  let autoTimer = null;
  let autoActive = false; // an auto turn sequence is running
  let autoMoves = []; // remaining quarter turns in it

  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const randomAutoDelay = () => AUTO_MIN_MS + Math.random() * (AUTO_MAX_MS - AUTO_MIN_MS);

  // Current wait, for the play button's progress ring.
  let autoStart = 0;
  let autoWait = 0; // 0 while turning: the ring shows full

  function scheduleAuto(ms) {
    clearTimeout(autoTimer);
    if (!autoOn) return;
    autoStart = performance.now();
    autoWait = ms;
    autoTimer = setTimeout(autoTick, ms);
  }

  function autoTick() {
    if (document.hidden) return scheduleAuto(randomAutoDelay());
    // The user is mid-gesture or something is already moving: don't turn
    // the cube out from under them.
    if (busy || drag || targetFace !== null) return scheduleAuto(AUTO_AFTER_USER_MS);

    autoMoves = [pick(VERTICAL), pick(HORIZONTAL)].filter(Boolean);
    if (autoMoves.length === 0) return scheduleAuto(randomAutoDelay());
    autoActive = true;
    autoWait = 0;
    rotate(...autoMoves.shift());
  }

  // --- Play/pause button (cube.css .autoplay), one on every face ---
  // Clicking reloads with ?auto flipped, keeping the current face (hash)
  // and the other query flags. While playing, a ring fills clockwise over
  // the current wait.
  const autoButtons = cube.querySelectorAll('.autoplay');
  const autoSwitchUrl = () => {
    const url = new URL(location.href);
    url.searchParams.set('auto', autoOn ? '0' : '1');
    return url.href;
  };
  for (const btn of autoButtons) {
    btn.querySelector('.autoplay__label').textContent = autoOn
      ? 'Pause auto-rotation'
      : 'Play auto-rotation';
    btn.href = autoSwitchUrl();
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      location.assign(autoSwitchUrl()); // current face, fresh timer
    });
  }
  if (autoOn) {
    const ring = (now) => {
      const p = autoWait ? Math.min(1, (now - autoStart) / autoWait) : 1;
      const deg = `${(p * 360).toFixed(1)}deg`;
      for (const btn of autoButtons) btn.style.setProperty('--autoplay-p', deg);
      requestAnimationFrame(ring);
    };
    requestAnimationFrame(ring);
  }

  // Called from snapTo's finish while an auto sequence runs.
  function continueAuto() {
    if (autoMoves.length) return rotate(...autoMoves.shift());
    autoActive = false;
    writeHash();
    scheduleAuto(randomAutoDelay());
  }

  // --- Social links menu (cube.css .social), one on every face ---
  // The open state is shared (.social-open on <html>), so it stays the same
  // as the cube turns. Escape closes it.
  const socialToggles = cube.querySelectorAll('.social__toggle');
  function setSocialOpen(open) {
    document.documentElement.classList.toggle('social-open', open);
    for (const t of socialToggles) {
      t.setAttribute('aria-expanded', String(open));
      t.querySelector('.social__label').textContent = open ? 'Hide links' : 'Show links';
    }
  }
  for (const t of socialToggles) {
    t.addEventListener('click', () => {
      setSocialOpen(!document.documentElement.classList.contains('social-open'));
    });
  }
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') setSocialOpen(false);
  });

  // --- Pointer (touch + mouse) dragging ---

  scene.addEventListener('pointerdown', (e) => {
    suppressClick = false;
    if (busy || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    drag = {
      id: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      axis: null,
      angle: 0,
      velocity: 0, // deg per ms
      lastAngle: 0,
      lastTime: e.timeStamp,
    };
  });

  scene.addEventListener('pointermove', (e) => {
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
    if (!drag || e.pointerId !== drag.id) return;
    const { axis, angle } = drag;
    // A pause before release cancels the flick.
    const velocity = e.timeStamp - drag.lastTime > 80 ? 0 : drag.velocity;
    drag = null;
    scene.classList.remove('is-dragging');
    if (!axis) return; // was a tap; let the click through

    suppressClick = true;
    const cancelled = e.type === 'pointercancel';
    const projected = cancelled ? 0 : angle + velocity * FLICK_MS;
    const target = Math.abs(projected) > COMMIT_ANGLE ? Math.sign(projected) * 90 : 0;
    snapTo(axis, angle, target, cancelled ? 0 : velocity);
  }

  scene.addEventListener('pointerup', endDrag);
  scene.addEventListener('pointercancel', endDrag);

  // Don't follow a link when the gesture was a drag.
  scene.addEventListener(
    'click',
    (e) => {
      if (suppressClick) {
        e.preventDefault();
        e.stopPropagation();
        suppressClick = false;
      }
    },
    true,
  );

  // Stop native link/image drag-and-drop from hijacking the gesture.
  scene.addEventListener('dragstart', (e) => e.preventDefault());

  // --- Keyboard, for desktop testing ---
  // Arrow direction matches the swipe direction.
  window.addEventListener('keydown', (e) => {
    const moves = {
      ArrowRight: ['y', 1],
      ArrowLeft: ['y', -1],
      ArrowDown: ['x', -1],
      ArrowUp: ['x', 1],
    };
    const move = moves[e.key];
    if (!move) return;
    e.preventDefault();
    rotate(...move);
  });

  // Open on the face named in the URL, or a random one if there isn't one,
  // without animating.
  const initial = faceFromHash() ?? 1 + Math.floor(Math.random() * 6);
  for (const m of pathTo(initial)) commit(...m);
  layoutRest();
  writeHash();
  // The first face's animation may (re)start after this script runs.
  requestAnimationFrame(() => requestAnimationFrame(() => syncHue(faces[front])));

  // Intro: the chosen face rolls in diagonally from the top right. It opens
  // tilted 35deg along the diagonal (its left and bottom neighbours
  // showing), rolls down-left onto the screen in 0.35s easing in
  // (accelerating), then a spring takes over with part of that speed so it
  // swings a little past and settles. Skipped with reduced motion.
  const INTRO_ANGLE = 35; // total tilt along the diagonal
  const INTRO_MS = 350;
  const INTRO_BOUNCE = 0.4; // share of the arrival speed carried into the bounce
  const SPRING_INTRO = spring(0.014, 0.65); // quicker than a normal turn
  const easeIn = (t) => t * t; // quadratic ease-in

  // Turning about both axes at once shows three faces, so lay the cube out
  // as a solid box W x H x W: front, left (W x H, depth W) and bottom
  // (stretched from H to W deep).
  function layoutIntro() {
    const W = window.innerWidth;
    const H = window.innerHeight;
    scene.style.perspective = `${Math.max(W, H) * 1.5}px`;
    showOnly({
      [front]: `translateZ(${W / 2}px)`,
      [opposite(right)]: `rotateY(-90deg) translateZ(${W / 2}px)`,
      [opposite(top)]: `rotateX(-90deg) translateZ(${H / 2}px) scaleY(${W / H})`,
    });
    ring = {}; // lighting is done by setIntroTilt
  }

  // Tilt `deg` along the diagonal: positive rotateX and rotateY push the
  // front face toward the top right.
  function setIntroTilt(deg) {
    const a = deg / Math.SQRT2;
    cube.style.transform = `translateZ(${-window.innerWidth / 2}px) rotateX(${a}deg) rotateY(${a}deg)`;
    const base = new DOMMatrix().rotateAxisAngle(1, 0, 0, a).rotateAxisAngle(0, 1, 0, a);
    lightFace(front, base);
    lightFace(opposite(right), base.rotateAxisAngle(0, 1, 0, -90));
    lightFace(opposite(top), base.rotateAxisAngle(1, 0, 0, -90));
  }

  if (fullMotion()) {
    busy = true; // no dragging until the intro has settled
    layoutIntro();
    setIntroTilt(INTRO_ANGLE);
    const done = () => {
      layoutRest();
      busy = false;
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

  scheduleAuto(randomAutoDelay());
})();
