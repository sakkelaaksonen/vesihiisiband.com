/*
  Build: npm run build -> dist/ (Sevalla's publish directory).

  - src/ is the site's source; each page (index, doomed, info) is an entry point.
  - The cube page comes as one file: its built (minified) CSS and JS are
    inlined into index.html, and the HTML is minified (see singleFile).
    The browser keeps the page and rechecks it on each visit (Sevalla's
    max-age=0): unchanged, it gets a bodiless 304; after a deploy, the new
    page with its CSS and JS together, so they can't get out of step.
  - The images the pages and CSS use are bundled into dist/assets/ with
    content-hashed names (cache busting: _headers caches them for a year).
    Unused files in src/img aren't copied.
  - No modulepreload polyfill: there's one script and no imports to preload.
  - doomed.html's video isn't part of the build; the dev server serves it
    from video/ (devVideo), see scripts/video.js.
  - src/public/ is copied to dist/ as-is, with fixed names: _headers,
    robots.txt, manifest.json, favicons, and the link-preview image
    (Facebook asks for it by its exact URL).
*/
import { createReadStream, existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const root = import.meta.dirname;
const src = resolve(root, 'src');

/** Take a built file out of the bundle and return its text. */
function takeAsset(bundle, file) {
  const asset = bundle[file];
  if (!asset) return null;
  delete bundle[file];
  return String(asset.type === 'chunk' ? asset.code : asset.source);
}

/**
 * Minify HTML: drop comments and the indentation at line starts, outside
 * <script> and <style> (their contents are left exactly as they are).
 */
const minifyHtml = (html) =>
  html
    .split(/(<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>)/)
    .map((part, i) => (i % 2 ? part : part.replace(/<!--[\s\S]*?-->/g, '').replace(/\n\s+/g, '\n')))
    .join('');

/**
 * index.html as one file: the built stylesheet into a <style> (its url()s
 * are relative to assets/, so they get that prefix), the built script into
 * an inline module script (still deferred, as module scripts are), then
 * the HTML minified. The inlined files are dropped from dist/assets.
 */
const singleFile = {
  name: 'single-file',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html, { bundle, filename }) {
      if (!bundle || !filename.endsWith('index.html')) return html;
      const inlined = html
        .replace(
          /<link rel="stylesheet"[^>]*href="\.\/(assets\/[^"]+\.css)"[^>]*>/g,
          (tag, file) => {
            const css = takeAsset(bundle, file);
            return css === null
              ? tag
              : `<style>${css.replace(/url\((["']?)\.\//g, 'url($1./assets/')}</style>`;
          },
        )
        .replace(
          /<script type="module"[^>]*src="\.\/(assets\/[^"]+\.js)"[^>]*><\/script>/g,
          (tag, file) => {
            const js = takeAsset(bundle, file);
            return js === null
              ? tag
              : `<script type="module">${js.replaceAll('</script', '<\\/script')}</script>`;
          },
        );
      return minifyHtml(inlined);
    },
  },
};

/**
 * Dev server only: serve /video/* from the repo's video/ folder (it isn't
 * part of the site or the build; see scripts/video.js), with byte ranges so
 * the video can seek.
 */
const videoDir = resolve(root, 'video');
const devVideo = {
  name: 'dev-video',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/video', (req, res, next) => {
      const file = resolve(videoDir, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, ''));
      if (!file.startsWith(`${videoDir}/`) || !existsSync(file)) return next();
      const size = statSync(file).size;
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
      let [start, end] = [0, size - 1];
      if (range?.[1]) [start, end] = [Number(range[1]), range[2] ? Number(range[2]) : size - 1];
      else if (range?.[2]) start = size - Number(range[2]); // the last n bytes
      end = Math.min(end, size - 1);
      res.writeHead(range ? 206 : 200, {
        'Content-Type': 'video/mp4',
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
        ...(range && { 'Content-Range': `bytes ${start}-${end}/${size}` }),
      });
      createReadStream(file, { start, end }).pipe(res);
    });
  },
};

export default defineConfig({
  root: src,
  base: './',
  envDir: root, // .env and .env.local at the repo root
  plugins: [singleFile, devVideo],
  build: {
    outDir: resolve(root, 'dist'),
    emptyOutDir: true,
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: {
        index: resolve(src, 'index.html'),
        doomed: resolve(src, 'doomed.html'),
        info: resolve(src, 'info.html'),
      },
    },
  },
});
