const DEFAULT_ENDPOINT = "http://127.0.0.1:8792";
const DEFAULT_DEBUG_PORT = 9222;

const { options, args } = parseArgs(process.argv.slice(2));
const durationMs = parseDurationMs(args[0] ?? "60");
const fps = Math.max(1, Math.min(60, Math.round(parseNumber(args[1] ?? "30", "fps"))));
const endpoint = normalizeEndpoint(options.endpoint ?? process.env.LIVE_CONTROL_ENDPOINT ?? DEFAULT_ENDPOINT);
const debugPort = Math.floor(parseNumber(options.port ?? process.env.CHROME_DEBUG_PORT ?? String(DEFAULT_DEBUG_PORT), "debug port"));
const targetText = (options.target ?? "Abiogenesis").toLowerCase();
const mode = normalizeMode(options.mode ?? "video");
const bitrate = Math.floor(parseNumber(options.bitrate ?? "8000000", "bitrate"));
const maxReplayBytes = Math.floor(
  Math.max(
    1_000_000,
    Math.min(
      350_000_000,
      parseNumber(options["max-replay-bytes"] ?? options.maxReplayBytes ?? process.env.LIVE_REPLAY_MAX_BYTES ?? "48000000", "replay byte cap")
    )
  )
);

const target = await findChromeTarget(debugPort, targetText);
if (!target?.webSocketDebuggerUrl) {
  throw new Error(`Could not find an Abiogenesis Chrome tab on http://127.0.0.1:${debugPort}/json.`);
}

console.info(`[Abiogenesis replay] recording ${Math.round(durationMs / 1000)}s at up to ${fps}fps from ${target.title || target.url} (${mode})`);

const cdp = await connectCdp(target.webSocketDebuggerUrl);
try {
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable").catch(() => undefined);
  await cdp.send("Page.bringToFront").catch(() => undefined);

  if (mode === "video") {
    await recordVideoClip(cdp, {
      durationMs,
      fps,
      endpoint,
      bitrate,
      mimeType: options.mime ?? options.type ?? ""
    });
  } else {
    await recordFrameReplay(cdp, { durationMs, fps, endpoint, format: options.format ?? "jpeg", maxReplayBytes });
  }
} finally {
  cdp.close();
}

async function recordFrameReplay(cdp, { durationMs, fps, endpoint, format: initialFormat, maxReplayBytes }) {
  const startedAt = performance.now();
  const intervalMs = 1000 / fps;
  const frames = [];
  let format = initialFormat;
  let nextFrameAt = startedAt;
  let bufferedBytes = 0;

  while (performance.now() - startedAt < durationMs) {
    const now = performance.now();
    if (now < nextFrameAt) {
      await sleep(Math.max(0, nextFrameAt - now));
      continue;
    }

    const captured = await captureFrame(cdp, format);
    format = captured.format;
    const capturedBytes = Buffer.byteLength(captured.src);
    if (frames.length > 0 && bufferedBytes + capturedBytes > maxReplayBytes) {
      console.warn(`[Abiogenesis replay] frame replay reached its ${maxReplayBytes}-byte memory cap; uploading the captured prefix.`);
      break;
    }
    frames.push({ at: Math.max(0, Math.round(performance.now() - startedAt)), src: captured.src });
    bufferedBytes += capturedBytes;
    nextFrameAt += intervalMs;
  }

  const html = createReplayHtml({
    title: `Abiogenesis replay ${new Date().toLocaleString()}`,
    durationMs: Math.max(durationMs, frames.at(-1)?.at ?? 0),
    fps,
    frames
  });
  const recordingId = Date.now();
  const response = await fetch(`${endpoint}/api/live/clip`, {
    method: "POST",
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "X-Abiogenesis-Recording-Id": String(recordingId),
      "X-Abiogenesis-Duration-Ms": String(durationMs)
    },
    body: html
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Bridge rejected replay upload: HTTP ${response.status} ${text}`);
  }

  const payload = await response.json();
  console.info(
    `[Abiogenesis replay] uploaded ${frames.length} frames, ${Buffer.byteLength(html)} bytes. Latest clip: ${endpoint}/api/live/clip`
  );
  console.info(JSON.stringify(payload.clip ?? payload, null, 2));
}

async function recordVideoClip(cdp, config) {
  const expression = `(${recordCanvasVideoInPage.toString()})(${JSON.stringify(config)})`;
  const result = await cdp.send(
    "Runtime.evaluate",
    {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true
    },
    config.durationMs + 60_000
  );
  if (result.exceptionDetails) {
    const message = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? "Page recording failed.";
    throw new Error(message);
  }
  const value = result.result?.value;
  if (!value?.ok) throw new Error(value?.error ?? "Page recording did not return a clip.");
  console.info(
    `[Abiogenesis replay] uploaded ${value.mimeType}, ${value.bytes} bytes. Latest clip: ${config.endpoint}/api/live/clip`
  );
  console.info(JSON.stringify(value.clip ?? value, null, 2));
}

async function recordCanvasVideoInPage(config) {
  const canvas = document.querySelector("#world") || document.querySelector("canvas");
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Could not find the Abiogenesis canvas.");
  if (typeof canvas.captureStream !== "function") throw new Error("This browser cannot record canvas streams.");
  if (typeof MediaRecorder === "undefined") throw new Error("This browser does not support MediaRecorder.");

  const candidates = [];
  if (config.mimeType) candidates.push(config.mimeType);
  candidates.push(
    "video/webm;codecs=vp8",
    "video/webm;codecs=vp9",
    "video/webm",
    "video/mp4;codecs=avc1.42E01E",
    "video/mp4"
  );
  const mimeType =
    candidates.find((candidate) => !candidate || typeof MediaRecorder.isTypeSupported !== "function" || MediaRecorder.isTypeSupported(candidate)) ?? "";

  const stream = canvas.captureStream(config.fps);
  try {
    const chunks = [];
    const recorderOptions = {};
    if (mimeType) recorderOptions.mimeType = mimeType;
    if (Number.isFinite(config.bitrate) && config.bitrate > 0) recorderOptions.videoBitsPerSecond = config.bitrate;
    const recorder = new MediaRecorder(stream, recorderOptions);

    const stopped = new Promise((resolve, reject) => {
      recorder.addEventListener("dataavailable", (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      });
      recorder.addEventListener("stop", resolve, { once: true });
      recorder.addEventListener("error", () => reject(new Error("MediaRecorder failed.")), { once: true });
    });

    recorder.start(1000);
    await new Promise((resolve) => setTimeout(resolve, config.durationMs));
    if (recorder.state !== "inactive") recorder.stop();
    await stopped;

    const clip = new Blob(chunks, { type: recorder.mimeType || mimeType || "video/webm" });
    if (clip.size <= 0) throw new Error("Recorder produced an empty clip.");
    const response = await fetch(`${config.endpoint}/api/live/clip`, {
      method: "POST",
      headers: {
        "Content-Type": clip.type || "video/webm",
        "X-Abiogenesis-Recording-Id": String(Date.now()),
        "X-Abiogenesis-Duration-Ms": String(config.durationMs)
      },
      body: clip
    });
    const payloadText = await response.text();
    let payload;
    try {
      payload = JSON.parse(payloadText);
    } catch {
      payload = { raw: payloadText };
    }
    if (!response.ok) throw new Error(`Bridge rejected recording: HTTP ${response.status} ${payloadText}`);
    return { ok: true, mimeType: clip.type || "video/webm", bytes: clip.size, clip: payload.clip ?? payload };
  } finally {
    for (const track of stream.getTracks()) track.stop();
  }
}

async function captureFrame(cdp, preferredFormat) {
  const formats = preferredFormat === "jpeg" ? ["jpeg", "webp"] : ["webp", "jpeg"];
  let lastError;
  for (const format of formats) {
    try {
      const result = await cdp.send("Page.captureScreenshot", {
        format,
        quality: format === "jpeg" || format === "webp" ? 74 : undefined,
        fromSurface: true,
        captureBeyondViewport: false
      });
      return { format, src: `data:image/${format};base64,${result.data}` };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

async function findChromeTarget(port, targetTextValue) {
  const response = await fetch(`http://127.0.0.1:${port}/json`);
  if (!response.ok) throw new Error(`Chrome debug target list failed: HTTP ${response.status}`);
  const targets = await response.json();
  return targets.find((target) => {
    if (target.type !== "page" || !target.webSocketDebuggerUrl) return false;
    const title = String(target.title ?? "").toLowerCase();
    const url = String(target.url ?? "").toLowerCase();
    return title.includes(targetTextValue) || url.includes(targetTextValue.toLowerCase()) || url.includes("127.0.0.1:5173");
  });
}

async function connectCdp(webSocketDebuggerUrl) {
  const socket = new WebSocket(webSocketDebuggerUrl);
  const callbacks = new Map();
  let nextId = 1;

  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });

  socket.addEventListener("message", (event) => {
    const text = typeof event.data === "string" ? event.data : Buffer.from(event.data).toString("utf8");
    const message = JSON.parse(text);
    if (!message.id || !callbacks.has(message.id)) return;
      const { resolve, reject, timeout } = callbacks.get(message.id);
      clearTimeout(timeout);
      callbacks.delete(message.id);
    if (message.error) reject(new Error(`${message.error.message ?? "CDP error"} ${message.error.data ?? ""}`.trim()));
    else resolve(message.result ?? {});
  });

  return {
    send(method, params = {}, timeoutMs = 15_000) {
      const id = nextId;
      nextId += 1;
      socket.send(JSON.stringify({ id, method, params }));
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          if (!callbacks.has(id)) return;
          callbacks.delete(id);
          reject(new Error(`Timed out waiting for ${method}.`));
        }, timeoutMs);
        callbacks.set(id, { resolve, reject, timeout });
      });
    },
    close() {
      socket.close();
    }
  };
}

function createReplayHtml(replay) {
  const payload = JSON.stringify(replay).replace(/<\//g, "<\\/");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${escapeHtml(replay.title)}</title>
<style>
html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#02070a;color:#dffff7;font-family:system-ui,-apple-system,Segoe UI,sans-serif}
#frame{position:fixed;inset:0;width:100vw;height:100vh;object-fit:cover;background:#02070a}
#hud{position:fixed;left:10px;bottom:10px;display:flex;gap:8px;align-items:center;padding:6px 8px;border:1px solid rgba(190,255,240,.18);border-radius:7px;background:rgba(0,8,12,.36);font:11px/1.2 ui-monospace,SFMono-Regular,Consolas,monospace;color:rgba(225,255,248,.72)}
button{border:1px solid rgba(190,255,240,.22);border-radius:6px;background:rgba(255,255,255,.08);color:#eafff9}
@media (orientation:portrait){#frame{width:100vh;height:100vw;transform:rotate(90deg) translateY(-100%);transform-origin:top left}#hud{transform:rotate(90deg);transform-origin:left bottom;left:8px;bottom:calc(100vh - 10px)}}
</style>
</head>
<body>
<img id="frame" alt="Abiogenesis replay frame">
<div id="hud"><button id="toggle" type="button">pause</button><span id="status"></span></div>
<script>
const replay=${payload};
const img=document.getElementById("frame");
const status=document.getElementById("status");
const toggle=document.getElementById("toggle");
let playing=true;
let start=performance.now();
let pausedAt=0;
function frameFor(t){const frames=replay.frames;if(!frames.length)return null;const loop=t%Math.max(1,replay.durationMs);let lo=0,hi=frames.length-1;while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(frames[mid].at<=loop)lo=mid;else hi=mid-1;}return frames[lo];}
function tick(now){if(playing){const elapsed=now-start;const frame=frameFor(elapsed);if(frame&&img.src!==frame.src)img.src=frame.src;status.textContent=replay.frames.length+" frames - "+Math.round((elapsed%Math.max(1,replay.durationMs))/1000)+"s";}requestAnimationFrame(tick);}
toggle.addEventListener("click",()=>{playing=!playing;if(playing){start+=performance.now()-pausedAt;toggle.textContent="pause";}else{pausedAt=performance.now();toggle.textContent="play";}});
if(!replay.frames.length){status.textContent="No frames captured";}else{img.src=replay.frames[0].src;}
requestAnimationFrame(tick);
</script>
</body>
</html>`;
}

function parseArgs(values) {
  const args = [];
  const options = {};
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value.startsWith("--")) {
      const [rawKey, rawValue] = value.slice(2).split("=", 2);
      const key = rawKey.trim();
      if (rawValue !== undefined) {
        options[key] = rawValue;
      } else {
        const next = values[index + 1];
        if (!next || next.startsWith("--")) options[key] = "true";
        else {
          options[key] = next;
          index += 1;
        }
      }
      continue;
    }
    args.push(value);
  }
  return { options, args };
}

function parseDurationMs(value) {
  const normalized = String(value).trim().toLowerCase();
  const multiplier = normalized.endsWith("ms") ? 1 : normalized.endsWith("m") ? 60_000 : 1000;
  const numeric = normalized.replace(/ms$|s$|m$/g, "");
  const parsed = Number(numeric);
  if (!Number.isFinite(parsed)) throw new Error("duration must be finite.");
  return Math.max(1_000, Math.min(300_000, Math.round(parsed * multiplier)));
}

function parseNumber(value, label) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`${label} must be finite.`);
  return parsed;
}

function normalizeEndpoint(value) {
  return value.trim().replace(/\/+$/, "");
}

function normalizeMode(value) {
  const normalized = String(value).trim().toLowerCase();
  return normalized === "frames" || normalized === "frame" || normalized === "html" || normalized === "screenshots" ? "frames" : "video";
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
