/*
  The doomed.html video, video/doom-drool-short.mp4 (NAME below; the page's
  local <source> must match). Kept out of git, so:
  - the copy the site plays lives in object storage (Sevalla's, which is
    S3-compatible, on Cloudflare R2), at VITE_VIDEO_URL (.env);
  - a local copy lives in video/ (gitignored); the dev server plays it.

    npm run video:upload   upload the video from video/ to the bucket
    npm run stage          prepare a show laptop (plays offline afterwards)

  Upload uses rclone (https://rclone.org): install it, run `rclone config`
  and add an S3 remote with the bucket's endpoint and access keys from
  Sevalla. Then name the remote and bucket in .env.local (not committed):
    VIDEO_REMOTE=sevalla:my-bucket

  stage: gets the video (video/, or downloads it from VITE_VIDEO_URL),
  builds the site, puts the video into dist/video/ and serves dist/ (vite
  preview, opening doomed.html). dist/doomed.html also plays straight from
  disk, without a server, as long as dist/video/ is next to it.
*/
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  createWriteStream,
  existsSync,
  linkSync,
  mkdirSync,
  renameSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { loadEnv } from 'vite';

const root = resolve(import.meta.dirname, '..');
const NAME = 'doom-drool-short.mp4';
const local = resolve(root, 'video', NAME);
const env = loadEnv('production', root, '');

function run(cmd, args) {
  const result = spawnSync(cmd, args, { stdio: 'inherit', cwd: root });
  if (result.error) throw result.error;
  if (result.status) process.exit(result.status);
}

function upload() {
  if (!existsSync(local)) throw new Error(`No video at ${local}`);
  if (!env.VIDEO_REMOTE) {
    throw new Error('Set VIDEO_REMOTE in .env.local, e.g. VIDEO_REMOTE=sevalla:my-bucket');
  }
  run('rclone', ['copyto', '--progress', local, `${env.VIDEO_REMOTE}/${NAME}`]);
  console.log(
    `\nUploaded. Its public URL goes in .env as VITE_VIDEO_URL (now: ${env.VITE_VIDEO_URL}).`,
  );
}

async function download() {
  const url = env.VITE_VIDEO_URL;
  console.log(`No local copy; downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed: ${res.status} ${res.statusText}`);
  mkdirSync(dirname(local), { recursive: true });
  const part = `${local}.part`; // renamed when complete, so a broken download isn't used
  await pipeline(Readable.fromWeb(res.body), createWriteStream(part));
  renameSync(part, local);
}

async function stage() {
  if (!existsSync(local)) await download();
  run('npx', ['vite', 'build']);
  const target = resolve(root, 'dist', 'video', NAME);
  mkdirSync(dirname(target), { recursive: true });
  try {
    linkSync(local, target); // a hard link: instant, no second copy on disk
  } catch {
    copyFileSync(local, target);
  }
  console.log('\nReady: dist/ plays offline (served below, or open dist/doomed.html from disk).');
  run('npx', ['vite', 'preview', '--open', '/doomed.html']);
}

const command = process.argv[2];
if (command === 'upload') upload();
else if (command === 'stage') await stage();
else console.log('Usage: node scripts/video.js upload|stage');
