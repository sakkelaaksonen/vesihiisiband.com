/*
  The controls on every face (styled in cube.css, section 6). Every face
  has its own copy, so they turn with the cube; their state is shared.
*/
import { withFlag } from './flags.js';

/**
 * Social links menu. The open state is a class on <html> (.social-open),
 * so it stays the same as the cube turns. Returns { close }.
 */
export function initSocialMenu(scope) {
  const toggles = scope.querySelectorAll('.social__toggle');
  const isOpen = () => document.documentElement.classList.contains('social-open');
  const setOpen = (open) => {
    document.documentElement.classList.toggle('social-open', open);
    for (const t of toggles) {
      t.setAttribute('aria-expanded', String(open));
      t.querySelector('.social__label').textContent = open ? 'Hide links' : 'Show links';
    }
  };
  for (const t of toggles) t.addEventListener('click', () => setOpen(!isOpen()));
  return { close: () => setOpen(false) };
}

/**
 * Auto-rotate play/pause button. Clicking reloads with ?auto flipped,
 * keeping the current face (hash) and the other flags, so no timer state
 * survives a switch. While playing, the visible buttons' rings fill over
 * the current wait: progress() returns 0-1. Returns { updateHref }, to
 * call when the hash changes (so "open in new tab" gets the right face).
 */
export function initPlayButton(scope, autoOn, progress) {
  const buttons = scope.querySelectorAll('.autoplay');
  const target = () => withFlag(location.href, 'auto', autoOn ? '0' : '1');
  const updateHref = () => {
    for (const b of buttons) b.href = target();
  };
  for (const b of buttons) {
    b.querySelector('.autoplay__label').textContent = autoOn
      ? 'Pause auto-rotation'
      : 'Play auto-rotation';
    b.addEventListener('click', (e) => {
      e.preventDefault();
      location.assign(target());
    });
  }
  updateHref();

  if (autoOn) {
    const ring = () => {
      const deg = `${(progress() * 360).toFixed(1)}deg`;
      for (const b of scope.querySelectorAll('.cube__face:not([hidden]) .autoplay')) {
        b.style.setProperty('--autoplay-p', deg);
      }
      requestAnimationFrame(ring);
    };
    requestAnimationFrame(ring);
  }
  return { updateHref };
}
