/*
  Small scripted touches to the CSS effects (styled in cube.css).
*/

/**
 * Flicker: give every cycle on every face its own random length, 1.30-1.75x
 * the base length set in the CSS, so faces don't flicker in step and the
 * rhythm doesn't repeat.
 */
export function randomizeFlicker(elements) {
  for (const el of elements) {
    const base = Number.parseFloat(getComputedStyle(el).animationDuration);
    const length = () => `${(base * (1.3 + Math.random() * 0.45)).toFixed(2)}s`;
    el.style.animationDuration = length();
    el.addEventListener('animationiteration', () => {
      el.style.animationDuration = length();
      // Start the new cycle from its beginning at the new length (changing
      // the length alone would jump to wherever the old time lands in it).
      for (const anim of el.getAnimations()) anim.currentTime = 0;
    });
  }
}
