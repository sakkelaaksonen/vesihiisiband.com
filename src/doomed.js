/*
  The projector page (doomed.html): the clips (js/clips.js) as a shuffled
  playlist, with play/pause, previous/next and a playhead (doomed.css).

  Keys: Space play/pause, Left/Right -/+30 s, N/P next/previous clip,
  Escape closes the menu. The controls and the cursor hide after IDLE_MS
  without input, so they stay off the projection; any move, tap or key
  shows them again.

  Each clip plays from its local copy in ./video/ if there is one (dev
  server, show laptop), else from the bucket (VITE_VIDEO_BASE, .env).
*/
import { CLIPS } from './js/clips.js';
import { createPlaylist } from './js/playlist.js';

const SEEK_STEP = 30; // seconds, arrow keys
const IDLE_MS = 3000;
const RETRY_MS = 1000; // after a clip fails everywhere, wait, then the next
const BASE = import.meta.env.VITE_VIDEO_BASE;

const root = document.documentElement;
const video = document.querySelector('.bg-video');
const player = document.querySelector('.player');
const playButton = player.querySelector('.player__play');
const toggle = player.querySelector('.player__toggle');
const range = player.querySelector('.player__range');
const time = player.querySelector('.player__time');

// --- Playlist ------------------------------------------------------------

const playlist = createPlaylist(CLIPS);
const noLocal = new Set(); // clips without a local copy: straight to the bucket

function load(name) {
  video.src = noLocal.has(name) ? BASE + name : `./video/${name}`;
  video.play().catch(() => {}); // a browser may want a tap before playing
}

video.addEventListener('error', () => {
  const name = playlist.current();
  if (!noLocal.has(name)) {
    noLocal.add(name); // no local copy: try the bucket
    load(name);
  } else {
    setTimeout(() => load(playlist.next()), RETRY_MS); // unavailable: skip it
  }
});
video.addEventListener('ended', () => load(playlist.next()));

const next = () => load(playlist.next());
const prev = () => load(playlist.prev());

// --- Play/pause ----------------------------------------------------------

const togglePlay = () => (video.paused ? video.play().catch(() => {}) : video.pause());
const syncPlaying = () => root.classList.toggle('playing', !video.paused);
video.addEventListener('play', syncPlaying);
video.addEventListener('pause', syncPlaying);
playButton.addEventListener('click', togglePlay);

// --- Menu: previous, next, playhead ----------------------------------------

const setMenu = (open) => {
  root.classList.toggle('player-open', open);
  toggle.setAttribute('aria-expanded', String(open));
};
toggle.addEventListener('click', () => setMenu(!root.classList.contains('player-open')));
player.querySelector('.player__prev').addEventListener('click', prev);
player.querySelector('.player__next').addEventListener('click', next);

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function showTime(fraction) {
  range.value = String(fraction);
  range.style.setProperty('--p', `${(fraction * 100).toFixed(2)}%`);
  time.textContent = `${clock(fraction * video.duration)} / ${clock(video.duration)}`;
}

let dragging = false; // the playhead is being dragged: don't move it back
video.addEventListener('timeupdate', () => {
  if (!dragging && video.duration) showTime(video.currentTime / video.duration);
});
range.addEventListener('input', () => {
  dragging = true;
  if (!video.duration) return;
  video.currentTime = Number(range.value) * video.duration;
  showTime(Number(range.value));
});
range.addEventListener('change', () => {
  dragging = false;
});

// --- Keys --------------------------------------------------------------------

document.addEventListener('keydown', (e) => {
  if (e.target === range && e.key.startsWith('Arrow')) return; // the slider's own
  if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) {
    e.preventDefault(); // (a focused button already clicks on Space)
    togglePlay();
  } else if (e.key === 'ArrowRight') video.currentTime += SEEK_STEP;
  else if (e.key === 'ArrowLeft') video.currentTime -= SEEK_STEP;
  else if (e.key === 'n' || e.key === 'N') next();
  else if (e.key === 'p' || e.key === 'P') prev();
  else if (e.key === 'Escape') setMenu(false);
});

// --- Idle: hide the controls and cursor ------------------------------------

let idleTimer = 0;
function wake() {
  root.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(function sleep() {
    // Not while the pointer rests on the controls.
    if (player.matches(':hover')) idleTimer = setTimeout(sleep, IDLE_MS);
    else root.classList.add('idle');
  }, IDLE_MS);
}
for (const type of ['pointermove', 'pointerdown', 'keydown']) {
  document.addEventListener(type, wake, { passive: true });
}

// --- Start ---------------------------------------------------------------------

wake();
load(playlist.current());
