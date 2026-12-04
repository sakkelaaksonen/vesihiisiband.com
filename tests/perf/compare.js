/*
  Performance comparison: the live site against a fresh local build.

    npm run perf

  Builds dist/, serves it on :5181 (vite preview) and loads both sites the
  same way in Chromium, with motion on and the auto-rotator off
  (?reduced=0&auto=0), the same emulated network (10 Mbit/s, 40 ms) and no
  cache. Per viewport (desktop 1280x720; phone 390x844 at 2x with a 4x CPU
  slowdown), interleaving the sites run by run:

    load   - first paint, largest paint, layout shifts (and what moved),
             long tasks, bytes and requests; a screen recording of the
             first 3 s, checked for flashes (a frame that differs from both
             neighbours while they agree) and big jumps between frames
    turn   - frame times and main-thread work while turning to each face
             (by hash, so some turns are two in a row)
    steady - the same while each face idles, 2 s each
    traced - once per site and viewport: where the time goes (style,
             paint, raster, GPU...) in one turn and while idling

  Prints medians over the runs; saves everything to tests/perf/out/
  (results.json, and the first run's recording frames, for a look).
  About 1.5 minutes with the defaults, headless.

  Env:
    PERF_LIVE    the live URL (default https://vesihiisiband.com/)
    PERF_RUNS    runs per site and viewport (default 1; 0: only the traces;
                 3 or more for medians that hold up)
    PERF_FACES   faces to turn to, in order (default 4,5: a plain face and
                 the heaviest, portrait; "all" for 4,6,3,2,5,1)
    PERF_WINDOW  1: a real browser window (GPU rendering) instead of
                 headless; it opens on screen for the whole run.
*/
import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const LIVE = process.env.PERF_LIVE ?? 'https://vesihiisiband.com/';
const RUNS = Number(process.env.PERF_RUNS ?? 1);
const HEADLESS = !(process.env.PERF_WINDOW && process.env.DISPLAY);
const PORT = 5181;
const OUT = new URL('./out/', import.meta.url).pathname;
const QUERY = '?reduced=0&auto=0';
const LOAD_MS = 3000;
const STEADY_MS = 2000;
// Visited in this order after loading on face 1.
const FACES_ENV = process.env.PERF_FACES ?? '4,5';
const FACES = FACES_ENV === 'all' ? [4, 6, 3, 2, 5, 1] : FACES_ENV.split(',').map(Number);

const SITES = { live: LIVE, local: `http://localhost:${PORT}/` };
const VIEWPORTS = {
  desktop: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, cpu: 1 },
  phone: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    cpu: 4,
  },
};
const NETWORK = {
  offline: false,
  latency: 40,
  downloadThroughput: 10e6 / 8,
  uploadThroughput: 5e6 / 8,
};

// --- In the page ---------------------------------------------------------

// Before any of the page's own code: observers for paints, shifts and long
// tasks, and a frame clock (every requestAnimationFrame time).
function instrument() {
  const p = { lcp: 0, lcpEl: '', shifts: [], longTasks: [], frames: [] };
  window.__perf = p;
  const desc = (n) => {
    if (!n) return '?';
    const cls = typeof n.className === 'string' ? n.className.trim().split(/\s+/)[0] : '';
    return n.nodeName.toLowerCase() + (cls ? `.${cls}` : '');
  };
  const watch = (type, fn) =>
    new PerformanceObserver((l) => l.getEntries().forEach(fn)).observe({ type, buffered: true });
  watch('largest-contentful-paint', (e) => {
    p.lcp = e.startTime;
    p.lcpEl = desc(e.element) + (e.url ? ` (${e.url.split('/').pop()})` : '');
  });
  watch('layout-shift', (e) => {
    if (!e.hadRecentInput)
      p.shifts.push({
        t: Math.round(e.startTime),
        v: e.value,
        moved: e.sources.map((s) => desc(s.node)).join(', '),
      });
  });
  watch('longtask', (e) =>
    p.longTasks.push({ t: Math.round(e.startTime), d: Math.round(e.duration) }),
  );
  const tick = (t) => {
    p.frames.push(t);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// Recording frames -> 32x32 grey grids (decoded by the browser).
async function greyGrids(datas) {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d', { willReadFrequently: true });
  const out = [];
  for (const d of datas) {
    const img = new Image();
    img.src = `data:image/jpeg;base64,${d}`;
    await img.decode();
    g.drawImage(img, 0, 0, 32, 32);
    const px = g.getImageData(0, 0, 32, 32).data;
    const grid = [];
    for (let i = 0; i < 1024; i++)
      grid.push(0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]);
    out.push(grid);
  }
  return out;
}

// --- Measuring -----------------------------------------------------------

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (xs) => {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : Number.NaN;
};

function frameStats(frames, from, to) {
  const ts = frames.filter((t) => t >= from && t <= to);
  const d = ts.slice(1).map((t, i) => t - ts[i]);
  if (d.length < 2) return null;
  const s = [...d].sort((a, b) => a - b);
  return {
    fps: d.length / ((ts.at(-1) - ts[0]) / 1000),
    p95: s[Math.floor(0.95 * (s.length - 1))],
    max: s.at(-1),
    janky: (100 * d.filter((x) => x > 25).length) / d.length, // % of frames > 25 ms
  };
}

async function metrics(cdp) {
  const { metrics: m } = await cdp.send('Performance.getMetrics');
  return { ...Object.fromEntries(m.map((x) => [x.name, x.value])), at: performance.now() };
}

// Main-thread work per second between two Performance.getMetrics readings.
function work(a, b) {
  const s = (b.at - a.at) / 1000;
  const per = (k, scale = 1) => ((b[k] - a[k]) * scale) / s;
  return {
    taskMs: per('TaskDuration', 1000),
    scriptMs: per('ScriptDuration', 1000),
    styleMs: per('RecalcStyleDuration', 1000),
    layoutMs: per('LayoutDuration', 1000),
    styles: per('RecalcStyleCount'),
    layouts: per('LayoutCount'),
  };
}

// Flashes and jumps in a recording, from consecutive frame differences.
function recordingEvents(grids, times) {
  const diff = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;
  const mean = (g) => g.reduce((a, b) => a + b, 0) / g.length;
  const flashes = [];
  const jumps = [];
  for (let i = 1; i < grids.length; i++) {
    const dPrev = diff(grids[i - 1], grids[i]);
    if (dPrev > 30) jumps.push({ t: times[i], frame: i, diff: Math.round(dPrev) });
    if (i + 1 < grids.length) {
      const dNext = diff(grids[i], grids[i + 1]);
      const dSkip = diff(grids[i - 1], grids[i + 1]);
      if (Math.min(dPrev, dNext) > 12 && dSkip < 0.5 * Math.min(dPrev, dNext)) {
        flashes.push({ t: times[i], frame: i, diff: Math.round(Math.min(dPrev, dNext)) });
      }
    }
  }
  const firstVisible = times[grids.findIndex((g) => mean(g) > 8)] ?? Number.NaN;
  return { frames: grids.length, firstVisible, flashes, jumps };
}

async function runOnce(browser, analysis, site, vpName, run) {
  const { cpu, ...vp } = VIEWPORTS[vpName];
  const context = await browser.newContext({ ...vp, reducedMotion: 'no-preference' });
  await context.addInitScript(instrument);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', NETWORK);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  await cdp.send('Performance.enable');
  let bytes = 0;
  let requests = 0;
  cdp.on('Network.requestWillBeSent', () => requests++);
  cdp.on('Network.loadingFinished', (e) => {
    bytes += e.encodedDataLength;
  });

  // Load, recorded. From a black page (the site's own background), so the
  // browser's white blank page isn't counted as a flash.
  await page.setContent('<html style="background:#000"></html>');
  const shots = [];
  cdp.on('Page.screencastFrame', (f) => {
    shots.push({ t: f.metadata.timestamp, data: f.data });
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 70,
    maxWidth: 640,
    maxHeight: 640,
  });
  const start = Date.now() / 1000;
  await page.goto(`${SITES[site]}${QUERY}#1`);
  await wait(LOAD_MS);
  await cdp.send('Page.stopScreencast');
  const loadPerf = await page.evaluate(() => ({
    ...window.__perf,
    frames: undefined,
    fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? Number.NaN,
  }));
  const intro = frameStats(await page.evaluate(() => window.__perf.frames), 0, 2500);
  const times = shots.map((s) => Math.round((s.t - start) * 1000));
  const grids = await analysis.evaluate(
    greyGrids,
    shots.map((s) => s.data),
  );
  const recording = recordingEvents(grids, times);
  if (run === 0) {
    const dir = `${OUT}${site}-${vpName}/`;
    mkdirSync(dir, { recursive: true });
    shots.forEach((s, i) => {
      writeFileSync(
        `${dir}${String(i).padStart(3, '0')}-${times[i]}ms.jpg`,
        Buffer.from(s.data, 'base64'),
      );
    });
  }
  const load = {
    fcp: loadPerf.fcp,
    lcp: loadPerf.lcp,
    lcpEl: loadPerf.lcpEl,
    cls: loadPerf.shifts.reduce((a, s) => a + s.v, 0),
    shifts: loadPerf.shifts,
    longTaskMs: loadPerf.longTasks.reduce((a, t) => a + t.d, 0),
    longTasks: loadPerf.longTasks,
    kb: bytes / 1024,
    requests,
    intro,
    ...recording,
  };

  // Turning to each face, then idling on it.
  const faces = {};
  for (const n of FACES) {
    const a = await metrics(cdp);
    const t0 = await page.evaluate((face) => {
      location.hash = `#${face}`;
      return performance.now();
    }, n);
    await wait(1500);
    const b = await metrics(cdp);
    await wait(1000);
    const c = await metrics(cdp);
    const s0 = await page.evaluate(() => performance.now());
    await wait(STEADY_MS);
    const d = await metrics(cdp);
    const s1 = await page.evaluate(() => performance.now());
    const frames = await page.evaluate(() => window.__perf.frames);
    faces[n] = {
      turn: { ...frameStats(frames, t0, t0 + 1500), ...work(a, b) },
      steady: { ...frameStats(frames, s0, s1), ...work(c, d) },
    };
  }
  const late = await page.evaluate(() => window.__perf.shifts);
  await context.close();
  return { load, faces, shiftsAfterLoad: late.length - load.shifts.length };
}

// Where the time goes: a trace of one turn (1 -> 4) and of 3 s idling on
// face 4, summed by event, in ms per second. Renderer threads of the page
// and the GPU process; nested events overlap (RunTask holds the rest).
const TRACED = new Set([
  'RunTask',
  'FunctionCall',
  'FireAnimationFrame',
  'UpdateLayoutTree',
  'Layout',
  'PrePaint',
  'Paint',
  'Layerize',
  'Commit',
  'RasterTask',
  'ImageDecodeTask',
  'Decode Image',
]);

async function trace(cdp, ms, action) {
  const events = [];
  const collect = (e) => events.push(...e.value);
  cdp.on('Tracing.dataCollected', collect);
  await cdp.send('Tracing.start', {
    categories: 'devtools.timeline,disabled-by-default-devtools.timeline,toplevel,cc,gpu',
    transferMode: 'ReportEvents',
  });
  await action?.();
  await wait(ms);
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r));
  await cdp.send('Tracing.end');
  await done;
  cdp.off('Tracing.dataCollected', collect);

  const threads = new Map();
  for (const e of events) {
    if (e.ph === 'M' && e.name === 'thread_name') threads.set(`${e.pid}:${e.tid}`, e.args.name);
  }
  const started = events.find((e) => e.name === 'TracingStartedInBrowser');
  const renderer = started?.args?.data?.frames?.find((f) => !f.parent)?.processId;
  const sums = {};
  for (const e of events) {
    if (e.ph !== 'X' || !TRACED.has(e.name)) continue;
    const thread = (threads.get(`${e.pid}:${e.tid}`) ?? '?').replace(/\d+$/, '');
    const gpu = /^(CrGpuMain|VizCompositorThread)/.test(thread);
    if (!gpu && e.pid !== renderer) continue;
    const key = `${thread} ${e.name}`;
    sums[key] = (sums[key] ?? 0) + (e.dur ?? 0) / 1000 / (ms / 1000);
    const restyled =
      e.name === 'UpdateLayoutTree' && (e.args?.elementCount ?? e.args?.data?.elementCount);
    if (restyled)
      sums['elements restyled /s'] = (sums['elements restyled /s'] ?? 0) + restyled / (ms / 1000);
  }
  return sums;
}

async function profile(browser, site, vpName) {
  const { cpu, ...vp } = VIEWPORTS[vpName];
  const context = await browser.newContext({ ...vp, reducedMotion: 'no-preference' });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  await page.goto(`${SITES[site]}${QUERY}#1`);
  await wait(LOAD_MS);
  const turn = await trace(cdp, 1500, () =>
    page.evaluate(() => {
      location.hash = '#4';
    }),
  );
  await wait(1000);
  const steady = await trace(cdp, STEADY_MS);
  await context.close();
  return { turn, steady };
}

// --- Report --------------------------------------------------------------

function profileTable(title, live, local) {
  const keys = [...new Set([...Object.keys(live), ...Object.keys(local)])]
    .filter((k) => (live[k] ?? 0) + (local[k] ?? 0) >= 1)
    .sort((a, b) => (local[b] ?? 0) + (live[b] ?? 0) - (local[a] ?? 0) - (live[a] ?? 0));
  table(
    title,
    keys.map((k) => [k, live[k] ?? 0, local[k] ?? 0, 1]),
  );
}

function table(title, rows) {
  console.log(`\n${title}`);
  const w = Math.max(...rows.map((r) => r[0].length));
  console.log(`  ${''.padEnd(w)}  ${'live'.padStart(9)} ${'local'.padStart(9)}   change`);
  for (const [name, live, local, digits = 0] of rows) {
    const f = (x) => (Number.isFinite(x) ? x.toFixed(digits) : '-').padStart(9);
    const pct =
      live && Number.isFinite(local / live)
        ? `${local >= live ? '+' : ''}${(100 * (local / live - 1)).toFixed(0)}%`
        : '';
    console.log(`  ${name.padEnd(w)}  ${f(live)} ${f(local)}   ${pct}`);
  }
}

function report(results) {
  const pick = (site, vp, fn) => median(results[site][vp].map(fn));
  for (const vp of Object.keys(VIEWPORTS)) {
    const row = (name, fn, digits) => [name, pick('live', vp, fn), pick('local', vp, fn), digits];
    table(`== ${vp}: load (median of ${RUNS}) ==`, [
      row('first paint ms', (r) => r.load.fcp),
      row('largest paint ms', (r) => r.load.lcp),
      row('first visible frame ms', (r) => r.load.firstVisible),
      row('layout shift (CLS)', (r) => r.load.cls, 3),
      row('long tasks ms', (r) => r.load.longTaskMs),
      row('transferred KB', (r) => r.load.kb),
      row('requests', (r) => r.load.requests),
      row('intro fps', (r) => r.load.intro?.fps, 1),
      row('intro p95 frame ms', (r) => r.load.intro?.p95, 1),
      row('intro janky %', (r) => r.load.intro?.janky, 1),
      row('recording flashes', (r) => r.load.flashes.length),
      row('recording jumps', (r) => r.load.jumps.length),
      row('shifts after load', (r) => r.shiftsAfterLoad),
    ]);
    for (const site of ['live', 'local']) {
      const r = results[site][vp][0].load;
      console.log(`  ${site}: largest paint = ${r.lcpEl}`);
      for (const s of r.shifts)
        console.log(`  ${site}: shift ${s.v.toFixed(3)} at ${s.t} ms: ${s.moved}`);
      for (const e of r.flashes)
        console.log(`  ${site}: flash at ${e.t} ms (frame ${e.frame}, diff ${e.diff})`);
      for (const e of r.jumps)
        console.log(`  ${site}: jump at ${e.t} ms (frame ${e.frame}, diff ${e.diff})`);
    }
    for (const phase of ['turn', 'steady']) {
      const rows = [];
      for (const n of FACES) {
        const f = (k) => (r) => r.faces[n][phase][k];
        rows.push(
          row(`face ${n} fps`, f('fps'), 1),
          row(`face ${n} p95 frame ms`, f('p95'), 1),
          row(`face ${n} janky %`, f('janky'), 1),
          row(`face ${n} main thread ms/s`, f('taskMs'), 1),
          row(`face ${n} script ms/s`, f('scriptMs'), 1),
          row(`face ${n} style recalcs/s`, f('styles'), 1),
          row(`face ${n} layouts/s`, f('layouts'), 1),
        );
      }
      table(`== ${vp}: ${phase} ==`, rows);
    }
  }
}

// --- Main ----------------------------------------------------------------

async function serve() {
  execSync('npx vite build', { stdio: 'inherit' });
  const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
    stdio: 'ignore',
    detached: true,
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(SITES.local)).ok) return server;
    } catch {}
    await wait(100);
  }
  throw new Error('vite preview did not start');
}

const server = await serve();
try {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const systemChromium = existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined;
  const browser = await chromium.launch({
    headless: HEADLESS,
    executablePath: process.env.CHROMIUM ?? systemChromium,
    // A covered window would otherwise slow its frames.
    args: ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'],
  });
  const analysis = await browser.newPage();
  console.log(`Chromium ${browser.version()}, ${HEADLESS ? 'headless' : 'window'}; ${RUNS} runs`);
  const results = { live: {}, local: {} };
  for (let run = 0; run < RUNS; run++) {
    for (const vp of Object.keys(VIEWPORTS)) {
      for (const site of Object.keys(SITES)) {
        process.stdout.write(`run ${run + 1}/${RUNS} ${vp} ${site}...\n`);
        results[site][vp] ??= [];
        results[site][vp].push(await runOnce(browser, analysis, site, vp, run));
      }
    }
  }
  const profiles = {};
  for (const vp of Object.keys(VIEWPORTS)) {
    for (const site of Object.keys(SITES)) {
      process.stdout.write(`trace ${vp} ${site}...\n`);
      profiles[`${site}-${vp}`] = await profile(browser, site, vp);
    }
  }
  await browser.close();
  writeFileSync(`${OUT}results.json`, JSON.stringify({ results, profiles }, null, 2));
  if (RUNS) report(results);
  for (const vp of Object.keys(VIEWPORTS)) {
    for (const phase of ['turn', 'steady']) {
      profileTable(
        `== ${vp}: ${phase}, traced, ms per second ==`,
        profiles[`live-${vp}`][phase],
        profiles[`local-${vp}`][phase],
      );
    }
  }
} finally {
  process.kill(-server.pid);
}
