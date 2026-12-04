/*
  Build-time templating for the cube's six faces (used by vite.config.js,
  in dev and build). index.html has a <!-- @faces --> marker; it's replaced
  with six static <section class="cube__face"> elements put together from
  the partials in src/partials/.

  FACES is the one place that says which theme sits on which face, and which
  layers each face has, so each face contains only what it uses. cube.css
  styles faces by theme (data-theme).

  Layer order matters for stacking: a face's `before` layers come first
  (behind everything), then the debug badge, the controls, its `layers`,
  and the texture on top.
*/
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Faces in die order 1-6 (opposite faces sum to 7). */
export const FACES = [
  { theme: 'logo', layers: ['starfield', 'hue-star'] },
  { theme: 'toad', layers: ['hue'] },
  { theme: 'thundra', layers: ['starfield', 'hue'] },
  { theme: 'dozen', layers: ['hue'] },
  { theme: 'portrait', before: ['portrait'], layers: [] }, // duotone replaces the hue tint
  { theme: 'grid', before: ['mist'], layers: ['starfield', 'hue'] },
];

/** Read partials from a folder: partial('controls') -> controls.html. */
export const partialsFrom = (dir) => (name) =>
  readFileSync(resolve(dir, `${name}.html`), 'utf8').trim();

/**
 * The six faces as HTML. They start without a position (data-slot), which
 * cube.css hides; cube.js gives the requested face its slot once it's
 * ready, so no face flashes up (or loads its pictures) on the way to
 * another.
 */
export function renderFaces(faces, partial) {
  return faces
    .map(({ theme, before = [], layers = [] }, i) => {
      const n = i + 1;
      const parts = [
        ...before.map(partial),
        `<span class="cube__debug">${n}</span>`,
        partial('controls'),
        ...layers.map(partial),
        partial('texture'),
      ];
      return `<section class="cube__face" data-face="${n}" data-theme="${theme}">\n${parts.join('\n')}\n</section>`;
    })
    .join('\n');
}
