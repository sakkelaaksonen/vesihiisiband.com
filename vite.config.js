/*
  Build: npm run build -> dist/ (Sevalla's publish directory).

  - src/ is the site's source; both pages are entry points.
  - The cube's six faces are put together at build time (and in dev) from
    src/partials/ by build/faces.js, replacing <!-- @faces --> in
    index.html, so the browser gets plain static HTML.
  - CSS, JS and the images the pages and CSS use are bundled into
    dist/assets/ with content-hashed names (cache busting: _headers caches
    them for a year). Unused files in src/img aren't copied.
  - src/public/ is copied to dist/ as-is, with fixed names: _headers,
    robots.txt, manifest.json, favicons, and the link-preview image
    (Facebook asks for it by its exact URL).
*/
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { FACES, partialsFrom, renderFaces } from './build/faces.js';

const root = import.meta.dirname;
const src = resolve(root, 'src');
const partials = resolve(src, 'partials');

/** Replace <!-- @faces --> with the generated faces; reload on changes. */
const faces = {
  name: 'cube-faces',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => html.replace('<!-- @faces -->', renderFaces(FACES, partialsFrom(partials))),
  },
  handleHotUpdate({ file, server }) {
    if (file.startsWith(partials) || file === resolve(root, 'build/faces.js')) {
      server.ws.send({ type: 'full-reload' });
    }
  },
};

export default defineConfig({
  root: src,
  base: './',
  plugins: [faces],
  build: {
    outDir: resolve(root, 'dist'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: resolve(src, 'index.html'),
        doomed: resolve(src, 'doomed.html'),
      },
    },
  },
});
