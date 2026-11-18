import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import {
  AbiogenesisSim,
  type AbiogenesisCommand,
  type AbiogenesisRenderSnapshot,
  type EnvironmentVariantId,
  type UpgradeType
} from "../src/abiogenesis";

process.stdout.on("error", () => undefined);
process.stderr.on("error", () => undefined);

type LiveCommandEnvelope = {
  id: number;
  queuedAt: string;
  command: AbiogenesisCommand;
};

type LiveRecordingRequestEnvelope = {
  id: number;
  queuedAt: string;
  durationMs: number;
  fps: number;
};

type BufferedFrame = {
  at: number;
  sequence: number;
  contentType: string;
  frame: Buffer;
};

type ActiveRecording = {
  id: number;
  queuedAt: string;
  startedAt: number;
  durationMs: number;
  fps: number;
  minFrameIntervalMs: number;
  lastFrameAt: number;
  bufferedBytes: number;
  frames: BufferedFrame[];
  timeout: ReturnType<typeof setTimeout>;
};

const port = Math.floor(clampNumber(Number(process.env.LIVE_CONTROL_PORT ?? 8792), 1, 65_535));
const host = process.env.LIVE_CONTROL_HOST ?? "0.0.0.0";
const maxSnapshotBytes = Math.floor(clampNumber(Number(process.env.LIVE_CONTROL_MAX_SNAPSHOT_BYTES ?? 25_000_000), 1_000_000, 100_000_000));
const maxFrameBytes = Math.floor(clampNumber(Number(process.env.LIVE_CONTROL_MAX_FRAME_BYTES ?? 2_500_000), 50_000, 25_000_000));
const maxClipBytes = Math.floor(clampNumber(Number(process.env.LIVE_CONTROL_MAX_CLIP_BYTES ?? 350_000_000), 1_000_000, 1_500_000_000));
const maxRecordingBufferBytes = Math.floor(
  clampNumber(Number(process.env.LIVE_CONTROL_MAX_RECORDING_BUFFER_BYTES ?? 48_000_000), 1_000_000, maxClipBytes)
);
const maxCommandBytes = Math.floor(clampNumber(Number(process.env.LIVE_CONTROL_MAX_COMMAND_BYTES ?? 64_000), 1_000, 1_000_000));
const commandRetention = Math.floor(clampNumber(Number(process.env.LIVE_CONTROL_COMMAND_RETENTION ?? 200), 10, 10_000));
const recordingRequestRetention = Math.floor(clampNumber(Number(process.env.LIVE_CONTROL_RECORDING_RETENTION ?? 50), 5, 1_000));
const headlessEnabled =
  parseBooleanEnv(process.env.LIVE_CONTROL_HEADLESS, false) || (process.env.LIVE_CONTROL_AUTHORITY ?? "").trim().toLowerCase() === "headless";
const headlessTicksPerSecond = Math.floor(clampNumber(Number(process.env.LIVE_CONTROL_TICKS_PER_SECOND ?? 20), 1, 120));
const headlessSnapshotMs = Math.floor(clampNumber(Number(process.env.LIVE_CONTROL_SNAPSHOT_MS ?? 1000), 250, 30_000));
const headlessSeedCells = Math.floor(clampNumber(Number(process.env.LIVE_CONTROL_SEED_CELLS ?? 64), 0, 500));
const headlessWorldWidth = Math.floor(clampNumber(Number(process.env.LIVE_CONTROL_WORLD_WIDTH ?? 1600), 320, 10_000));
const headlessWorldHeight = Math.floor(clampNumber(Number(process.env.LIVE_CONTROL_WORLD_HEIGHT ?? 900), 240, 10_000));
const headlessMaxProtocells = Math.floor(clampNumber(Number(process.env.LIVE_CONTROL_MAX_CELLS ?? 220), 10, 10_000));
const headlessMaxFoodParticles = Math.floor(clampNumber(Number(process.env.LIVE_CONTROL_MAX_FOOD ?? 120), 0, 25_000));
const headlessCompactSnapshots = parseBooleanEnv(process.env.LIVE_CONTROL_COMPACT, true);
const headlessIncludeFlow = parseBooleanEnv(process.env.LIVE_CONTROL_FLOW, false);
const headlessIncludeHaze = parseBooleanEnv(process.env.LIVE_CONTROL_HAZE, false);
const headlessIncludeSpecies = parseBooleanEnv(process.env.LIVE_CONTROL_SPECIES, false);
const headlessIncludeDeposits = parseBooleanEnv(process.env.LIVE_CONTROL_DEPOSITS, false);
const headlessIncludeEmitters = parseBooleanEnv(process.env.LIVE_CONTROL_EMITTERS, false);
const startedAt = new Date();

let latestSnapshotJson = "";
let latestSnapshotSequence = 0;
let latestSnapshotReceivedAt = 0;
let latestSnapshotSummary: object | null = null;
let latestFrame: Buffer | null = null;
let latestFrameContentType = "image/webp";
let latestFrameSequence = 0;
let latestFrameReceivedAt = 0;
let latestFramePublisherId: string | null = null;
let activeFramePublisherId: string | null = null;
let activeFramePublisherSince = 0;
let latestClip: Buffer | null = null;
let latestClipContentType = "video/webm";
let latestClipSequence = 0;
let latestClipReceivedAt = 0;
let latestClipRecordingId: number | null = null;
let latestClipDurationMs: number | null = null;
let nextCommandId = 1;
let commands: LiveCommandEnvelope[] = [];
let nextRecordingRequestId = 1;
let recordingRequests: LiveRecordingRequestEnvelope[] = [];
let activeRecording: ActiveRecording | null = null;
let headlessSim: AbiogenesisSim | null = null;
const managedIntervals: Array<ReturnType<typeof setInterval>> = [];
const keepAliveInterval = setInterval(() => {
  // Keep detached Windows launches alive even when stdio handles are not attached.
}, 2_147_483_647);
managedIntervals.push(keepAliveInterval);

if (headlessEnabled) {
  headlessSim = createHeadlessSimulation();
  startHeadlessAuthority(headlessSim);
}

const server = createServer(async (request, response) => {
  try {
    setCommonHeaders(response);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return;
    }

    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? `${host}:${port}`}`);

    if (request.method === "GET" && url.pathname === "/api/live/health") {
      sendJson(response, 200, healthPayload(request));
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/live/snapshot") {
      if (!latestSnapshotJson) {
        sendJson(response, 503, { ok: false, error: "No live Abiogenesis snapshot has been published yet.", snapshot: snapshotInfo() });
        return;
      }

      sendJsonText(response, 200, latestSnapshotJson);
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/live/frame/info") {
      sendJson(response, 200, { ok: true, frame: frameInfo() });
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/live/frame") {
      if (!latestFrame) {
        sendJson(response, 503, { ok: false, error: "No live Abiogenesis frame has been published yet.", frame: frameInfo() });
        return;
      }

      sendFrame(response);
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/live/clip/info") {
      sendJson(response, 200, { ok: true, clip: clipInfo() });
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/live/clip") {
      if (!latestClip) {
        sendJson(response, 503, { ok: false, error: "No Abiogenesis recording has been published yet.", clip: clipInfo() });
        return;
      }

      sendClip(response);
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/live/snapshot") {
      if (!requireLoopback(request, response, "Only the local authoritative browser tab can publish snapshots.")) return;
      if (headlessSim) {
        sendJson(response, 409, {
          ok: false,
          error: "Headless live-control authority is enabled; browser tabs cannot publish snapshots.",
          snapshot: snapshotInfo()
        });
        return;
      }

      const json = await readTextBody(request, maxSnapshotBytes);
      const snapshot = parseSnapshot(json);
      latestSnapshotJson = json;
      latestSnapshotSequence += 1;
      latestSnapshotReceivedAt = Date.now();
      latestSnapshotSummary = summarizeSnapshot(snapshot);
      sendJson(response, 200, { ok: true, snapshot: snapshotInfo() });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/live/frame") {
      if (!requireLoopback(request, response, "Only the local rendering browser tab can publish frames.")) return;

      const publisher = framePublisherGate(request);
      if (!publisher.ok) {
        sendJson(response, 409, {
          ok: false,
          error: "A different frame publisher is active.",
          activePublisherId: activeFramePublisherId,
          publisherId: publisher.publisherId
        });
        return;
      }

      const contentType = normalizeFrameContentType(request.headers["content-type"]);
      if (!contentType) {
        sendJson(response, 415, { ok: false, error: "Frame content type must be image/webp, image/jpeg, or image/png." });
        return;
      }

      const frame = await readBufferBody(request, maxFrameBytes);
      latestFrame = frame;
      latestFrameContentType = contentType;
      latestFrameSequence += 1;
      latestFrameReceivedAt = Date.now();
      latestFramePublisherId = publisher.publisherId;
      captureFrameForActiveRecording(frame, contentType);
      sendJson(response, 200, { ok: true, frame: frameInfo() });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/live/record") {
      if (!requireLoopback(request, response, "Only local Codex/helper commands can request recordings.")) return;

      const requestBody = await readOptionalJsonBody(request, maxCommandBytes);
      const durationMs = Math.floor(clampNumber(Number((requestBody as { durationMs?: unknown })?.durationMs ?? 60_000), 1_000, 300_000));
      const fps = Math.floor(clampNumber(Number((requestBody as { fps?: unknown })?.fps ?? 24), 1, 60));
      if (activeRecording) {
        sendJson(response, 409, { ok: false, error: "A recording is already in progress.", recording: activeRecordingInfo() });
        return;
      }
      const envelope: LiveRecordingRequestEnvelope = {
        id: nextRecordingRequestId,
        queuedAt: new Date().toISOString(),
        durationMs,
        fps
      };
      nextRecordingRequestId += 1;
      recordingRequests.push(envelope);
      if (recordingRequests.length > recordingRequestRetention) recordingRequests = recordingRequests.slice(-recordingRequestRetention);
      startBridgeFrameRecording(envelope);
      sendJson(response, 200, { ok: true, recording: envelope, active: activeRecordingInfo(), queued: recordingRequests.length });
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/live/recordings") {
      if (!requireLoopback(request, response, "Only the local rendering browser tab can read recording requests.")) return;

      const after = Number(url.searchParams.get("after") ?? "0");
      const latestId = nextRecordingRequestId - 1;
      const pending = Number.isFinite(after) && after >= 0 ? recordingRequests.filter((recording) => recording.id > after) : [];
      sendJson(response, 200, {
        ok: true,
        latestId,
        recordings: pending
      });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/live/clip") {
      if (!requireLoopback(request, response, "Only the local rendering browser tab can publish recordings.")) return;

      const contentType = normalizeClipContentType(request.headers["content-type"]);
      if (!contentType) {
        sendJson(response, 415, { ok: false, error: "Clip content type must be video/webm, video/mp4, or text/html." });
        return;
      }

      const clip = await readBufferBody(request, maxClipBytes);
      const recordingId = Number(request.headers["x-abiogenesis-recording-id"] ?? "");
      const durationMs = Number(request.headers["x-abiogenesis-duration-ms"] ?? "");
      latestClip = clip;
      latestClipContentType = contentType;
      latestClipSequence += 1;
      latestClipReceivedAt = Date.now();
      latestClipRecordingId = Number.isFinite(recordingId) ? recordingId : null;
      latestClipDurationMs = Number.isFinite(durationMs) ? durationMs : null;
      sendJson(response, 200, { ok: true, clip: clipInfo() });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/live/command") {
      if (!requireLoopback(request, response, "Only local Codex/helper commands can update the simulation.")) return;

      const json = await readTextBody(request, maxCommandBytes);
      const command = parseCommand(json);
      const envelope: LiveCommandEnvelope = {
        id: nextCommandId,
        queuedAt: new Date().toISOString(),
        command
      };
      nextCommandId += 1;
      commands.push(envelope);
      if (commands.length > commandRetention) commands = commands.slice(-commandRetention);
      applyHeadlessCommand(command);
      sendJson(response, 200, { ok: true, command: envelope, queued: commands.length });
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/live/commands") {
      if (!requireLoopback(request, response, "Only the local authoritative browser tab can read command updates.")) return;

      const after = Number(url.searchParams.get("after") ?? "0");
      const latestId = nextCommandId - 1;
      const pending = Number.isFinite(after) && after >= 0 ? commands.filter((command) => command.id > after) : [];
      sendJson(response, 200, {
        ok: true,
        latestId,
        commands: pending
      });
      return;
    }

    sendJson(response, 404, { ok: false, error: "Unknown Abiogenesis live-control endpoint." });
  } catch (error) {
    console.error("[Abiogenesis live control] Request failed.", error);
    sendJson(response, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
  }
});

server.listen(port, host, () => {
  console.info(`[Abiogenesis live control] Listening on http://${host}:${port}.`);
  console.info(
    headlessSim
      ? "[Abiogenesis live control] Headless authority is running and publishing snapshots."
      : "[Abiogenesis live control] Host tab posts snapshots to /api/live/snapshot."
  );
  console.info("[Abiogenesis live control] Phone viewer reads snapshots from /api/live/snapshot.");
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    for (const interval of managedIntervals) clearInterval(interval);
    server.close(() => process.exit(0));
  });
}

function createHeadlessSimulation(): AbiogenesisSim {
  const sim = new AbiogenesisSim({
    worldWidth: headlessWorldWidth,
    worldHeight: headlessWorldHeight
  });
  sim.applyCommand({ type: "setPaused", value: false });
  if (sim.state.protocells.length === 0 && headlessSeedCells > 0) {
    sim.applyCommand({ type: "seedProtocells", count: headlessSeedCells });
  }
  return sim;
}

function startHeadlessAuthority(sim: AbiogenesisSim): void {
  publishHeadlessSnapshot(sim);
  managedIntervals.push(
    setInterval(() => {
      try {
        sim.step(1);
      } catch (error) {
        console.error("[Abiogenesis live control] Headless simulation tick failed.", error);
      }
    }, 1000 / headlessTicksPerSecond)
  );
  managedIntervals.push(
    setInterval(() => {
      publishHeadlessSnapshot(sim);
    }, headlessSnapshotMs)
  );
}

function applyHeadlessCommand(command: AbiogenesisCommand): void {
  if (!headlessSim) return;
  try {
    headlessSim.applyCommand(command);
    publishHeadlessSnapshot(headlessSim);
  } catch (error) {
    console.error("[Abiogenesis live control] Headless command failed.", error);
  }
}

function publishHeadlessSnapshot(sim: AbiogenesisSim): void {
  const snapshot = toHeadlessSerializableSnapshot(sim.getRenderSnapshot(), sim.getStats());
  latestSnapshotJson = JSON.stringify(snapshot);
  latestSnapshotSequence += 1;
  latestSnapshotReceivedAt = Date.now();
  latestSnapshotSummary = summarizeSnapshot(snapshot);
}

function startBridgeFrameRecording(request: LiveRecordingRequestEnvelope): void {
  activeRecording = {
    id: request.id,
    queuedAt: request.queuedAt,
    startedAt: Date.now(),
    durationMs: request.durationMs,
    fps: request.fps,
    minFrameIntervalMs: 1000 / Math.max(1, request.fps),
    lastFrameAt: 0,
    bufferedBytes: 0,
    frames: [],
    timeout: setTimeout(() => finalizeActiveRecording("timer"), request.durationMs + 1500)
  };
}

function captureFrameForActiveRecording(frame: Buffer, contentType: string): void {
  if (!activeRecording) return;
  const now = Date.now();
  if (activeRecording.frames.length > 0 && now - activeRecording.lastFrameAt < activeRecording.minFrameIntervalMs) return;
  if (activeRecording.bufferedBytes + frame.byteLength > maxRecordingBufferBytes) {
    finalizeActiveRecording("buffer-limit");
    return;
  }

  activeRecording.frames.push({
    at: now,
    sequence: latestFrameSequence,
    contentType,
    frame: Buffer.from(frame)
  });
  activeRecording.bufferedBytes += frame.byteLength;
  activeRecording.lastFrameAt = now;

  if (now - activeRecording.startedAt >= activeRecording.durationMs) {
    finalizeActiveRecording("duration");
  }
}

function finalizeActiveRecording(reason: string): void {
  if (!activeRecording) return;
  const recording = activeRecording;
  activeRecording = null;
  clearTimeout(recording.timeout);

  const html = createReplayHtml(recording, reason);
  latestClip = Buffer.from(html, "utf8");
  latestClipContentType = "text/html; charset=utf-8";
  latestClipSequence += 1;
  latestClipReceivedAt = Date.now();
  latestClipRecordingId = recording.id;
  latestClipDurationMs = Math.max(0, latestClipReceivedAt - recording.startedAt);
}

function activeRecordingInfo(): object | null {
  if (!activeRecording) return null;
  return {
    id: activeRecording.id,
    queuedAt: activeRecording.queuedAt,
    startedAt: new Date(activeRecording.startedAt).toISOString(),
    durationMs: activeRecording.durationMs,
    fps: activeRecording.fps,
    frames: activeRecording.frames.length,
    bufferedBytes: activeRecording.bufferedBytes,
    maxBufferedBytes: maxRecordingBufferBytes,
    elapsedMs: Date.now() - activeRecording.startedAt
  };
}

function createReplayHtml(recording: ActiveRecording, reason: string): string {
  const frames = recording.frames.map((entry) => ({
    at: entry.at - recording.startedAt,
    sequence: entry.sequence,
    src: `data:${entry.contentType};base64,${entry.frame.toString("base64")}`
  }));
  const durationMs = Math.max(recording.durationMs, frames.at(-1)?.at ?? 0);
  const title = `Abiogenesis replay ${recording.id}`;
  const payload = JSON.stringify({ title, durationMs, fps: recording.fps, reason, frames });
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${escapeHtml(title)}</title>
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
function tick(now){if(playing){const elapsed=now-start;const frame=frameFor(elapsed);if(frame&&img.src!==frame.src)img.src=frame.src;status.textContent=replay.frames.length+" frames · "+Math.round((elapsed%Math.max(1,replay.durationMs))/1000)+"s";}requestAnimationFrame(tick);}
toggle.addEventListener("click",()=>{playing=!playing;if(playing){start+=performance.now()-pausedAt;toggle.textContent="pause";}else{pausedAt=performance.now();toggle.textContent="play";}});
if(!replay.frames.length){status.textContent="No frames captured";}else{img.src=replay.frames[0].src;}
requestAnimationFrame(tick);
</script>
</body>
</html>`;
}

function toHeadlessSerializableSnapshot(
  snapshot: AbiogenesisRenderSnapshot,
  stats: NonNullable<AbiogenesisRenderSnapshot["stats"]>
): AbiogenesisRenderSnapshot {
  const protocells = selectHeadlessProtocells(snapshot.protocells).map((protocell) =>
    headlessCompactSnapshots ? compactHeadlessProtocell(protocell) : protocell
  );
  const foodParticles = limitArrayEvenly(snapshot.foodParticles, headlessMaxFoodParticles).map((particle) =>
    headlessCompactSnapshots ? compactHeadlessFoodParticle(particle) : particle
  );

  return {
    ...snapshot,
    foodEmitters: headlessIncludeEmitters ? snapshot.foodEmitters : [],
    bottomSeeps: headlessIncludeEmitters ? snapshot.bottomSeeps : [],
    protocells,
    foodParticles,
    deposits: headlessIncludeDeposits ? snapshot.deposits : [],
    flowField: headlessIncludeFlow && snapshot.flowField
      ? {
          width: snapshot.flowField.width,
          height: snapshot.flowField.height,
          vx: Array.from(snapshot.flowField.vx),
          vy: Array.from(snapshot.flowField.vy)
        }
      : undefined,
    chemicalHaze: headlessIncludeHaze && snapshot.chemicalHaze
      ? {
          width: snapshot.chemicalHaze.width,
          height: snapshot.chemicalHaze.height,
          energy: Array.from(snapshot.chemicalHaze.energy)
        }
      : undefined,
    species: headlessIncludeSpecies ? snapshot.species : undefined,
    historyEvents: undefined,
    stats
  };
}

function selectHeadlessProtocells(protocells: AbiogenesisRenderSnapshot["protocells"]): AbiogenesisRenderSnapshot["protocells"] {
  if (protocells.length <= headlessMaxProtocells) return protocells;

  const selected = new Map<number, AbiogenesisRenderSnapshot["protocells"][number]>();
  const featuredLimit = Math.min(Math.ceil(headlessMaxProtocells * 0.62), protocells.length);
  const byVisibility = [...protocells].sort((left, right) => headlessProtocellVisibilityScore(right) - headlessProtocellVisibilityScore(left));

  for (const protocell of byVisibility.slice(0, featuredLimit)) {
    selected.set(protocell.id, protocell);
  }

  const remaining = protocells.filter((protocell) => !selected.has(protocell.id));
  const fillers = limitArrayEvenly(remaining, Math.max(0, headlessMaxProtocells - selected.size));
  for (const protocell of fillers) selected.set(protocell.id, protocell);

  return [...selected.values()].sort((left, right) => left.id - right.id);
}

function headlessProtocellVisibilityScore(protocell: AbiogenesisRenderSnapshot["protocells"][number]): number {
  const energyProgress = clamp01(protocell.energy / Math.max(1, protocell.maxEnergy));
  const movement = protocell.features.movement;
  const traitBonus =
    (movement ? 9 : 0) +
    (movement?.rhythmicBeating ? 5 : 0) +
    (protocell.features.carnivorous ? 12 : 0) +
    ((protocell.parasiteLevel ?? 0) > 0 ? 9 : 0) +
    ((protocell.features.cellWall?.level ?? 0) + (protocell.features.lyticBreach?.level ?? 0)) * 2.5;

  return protocell.size * 8 + energyProgress * 7 + Math.log1p(Math.max(0, protocell.generation)) * 2 + traitBonus;
}

function compactHeadlessProtocell(
  protocell: AbiogenesisRenderSnapshot["protocells"][number]
): AbiogenesisRenderSnapshot["protocells"][number] {
  const movement = protocell.features.movement;

  return {
    id: protocell.id,
    x: roundForLive(protocell.x, 1),
    y: roundForLive(protocell.y, 1),
    vx: roundForLive(protocell.vx, 3),
    vy: roundForLive(protocell.vy, 3),
    orientation: roundForLive(protocell.orientation, 3),
    angularVelocity: roundForLive(protocell.angularVelocity, 3),
    size: roundForLive(protocell.size, 2),
    baseSize: roundForLive(protocell.baseSize, 2),
    buoyancy: roundForLive(protocell.buoyancy, 3),
    energy: roundForLive(protocell.energy, 1),
    maxEnergy: roundForLive(protocell.maxEnergy, 1),
    energyUnitsConsumed: roundForLive(protocell.energyUnitsConsumed, 1),
    foodCount: Math.floor(protocell.foodCount),
    foodEatenSinceDivision: roundForLive(protocell.foodEatenSinceDivision, 2),
    generation: protocell.generation,
    lineageId: protocell.lineageId,
    speciesId: protocell.speciesId,
    colorGenome: {
      r: Math.round(protocell.colorGenome.r),
      g: Math.round(protocell.colorGenome.g),
      b: Math.round(protocell.colorGenome.b)
    },
    parasiteLevel: Math.max(0, Math.floor(protocell.parasiteLevel ?? 0)),
    parasiteResistance: Math.max(0, Math.floor(protocell.parasiteResistance ?? 0)),
    membrane: [],
    morphology: compactHeadlessMorphology(protocell.morphology),
    features: {
      movement: movement
        ? {
            flagella: limitArrayEvenly(movement.flagella, 2).map((flagellum) => ({
              angle: roundForLive(flagellum.angle, 3),
              force: roundForLive(flagellum.force, 3)
            })),
            interval: roundForLive(movement.interval, 1),
            cooldown: roundForLive(movement.cooldown, 1),
            mutationRate: roundForLive(movement.mutationRate, 5),
            impulseFlash: roundForLive(movement.impulseFlash, 3),
            rhythmicBeating: movement.rhythmicBeating ? { enabled: true } : undefined,
            pulseMode: movement.pulseMode,
            pulsePattern: movement.pulsePattern.length > 0 ? [roundForLive(movement.pulsePattern[movement.patternIndex] ?? 1, 3)] : [1],
            patternIndex: 0,
            headingDrift: roundForLive(movement.headingDrift, 4),
            pulseJitter: roundForLive(movement.pulseJitter, 4),
            tumbleChance: roundForLive(movement.tumbleChance, 4),
            headingOffset: roundForLive(movement.headingOffset, 3),
            tumbleStrength: roundForLive(movement.tumbleStrength, 3)
          }
        : undefined,
      carnivorous: protocell.features.carnivorous
        ? {
            enabled: true,
            level: positiveLiveLevel(protocell.features.carnivorous.level),
            costMultiplier: roundForLive(protocell.features.carnivorous.costMultiplier, 3)
          }
        : undefined,
      cellWall: protocell.features.cellWall
        ? {
            level: positiveLiveLevel(protocell.features.cellWall.level),
            costMultiplier: roundForLive(protocell.features.cellWall.costMultiplier, 3)
          }
        : undefined,
      lyticBreach: protocell.features.lyticBreach
        ? {
            level: positiveLiveLevel(protocell.features.lyticBreach.level),
            costMultiplier: roundForLive(protocell.features.lyticBreach.costMultiplier, 3)
          }
        : undefined
    }
  };
}

function compactHeadlessMorphology(
  morphology: AbiogenesisRenderSnapshot["protocells"][number]["morphology"]
): AbiogenesisRenderSnapshot["protocells"][number]["morphology"] {
  return {
    roughness: roundForLive(morphology.roughness, 3),
    compactness: roundForLive(morphology.compactness, 3),
    elongation: roundForLive(morphology.elongation, 3),
    asymmetry: roundForLive(morphology.asymmetry, 3),
    spikiness: roundForLive(morphology.spikiness, 3),
    surfaceArea: roundForLive(morphology.surfaceArea, 3),
    drag: roundForLive(morphology.drag, 3),
    stability: roundForLive(morphology.stability, 3),
    captureRadius: roundForLive(morphology.captureRadius, 2),
    sinkRate: roundForLive(morphology.sinkRate, 4),
    flowCoupling: roundForLive(morphology.flowCoupling, 4),
    feedingEfficiency: roundForLive(morphology.feedingEfficiency, 3),
    divisionCostMultiplier: roundForLive(morphology.divisionCostMultiplier, 3),
    maintenanceMultiplier: roundForLive(morphology.maintenanceMultiplier, 3),
    swimmingEfficiency: roundForLive(morphology.swimmingEfficiency, 3),
    turningEfficiency: roundForLive(morphology.turningEfficiency, 3),
    contactFactor: roundForLive(morphology.contactFactor, 3)
  };
}

function compactHeadlessFoodParticle(
  particle: AbiogenesisRenderSnapshot["foodParticles"][number]
): AbiogenesisRenderSnapshot["foodParticles"][number] {
  return {
    id: particle.id,
    x: roundForLive(particle.x, 1),
    y: roundForLive(particle.y, 1),
    vx: roundForLive(particle.vx, 3),
    vy: roundForLive(particle.vy, 3),
    age: Math.round(particle.age),
    energy: roundForLive(particle.energy, 2),
    size: roundForLive(particle.size, 2),
    kind: particle.kind,
    buoyancy: roundForLive(particle.buoyancy, 3),
    settlingSpeed: roundForLive(particle.settlingSpeed, 3),
    flowCoupling: roundForLive(particle.flowCoupling, 3),
    settled: particle.settled
  };
}

function limitArrayEvenly<T>(items: T[], maxItems: number): T[] {
  if (maxItems <= 0) return [];
  if (items.length <= maxItems) return items;
  const limit = Math.max(1, Math.floor(maxItems));
  if (limit === 1) return [items[0]];

  const result: T[] = [];
  const step = (items.length - 1) / (limit - 1);
  for (let index = 0; index < limit; index += 1) {
    result.push(items[Math.round(index * step)]);
  }
  return result;
}

function roundForLive(value: number, digits: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function positiveLiveLevel(value: number): number {
  return Math.max(1, Math.floor(Number.isFinite(value) ? value : 1));
}

function healthPayload(request: IncomingMessage): object {
  return {
    ok: true,
    mode: "abiogenesis-live-control-bridge",
    startedAt: startedAt.toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    host,
    port,
    authority: headlessSim
      ? {
          mode: "headless",
          ticksPerSecond: headlessTicksPerSecond,
          snapshotMs: headlessSnapshotMs,
          worldWidth: headlessWorldWidth,
          worldHeight: headlessWorldHeight,
          maxCells: headlessMaxProtocells,
          maxFood: headlessMaxFoodParticles,
          compact: headlessCompactSnapshots
        }
      : { mode: "browser-tab" },
    loopbackClient: isLoopbackRequest(request),
    limits: {
      maxSnapshotBytes,
      maxFrameBytes,
      maxClipBytes,
      maxCommandBytes,
      commandRetention
    },
    snapshot: snapshotInfo(),
    frame: frameInfo(),
    clip: clipInfo(),
    commands: {
      latestId: nextCommandId - 1,
      retained: commands.length
    },
    recordings: {
      latestId: nextRecordingRequestId - 1,
      retained: recordingRequests.length,
      active: activeRecordingInfo()
    }
  };
}

function frameInfo(): object {
  return {
    available: Boolean(latestFrame),
    sequence: latestFrameSequence,
    bytes: latestFrame?.byteLength ?? 0,
    contentType: latestFrame ? latestFrameContentType : null,
    publisherId: latestFramePublisherId,
    activePublisherId: activeFramePublisherId,
    activePublisherSince: activeFramePublisherSince > 0 ? new Date(activeFramePublisherSince).toISOString() : null,
    receivedAt: latestFrameReceivedAt > 0 ? new Date(latestFrameReceivedAt).toISOString() : null,
    ageMs: latestFrameReceivedAt > 0 ? Date.now() - latestFrameReceivedAt : null
  };
}

function clipInfo(): object {
  return {
    available: Boolean(latestClip),
    sequence: latestClipSequence,
    bytes: latestClip?.byteLength ?? 0,
    contentType: latestClip ? latestClipContentType : null,
    recordingId: latestClipRecordingId,
    durationMs: latestClipDurationMs,
    receivedAt: latestClipReceivedAt > 0 ? new Date(latestClipReceivedAt).toISOString() : null,
    ageMs: latestClipReceivedAt > 0 ? Date.now() - latestClipReceivedAt : null
  };
}

function snapshotInfo(): object {
  return {
    available: Boolean(latestSnapshotJson),
    sequence: latestSnapshotSequence,
    bytes: latestSnapshotJson.length,
    receivedAt: latestSnapshotReceivedAt > 0 ? new Date(latestSnapshotReceivedAt).toISOString() : null,
    ageMs: latestSnapshotReceivedAt > 0 ? Date.now() - latestSnapshotReceivedAt : null,
    summary: latestSnapshotSummary
  };
}

function parseSnapshot(json: string): AbiogenesisRenderSnapshot {
  const parsed = JSON.parse(json) as Partial<AbiogenesisRenderSnapshot>;
  if (!parsed || typeof parsed !== "object") throw new Error("Snapshot body must be a JSON object.");
  if (!Array.isArray(parsed.vents)) throw new Error("Snapshot is missing vents.");
  if (!Array.isArray(parsed.foodParticles)) throw new Error("Snapshot is missing foodParticles.");
  if (!Array.isArray(parsed.protocells)) throw new Error("Snapshot is missing protocells.");
  if (!Array.isArray(parsed.deposits)) throw new Error("Snapshot is missing deposits.");
  if (parsed.flowField && (!Array.isArray(parsed.flowField.vx) || !Array.isArray(parsed.flowField.vy))) {
    throw new Error("Snapshot flowField must contain serializable vx/vy arrays.");
  }
  if (parsed.chemicalHaze && !Array.isArray(parsed.chemicalHaze.energy)) {
    throw new Error("Snapshot chemicalHaze must contain a serializable energy array.");
  }
  return parsed as AbiogenesisRenderSnapshot;
}

function summarizeSnapshot(snapshot: AbiogenesisRenderSnapshot): object {
  return {
    ticks: Math.floor(snapshot.time ?? 0),
    cells: snapshot.stats?.protocellCount ?? snapshot.protocells.length,
    activeSpecies: snapshot.stats?.activeSpeciesCount ?? null,
    foodParticles: snapshot.stats?.foodParticleCount ?? snapshot.foodParticles.length,
    foodClouds: snapshot.stats?.foodCloudCount ?? snapshot.foodClouds?.length ?? 0,
    predators: snapshot.stats?.carnivorousCellCount ?? null,
    parasites: snapshot.stats?.parasiteCellCount ?? null,
    births: snapshot.stats?.births ?? null,
    deaths: snapshot.stats?.deaths ?? null
  };
}

function parseCommand(json: string): AbiogenesisCommand {
  const parsed = JSON.parse(json) as Partial<AbiogenesisCommand>;
  const validationError = validateCommand(parsed);
  if (validationError) throw new Error(validationError);
  return parsed as AbiogenesisCommand;
}

function validateCommand(command: Partial<AbiogenesisCommand>): string | null {
  if (!command || typeof command !== "object") return "Command body must be a JSON object.";
  if (typeof command.type !== "string") return "Command body must include a string type.";

  switch (command.type) {
    case "setEnvironmentVariant":
      return isEnvironmentVariant((command as { value?: unknown }).value) ? null : "setEnvironmentVariant requires a valid environment value.";
    case "setBackgroundImagePath":
      return typeof (command as { value?: unknown }).value === "string" ? null : "setBackgroundImagePath requires a string value.";
    case "setBackgroundImageScale":
    case "setVentOutput":
    case "setOceanSwell":
    case "setBottomCurrentStrength":
    case "setEddyStrength":
    case "setFoodFlowCoupling":
    case "setCellFlowCoupling":
    case "setOffscreenFoodInflow":
    case "setDenseFoodFraction":
    case "setFoodCloudActivationParticleCount":
    case "setVisibleFoodParticleBudget":
    case "setBottomSeepOutput":
    case "setChemicalHazeOpacity":
    case "setInnovationRate":
    case "setMutationRate":
    case "setSimulationSpeed":
      return isFiniteNumber((command as { value?: unknown }).value) ? null : `${command.type} requires a finite numeric value.`;
    case "seedProtocells":
      if (!isFiniteNumber((command as { count?: unknown }).count)) return "seedProtocells requires a finite count.";
      if ((command as { x?: unknown }).x !== undefined && !isFiniteNumber((command as { x?: unknown }).x)) return "seedProtocells x must be finite when provided.";
      if ((command as { y?: unknown }).y !== undefined && !isFiniteNumber((command as { y?: unknown }).y)) return "seedProtocells y must be finite when provided.";
      return null;
    case "dropUpgrade":
      if (!isUpgradeType((command as { upgradeType?: unknown }).upgradeType)) return "dropUpgrade requires a valid upgradeType.";
      if (!isFiniteNumber((command as { x?: unknown }).x) || !isFiniteNumber((command as { y?: unknown }).y)) return "dropUpgrade requires finite x and y.";
      return null;
    case "setFoodCloudsEnabled":
    case "setBottomSeepsEnabled":
    case "setChemicalHazeEnabled":
    case "setPaused":
      return typeof (command as { value?: unknown }).value === "boolean" ? null : `${command.type} requires a boolean value.`;
    case "setWorldSize":
      return isFiniteNumber((command as { width?: unknown }).width) && isFiniteNumber((command as { height?: unknown }).height)
        ? null
        : "setWorldSize requires finite width and height.";
    case "clearProtocells":
    case "clearFood":
    case "pulseVents":
    case "triggerVolcanicEvent":
    case "seedCarnivory":
    case "seedRhythmicMovement":
    case "seedCellWall":
    case "seedLyticBreach":
    case "seedParasitism":
      return null;
    default:
      return `Unsupported command type: ${command.type}.`;
  }
}

function isEnvironmentVariant(value: unknown): value is EnvironmentVariantId {
  return value === "classic" || value === "deepSeaVentVisuals" || value === "imageBackground" || value === "basinVentMap";
}

function isUpgradeType(value: unknown): value is UpgradeType {
  return value === "movement" || value === "rhythmicBeating" || value === "carnivorous" || value === "cellWall" || value === "lyticBreach" || value === "parasitism";
}

function readTextBody(request: IncomingMessage, maxBytes: number): Promise<string> {
  return new Promise((resolveBody, rejectBody) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > maxBytes) {
        request.destroy();
        rejectBody(new Error(`Request body is larger than ${maxBytes} bytes.`));
      }
    });
    request.on("end", () => resolveBody(body));
    request.on("error", rejectBody);
  });
}

async function readOptionalJsonBody(request: IncomingMessage, maxBytes: number): Promise<unknown> {
  const text = await readTextBody(request, maxBytes);
  if (!text.trim()) return {};
  return JSON.parse(text);
}

function readBufferBody(request: IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    request.on("data", (chunk: Buffer) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buffer.byteLength;
      if (bytes > maxBytes) {
        request.destroy();
        rejectBody(new Error(`Request body is larger than ${maxBytes} bytes.`));
        return;
      }
      chunks.push(buffer);
    });
    request.on("end", () => resolveBody(Buffer.concat(chunks)));
    request.on("error", rejectBody);
  });
}

function requireLoopback(request: IncomingMessage, response: ServerResponse, message: string): boolean {
  if (isLoopbackRequest(request)) return true;
  sendJson(response, 403, { ok: false, error: message });
  return false;
}

function framePublisherGate(request: IncomingMessage): { ok: boolean; publisherId: string } {
  const publisherId = normalizePublisherId(request.headers["x-abiogenesis-publisher-id"]);
  const primary = parseBooleanHeader(request.headers["x-abiogenesis-primary-publisher"]);
  if (!activeFramePublisherId || publisherId === activeFramePublisherId || primary) {
    if (publisherId !== activeFramePublisherId) {
      activeFramePublisherId = publisherId;
      activeFramePublisherSince = Date.now();
    }
    return { ok: true, publisherId };
  }
  return { ok: false, publisherId };
}

function normalizePublisherId(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  const normalized = (raw ?? "legacy").trim().replace(/[^a-zA-Z0-9_.:-]/g, "").slice(0, 96);
  return normalized || "legacy";
}

function parseBooleanHeader(value: string | string[] | undefined): boolean {
  const raw = Array.isArray(value) ? value[0] : value;
  const normalized = (raw ?? "").trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
}

function isLoopbackRequest(request: IncomingMessage): boolean {
  return isLoopbackAddress(request.socket.remoteAddress ?? "");
}

function isLoopbackAddress(address: string): boolean {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1" || address.startsWith("127.") || address.startsWith("::ffff:127.");
}

function setCommonHeaders(response: ServerResponse): void {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  response.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, X-Abiogenesis-Publisher-Id, X-Abiogenesis-Primary-Publisher, X-Abiogenesis-Recording-Id, X-Abiogenesis-Duration-Ms"
  );
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  sendJsonText(response, status, JSON.stringify(value));
}

function sendJsonText(response: ServerResponse, status: number, json: string): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(json);
}

function sendFrame(response: ServerResponse): void {
  if (!latestFrame) {
    sendJson(response, 503, { ok: false, error: "No live Abiogenesis frame has been published yet.", frame: frameInfo() });
    return;
  }
  response.writeHead(200, {
    "Content-Type": latestFrameContentType,
    "Content-Length": latestFrame.byteLength,
    "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
    "X-Abiogenesis-Frame-Sequence": String(latestFrameSequence),
    "X-Abiogenesis-Frame-Age-Ms": latestFrameReceivedAt > 0 ? String(Date.now() - latestFrameReceivedAt) : "0"
  });
  response.end(latestFrame);
}

function sendClip(response: ServerResponse): void {
  if (!latestClip) {
    sendJson(response, 503, { ok: false, error: "No Abiogenesis recording has been published yet.", clip: clipInfo() });
    return;
  }
  const normalizedType = latestClipContentType.split(";")[0].trim().toLowerCase();
  const extension = normalizedType === "video/mp4" ? "mp4" : normalizedType === "text/html" ? "html" : "webm";
  response.writeHead(200, {
    "Content-Type": latestClipContentType,
    "Content-Length": latestClip.byteLength,
    "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
    "Content-Disposition": `inline; filename="abiogenesis-recording-${latestClipSequence}.${extension}"`,
    "X-Abiogenesis-Clip-Sequence": String(latestClipSequence),
    "X-Abiogenesis-Clip-Age-Ms": latestClipReceivedAt > 0 ? String(Date.now() - latestClipReceivedAt) : "0"
  });
  response.end(latestClip);
}

function normalizeFrameContentType(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  const type = (raw ?? "").split(";")[0].trim().toLowerCase();
  if (type === "image/webp" || type === "image/jpeg" || type === "image/png") return type;
  return null;
}

function normalizeClipContentType(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  const type = (raw ?? "").split(";")[0].trim().toLowerCase();
  if (type === "video/webm" || type === "video/mp4" || type === "text/html") return type;
  return null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function parseBooleanEnv(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case "\"":
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return character;
    }
  });
}
