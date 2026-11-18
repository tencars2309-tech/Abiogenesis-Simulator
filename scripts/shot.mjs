#!/usr/bin/env node
// Screenshot and frame-timing harness (WP-04). No npm dependencies.
//
// Launches headless Chrome (or Edge as a fallback), drives it over the Chrome
// DevTools Protocol using Node's built-in global WebSocket, and captures PNGs
// of the wallpaper at fixed times after page load, at one or more viewport
// sizes (device scale factor 1). Optionally measures requestAnimationFrame
// intervals for N seconds per size and writes timing.json.
//
// Usage:
//   node scripts/shot.mjs [options]
//
// Options:
//   --url <url>        page to load
//                      (default http://127.0.0.1:5180/?wallpaper=true&environment=classic&hud=false;
//                      file:///.../dist-wallpaper/index.html works too and skips the server check)
//   --sizes <list>     comma-separated WxH list (default 1920x1080,2560x1440)
//   --at <list>        seconds after the load event to capture, e.g. 5,30 or 5s,30s (default 5,30)
//   --out <dir>        output directory (default runs/shots/<timestamp>)
//   --timing <sec>     after the captures, record rAF frame intervals for <sec> seconds
//                      per size and write timing.json
//   --chrome <path>    browser executable to use instead of auto-detection
//   --help             show this help
//
// Outputs: <out>/<W>x<H>-<t>s.png for every size/time, plus <out>/timing.json in timing mode.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_URL = 'http://127.0.0.1:5180/?wallpaper=true&environment=classic&hud=false';

// ---------------------------------------------------------------- arguments

function usage() {
  const lines = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split(/\r?\n/).slice(1);
  const header = [];
  for (const line of lines) {
    if (!line.startsWith('//')) break;
    header.push(line.replace(/^\/\/ ?/, ''));
  }
  console.log(header.join('\n'));
}

function parseArgs(argv) {
  const opts = {
    url: DEFAULT_URL,
    sizes: '1920x1080,2560x1440',
    at: '5,30',
    out: null,
    timing: 0,
    chrome: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      usage();
      process.exit(0);
    }
    const m = /^--([a-z]+)(?:=(.*))?$/.exec(arg);
    if (!m || !(m[1] in opts)) throw new Error(`Unknown argument: ${arg}`);
    const value = m[2] ?? argv[++i];
    if (value === undefined) throw new Error(`Missing value for --${m[1]}`);
    opts[m[1]] = value;
  }

  const sizes = String(opts.sizes).split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    const sm = /^(\d+)x(\d+)$/i.exec(s);
    if (!sm) throw new Error(`Bad size "${s}" (expected WxH)`);
    return { width: Number(sm[1]), height: Number(sm[2]) };
  });
  const at = String(opts.at).split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    const n = Number(s.replace(/s$/i, ''));
    if (!Number.isFinite(n) || n < 0) throw new Error(`Bad time "${s}"`);
    return n;
  }).sort((a, b) => a - b);
  const timing = Number(opts.timing);
  if (!Number.isFinite(timing) || timing < 0) throw new Error(`Bad --timing "${opts.timing}"`);
  if (!sizes.length) throw new Error('No sizes given');
  if (!at.length && !timing) throw new Error('Nothing to do: no --at times and no --timing');

  const stamp = new Date().toISOString().replace(/\.\d+Z$/, '').replace(/:/g, '-');
  const out = path.resolve(opts.out ?? path.join(repoRoot, 'runs', 'shots', stamp));
  return { url: opts.url, sizes, at, timing, out, chrome: opts.chrome };
}

// ---------------------------------------------------------------- browser discovery

function findBrowser(override) {
  if (override) {
    if (!fs.existsSync(override)) throw new Error(`--chrome path not found: ${override}`);
    return override;
  }
  const env = process.env;
  const candidates = [];
  if (process.platform === 'win32') {
    const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
    for (const r of roots) candidates.push(path.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    for (const r of roots) candidates.push(path.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    );
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium',
      '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge');
  }
  if (env.CHROME_PATH) candidates.unshift(env.CHROME_PATH);
  const found = candidates.find((c) => fs.existsSync(c));
  if (!found) throw new Error(`No Chrome/Edge found. Tried:\n  ${candidates.join('\n  ')}\nUse --chrome <path>.`);
  return found;
}

// ---------------------------------------------------------------- CDP client

class Cdp {
  constructor(wsUrl) {
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Set();
    this.ws = new WebSocket(wsUrl);
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('error', (e) => reject(new Error(`CDP websocket error: ${e.message ?? e.type}`)), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'));
      if (msg.id !== undefined) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`));
        else p.resolve(msg.result);
      } else {
        for (const fn of this.listeners) fn(msg);
      }
    });
    this.ws.addEventListener('close', () => {
      for (const p of this.pending.values()) p.reject(new Error(`CDP connection closed during ${p.method}`));
      this.pending.clear();
    });
  }

  send(method, params = {}, sessionId) {
    const id = this.nextId++;
    const msg = { id, method, params };
    if (sessionId) msg.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify(msg));
    });
  }

  waitFor(method, sessionId, timeoutMs = 60000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.listeners.delete(fn);
        reject(new Error(`Timed out waiting for ${method}`));
      }, timeoutMs);
      const fn = (msg) => {
        if (msg.method === method && (!sessionId || msg.sessionId === sessionId)) {
          clearTimeout(timer);
          this.listeners.delete(fn);
          resolve(msg.params);
        }
      };
      this.listeners.add(fn);
    });
  }

  on(fn) {
    this.listeners.add(fn);
  }

  close() {
    try { this.ws.close(); } catch { /* ignore */ }
  }
}

// ---------------------------------------------------------------- browser lifecycle

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launchBrowser(exe, maxW, maxH) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wallpaper-shot-'));
  const args = [
    '--headless=new',
    '--remote-debugging-port=0', // Chrome picks a free port and writes it to DevToolsActivePort
    `--user-data-dir=${profile}`,
    `--window-size=${maxW},${maxH}`,
    '--force-device-scale-factor=1',
    '--hide-scrollbars',
    '--mute-audio',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-sync',
    '--disable-gpu-sandbox',
    '--disable-background-networking',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--disable-features=CalculateNativeWinOcclusion,Translate',
    '--autoplay-policy=no-user-gesture-required',
    'about:blank',
  ];
  const child = spawn(exe, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
  const browser = { child, profile, exe, cdp: null, exited: false };
  child.on('exit', () => { browser.exited = true; });

  const portFile = path.join(profile, 'DevToolsActivePort');
  const deadline = Date.now() + 30000;
  let wsUrl = null;
  while (Date.now() < deadline) {
    if (browser.exited) throw new Error(`Browser exited during startup:\n${stderr}`);
    try {
      const [port, wsPath] = fs.readFileSync(portFile, 'utf8').split(/\r?\n/);
      if (port && wsPath) { wsUrl = `ws://127.0.0.1:${port}${wsPath}`; break; }
    } catch { /* not written yet */ }
    await sleep(100);
  }
  if (!wsUrl) throw new Error(`Browser did not expose a DevTools port within 30 s:\n${stderr}`);
  browser.cdp = new Cdp(wsUrl);
  await browser.cdp.ready;
  return browser;
}

async function closeBrowser(browser) {
  if (!browser) return;
  if (browser.cdp) {
    try { await Promise.race([browser.cdp.send('Browser.close'), sleep(3000)]); } catch { /* ignore */ }
    browser.cdp.close();
  }
  for (let i = 0; i < 30 && !browser.exited; i++) await sleep(100);
  if (!browser.exited) {
    try { browser.child.kill(); } catch { /* ignore */ }
    if (process.platform === 'win32' && browser.child.pid) {
      // Kill the whole process tree (GPU/renderer helpers) if the browser hung.
      try { spawn('taskkill', ['/pid', String(browser.child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* ignore */ }
    }
    for (let i = 0; i < 30 && !browser.exited; i++) await sleep(100);
  }
  // Helper processes can hold profile files open briefly on Windows; retry.
  for (let i = 0; i < 20; i++) {
    try { fs.rmSync(browser.profile, { recursive: true, force: true }); break; } catch { await sleep(250); }
  }
}

// ---------------------------------------------------------------- page work

async function openPage(cdp, width, height) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const s = (method, params) => cdp.send(method, params, sessionId);
  await s('Page.enable');
  await s('Runtime.enable');
  await s('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await s('Emulation.setFocusEmulationEnabled', { enabled: true });
  await s('Page.bringToFront');
  try { await s('Page.setWebLifecycleState', { state: 'active' }); } catch { /* older browsers */ }

  const errors = [];
  const page = { targetId, sessionId, s, errors, navigations: 0, get reloads() { return Math.max(0, this.navigations - 1); } };
  cdp.on((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Page.frameNavigated' && !msg.params.frame.parentId && msg.params.frame.url !== 'about:blank') {
      page.navigations++;
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      errors.push(d.exception?.description ?? d.text);
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    }
  });
  return page;
}

async function evaluate(s, expression) {
  const r = await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`Page evaluation failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
  return r.result.value;
}

// Injected into the page: records rAF intervals for `seconds`, resolves with stats.
const timingScript = (seconds) => `new Promise((resolve) => {
  const deltas = [];
  let last = 0;
  const start = performance.now();
  const end = start + ${seconds * 1000};
  function tick(now) {
    if (last) deltas.push(now - last);
    last = now;
    if (now < end) requestAnimationFrame(tick);
    else finish(now);
  }
  function finish(now) {
    const sorted = deltas.slice().sort((a, b) => a - b);
    const q = (p) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : null;
    const mem = performance.memory;
    let gl = null;
    try {
      const c = document.createElement('canvas').getContext('webgl');
      const ext = c && c.getExtension('WEBGL_debug_renderer_info');
      gl = ext ? c.getParameter(ext.UNMASKED_RENDERER_WEBGL) : (c ? c.getParameter(c.RENDERER) : null);
    } catch {}
    resolve({
      frames: deltas.length,
      elapsedMs: now - start,
      p50Ms: q(0.5),
      p95Ms: q(0.95),
      p99Ms: q(0.99),
      maxMs: sorted.length ? sorted[sorted.length - 1] : null,
      meanMs: deltas.length ? deltas.reduce((a, b) => a + b, 0) / deltas.length : null,
      fps: deltas.length ? deltas.length / ((now - start) / 1000) : 0,
      usedJSHeapSize: mem ? mem.usedJSHeapSize : null,
      totalJSHeapSize: mem ? mem.totalJSHeapSize : null,
      viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
      visibility: document.visibilityState,
      webglRenderer: gl,
    });
  }
  requestAnimationFrame(tick);
})`;

async function runSize(cdp, opts, size, outputs, timings) {
  const { width, height } = size;
  const label = `${width}x${height}`;
  const page = await openPage(cdp, width, height);
  try {
    const loaded = cdp.waitFor('Page.loadEventFired', page.sessionId, 60000);
    const nav = await page.s('Page.navigate', { url: opts.url });
    if (nav.errorText) throw new Error(`Navigation to ${opts.url} failed: ${nav.errorText}`);
    await loaded;
    const t0 = Date.now();
    console.log(`[${label}] loaded ${opts.url}`);

    for (const t of opts.at) {
      const wait = t0 + t * 1000 - Date.now();
      if (wait > 0) await sleep(wait);
      const { data } = await page.s('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
      const file = path.join(opts.out, `${label}-${t}s.png`);
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      outputs.push(file);
      console.log(`[${label}] t=${t}s -> ${file}`);
    }

    if (opts.timing > 0) {
      let stats = null;
      for (let attempt = 1; !stats; attempt++) {
        console.log(`[${label}] timing rAF for ${opts.timing}s...`);
        try {
          stats = await evaluate(page.s, timingScript(opts.timing));
        } catch (err) {
          // A dev-server (HMR) reload destroys the execution context; wait for the reload and retry.
          if (attempt >= 3 || !/navigated|closed|context/i.test(err.message)) throw err;
          console.warn(`[${label}] page reloaded during timing; retrying after load`);
          await cdp.waitFor('Page.loadEventFired', page.sessionId, 60000).catch(() => {});
          await sleep(2000);
        }
      }
      stats.size = label;
      stats.pageReloads = page.reloads;
      stats.startedAfterLoadS = null;
      timings.push(stats);
      const f = (x) => (x == null ? 'n/a' : x.toFixed(2));
      const heap = stats.usedJSHeapSize == null ? 'n/a' : `${(stats.usedJSHeapSize / 1048576).toFixed(1)} MB`;
      console.log(`[${label}] frames=${stats.frames} fps=${f(stats.fps)} p50=${f(stats.p50Ms)}ms p95=${f(stats.p95Ms)}ms max=${f(stats.maxMs)}ms heap=${heap}`);
    }

    if (page.reloads > 0) {
      console.warn(`[${label}] WARNING: page reloaded ${page.reloads} time(s) after the first load (dev-server HMR?); times are not relative to a single fresh load`);
    }
    if (page.errors.length) {
      console.warn(`[${label}] ${page.errors.length} page error(s); first: ${String(page.errors[0]).split('\n')[0]}`);
    }
  } finally {
    try { await cdp.send('Target.closeTarget', { targetId: page.targetId }); } catch { /* ignore */ }
  }
}

// ---------------------------------------------------------------- main

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const exe = findBrowser(opts.chrome);

  // Fail fast with a clear message if the page is not being served (or, for a
  // file:// URL such as the dist-wallpaper build, does not exist).
  if (opts.url.startsWith('file:')) {
    const file = fileURLToPath(opts.url.replace(/[?#].*$/, ''));
    if (!fs.existsSync(file)) throw new Error(`File not found: ${file}. Run npm run build:wallpaper first?`);
  } else {
    try {
      const res = await fetch(opts.url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      throw new Error(`Cannot reach ${opts.url} (${err.message}). Is the dev server running (npm run dev)?`);
    }
  }

  fs.mkdirSync(opts.out, { recursive: true });
  const maxW = Math.max(...opts.sizes.map((s) => s.width));
  const maxH = Math.max(...opts.sizes.map((s) => s.height));
  console.log(`Browser: ${exe}`);

  let browser = null;
  const cleanup = async () => { const b = browser; browser = null; await closeBrowser(b); };
  const onSignal = () => { cleanup().finally(() => process.exit(130)); };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  const outputs = [];
  const timings = [];
  try {
    browser = await launchBrowser(exe, maxW, maxH);
    const version = await browser.cdp.send('Browser.getVersion');
    for (const size of opts.sizes) await runSize(browser.cdp, opts, size, outputs, timings);

    if (opts.timing > 0) {
      for (const t of timings) t.startedAfterLoadS = opts.at.length ? opts.at[opts.at.length - 1] : 0;
      const file = path.join(opts.out, 'timing.json');
      fs.writeFileSync(file, JSON.stringify({
        url: opts.url,
        browser: version.product,
        executable: exe,
        headless: true,
        seconds: opts.timing,
        capturedAt: new Date().toISOString(),
        results: timings,
      }, null, 2) + '\n');
      outputs.push(file);
    }
  } finally {
    await cleanup();
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  }

  console.log('\nOutputs:');
  for (const f of outputs) console.log(`  ${f}`);
}

main().catch((err) => {
  console.error(`shot.mjs: ${err.message}`);
  process.exit(1);
});
