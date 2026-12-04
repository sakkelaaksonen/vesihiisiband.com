/*
  Build: npm run build -> dist/ (Sevalla's publish directory).

  - src/ is the site's source; both pages are entry points.
  - CSS, JS and the images the pages and CSS use are bundled into
    dist/assets/ with content-hashed names (cache busting: _headers caches
    them for a year). Unused files in src/img aren't copied.
  - src/public/ is copied to dist/ as-is, with fixed names: _headers,
    robots.txt, manifest.json, favicons, and the link-preview image
    (Facebook asks for it by its exact URL).
*/
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const root = import.meta.dirname;
const src = resolve(root, 'src');

export default defineConfig({
  root: src,
  base: './',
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
