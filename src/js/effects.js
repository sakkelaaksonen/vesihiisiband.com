/*
  Small scripted touches to the CSS effects (styled in cube.css).
*/

/**
 * The portrait backdrop scrolls by one photo tile and loops. For the loop
 * to be seamless, the halftone dot grid must repeat with the tile: pick a
 * dot size near dotBase that fits a whole number of times across the tile
 * width, and round the tile height to a whole number of dots (a <1%
 * stretch of the photo). ratio is the photo's width / height.
 */
export function backdropTiles(width, ratio, dotBase) {
  const dot = width / Math.max(1, Math.round(width / dotBase));
  const tileH = Math.max(1, Math.round(width / ratio / dot)) * dot;
  return { dot, tileH };
}

/** Keep the backdrop's --dot and --tile-h fitted to the viewport width. */
export function fitBackdropTiles(backdrop) {
  const css = getComputedStyle(backdrop);
  const ratio =
    Number(css.getPropertyValue('--photo-w')) / Number(css.getPropertyValue('--photo-h'));
  const dotBase = Number.parseFloat(css.getPropertyValue('--dot-base'));
  const fit = () => {
    // Faces are the size of the viewport.
    const { dot, tileH } = backdropTiles(window.innerWidth, ratio, dotBase);
    backdrop.style.setProperty('--dot', `${dot}px`);
    backdrop.style.setProperty('--tile-h', `${tileH}px`);
  };
  fit();
  window.addEventListener('resize', fit);
}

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
