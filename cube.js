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

  // ?motion=full forces the full spring even when the OS asks for reduced
  // motion (for testing on machines with that setting on).
  const forceFullMotion = new URLSearchParams(location.search).get('motion') === 'full';
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const fullMotion = () => forceFullMotion || !reducedMotion.matches;
  // Lets CSS-only motion (face 4's grain and flicker) honour ?motion=full.
  if (forceFullMotion) document.documentElement.classList.add('motion-full');
  const params = new URLSearchParams(location.search);
  // ?faceid=1 shows the face number badges (debugging).
  if (params.get('faceid') === '1') document.documentElement.classList.add('show-faceid');
  // ?nologo=1 hides the social links on every face.
  if (params.get('nologo') === '1') document.documentElement.classList.add('hide-links');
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

  // Face 4's duotone/halftone photo (styled in cube.css). The grain,
  // flicker and vignette on every face are in the face markup (.lofi-fx).
  const lofi = document.createElement('div');
  lofi.className = 'lofi';
  lofi.setAttribute('aria-hidden', 'true');
  lofi.innerHTML =
    '<div class="lofi__duo"></div>' +
    '<div class="lofi__halftone"><div class="lofi__dots"></div></div>';
  faces[4].prepend(lofi);

  // Die orientation. 1, 2 and 3 meet at a corner, as on a real die.
  let front = 1;
  let top = 2;
  let right = 3;

  let busy = false; // snapping animation in progress
  let drag = null;
  let suppressClick = false;

  function depthFor(axis) {
    return (axis === 'x' ? window.innerHeight : window.innerWidth) / 2;
  }

  // Hidden faces restart their CSS animations when shown. Pin the hue
  // animation to the page clock so every face runs in phase (see cube.css;
  // face 5 has its own rotatehue-face5 range). Must run after unhiding.
  // Face 6 is left out so its hue (and star zoom) start fresh from blue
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

  // Shade face n, rotated theta degrees about `axis` from facing the viewer.
  function lightFace(n, axis, theta) {
    const t = (theta * Math.PI) / 180;
    const c = Math.cos(t);
    const s = Math.sin(t);
    // The face's own x/y axes and normal, in world space.
    const [X, Y, N] =
      axis === 'x'
        ? [[1, 0, 0], [0, c, s], [0, -s, c]]
        : [[c, 0, -s], [0, 1, 0], [s, 0, c]];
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
    for (const n in ring) lightFace(n, ringAxis, ring[n] + angle);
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

  // Animate from `from` to `target` with a damped spring, starting at the
  // release velocity so a flick carries straight into the settle. The same
  // spring drives both completing a turn and returning to flat.
  function snapTo(axis, from, target, velocity = 0) {
    busy = true;
    const finish = () => {
      if (target !== 0) commit(axis, Math.sign(target));
      layoutRest();
      busy = false;
      if (targetFace !== null) continueToTarget();
      else writeHash();
    };
    const { k, c, noOvershoot } = fullMotion() ? SPRING_FULL : SPRING_REDUCED;
    const side = Math.sign(from - target);

    let x = from;
    let v = velocity;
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
      if (noOvershoot && Math.sign(x - target) !== side) return finish();
      // Stop once the remaining motion is imperceptible.
      if (Math.abs(x - target) < 0.3 && Math.abs(v) < 0.005) return finish();
      setAngle(axis, x, v);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function rotate(axis, dir) {
    if (busy || drag) return;
    layoutRing(axis);
    snapTo(axis, 0, dir * 90);
  }

  // --- URL hash: #1..#6 tracks the front face ---

  const MOVES = [['y', 1], ['y', -1], ['x', -1], ['x', 1]];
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

    const raw =
      drag.axis === 'y'
        ? (dx / window.innerWidth) * 90
        : (-dy / window.innerHeight) * 90;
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
    true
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
})();
