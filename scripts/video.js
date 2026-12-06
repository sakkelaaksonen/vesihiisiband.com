/*
  The projector page's video clips (src/js/clips.js; doomed.html plays
  them as a shuffled playlist). Kept out of git, so:
  - the copies the site plays live in object storage (Sevalla's, which is
    S3-compatible, on Cloudflare R2), under VITE_VIDEO_BASE (.env);
  - local copies live in video/ (gitignored); the dev server plays them.

    npm run video:upload   upload the clips from video/ to the bucket
    npm run stage          prepare a show laptop (plays offline afterwards)

  Upload uses rclone (https://rclone.org): install it, run `rclone config`
  and add an S3 remote with the bucket's endpoint and access keys from
  Sevalla. Then name the remote and bucket in .env.local (not committed):
    VIDEO_REMOTE=sevalla:my-bucket
  (Clips under 100 MB can also go up through Sevalla's dashboard.)

  stage: gets the clips (video/, or downloads missing ones from the
  bucket), builds the site, puts the clips into dist/video/ and serves
  dist/ (vite preview, opening doomed.html). dist/doomed.html also plays
  straight from disk, without a server, as long as dist/video/ is next to
  it.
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
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { loadEnv } from 'vite';
import { CLIPS } from '../src/js/clips.js';

const root = resolve(import.meta.dirname, '..');
const localDir = resolve(root, 'video');
const env = loadEnv('production', root, '');

function run(cmd, args) {
  const result = spawnSync(cmd, args, { stdio: 'inherit', cwd: root });
  if (result.error) throw result.error;
  if (result.status) process.exit(result.status);
}

function upload() {
  if (!env.VIDEO_REMOTE) {
    throw new Error('Set VIDEO_REMOTE in .env.local, e.g. VIDEO_REMOTE=sevalla:my-bucket');
  }
  for (const name of CLIPS) {
    const local = resolve(localDir, name);
    if (!existsSync(local)) {
      console.log(`Skipping ${name}: not in video/`);
      continue;
    }
    // copyto skips a clip the bucket already has unchanged.
    run('rclone', [
      'copyto',
      '--progress',
      '--s3-chunk-size',
      '64M',
      local,
      `${env.VIDEO_REMOTE}/${name}`,
    ]);
  }
}

async function download(name) {
  const url = `${env.VITE_VIDEO_BASE}${name}`;
  console.log(`No local ${name}; downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed: ${res.status} ${res.statusText}`);
  mkdirSync(localDir, { recursive: true });
  const local = resolve(localDir, name);
  const part = `${local}.part`; // renamed when complete, so a broken download isn't used
  await pipeline(Readable.fromWeb(res.body), createWriteStream(part));
  renameSync(part, local);
}

async function stage() {
  for (const name of CLIPS) {
    if (!existsSync(resolve(localDir, name))) await download(name);
  }
  run('npx', ['vite', 'build']);
  const targetDir = resolve(root, 'dist', 'video');
  mkdirSync(targetDir, { recursive: true });
  for (const name of CLIPS) {
    const [local, target] = [resolve(localDir, name), resolve(targetDir, name)];
    try {
      linkSync(local, target); // a hard link: instant, no second copy on disk
    } catch {
      copyFileSync(local, target);
    }
  }
  console.log('\nReady: dist/ plays offline (served below, or open dist/doomed.html from disk).');
  run('npx', ['vite', 'preview', '--open', '/doomed.html']);
}

const command = process.argv[2];
if (command === 'upload') upload();
else if (command === 'stage') await stage();
else console.log('Usage: node scripts/video.js upload|stage');
