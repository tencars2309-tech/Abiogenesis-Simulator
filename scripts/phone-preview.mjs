import { randomBytes, randomUUID } from "node:crypto";
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { request as httpRequest } from "node:http";
import { createServer as createNetServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const scriptPath = fileURLToPath(import.meta.url);
const projectRoot = resolve(dirname(scriptPath), "..");
const runtimeDir = join(projectRoot, ".phone-preview");
const statePath = join(runtimeDir, "state.json");
const sessionPath = join(runtimeDir, "session.json");
const stopPath = join(runtimeDir, "stop-requested");
const logPath = join(runtimeDir, "phone-preview.log");
const defaultPort = 5173;
const startupTimeoutMs = 45_000;
const tunnelUrlPattern = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/iu;

await main();

async function main() {
  const command = (process.argv[2] ?? "start").trim().toLowerCase();
  try {
    if (command === "_worker") {
      await runWorker(process.argv[3] ?? "");
      return;
    }
    if (command === "start") {
      await startPreview();
      return;
    }
    if (command === "restart") {
      await stopPreview({ quiet: true });
      await startPreview();
      return;
    }
    if (command === "stop") {
      await stopPreview({ quiet: false });
      return;
    }
    if (command === "status") {
      printStatus();
      return;
    }
    if (command === "check") {
      await checkPreview();
      return;
    }
    if (command === "logs") {
      printLogs();
      return;
    }
    throw new Error(`Unknown command "${command}". Use start, status, check, restart, stop, or logs.`);
  } catch (error) {
    console.error(`Phone preview: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

async function startPreview() {
  ensureRuntimeDir();
  const existing = readState();
  if (existing && isManagedWorkerAlive(existing) && ["starting", "ready"].includes(existing.status)) {
    printReadyState(existing, "Phone preview is already running.");
    return;
  }

  const port = await selectPort(process.env.PHONE_PREVIEW_PORT);
  const session = {
    id: randomUUID(),
    token: randomBytes(24).toString("base64url"),
    port,
    startedAt: new Date().toISOString()
  };

  rmSync(stopPath, { force: true });
  writeFileSync(logPath, "", "utf8");
  writeJson(sessionPath, session);
  writeState({
    status: "starting",
    sessionId: session.id,
    workerPid: null,
    vitePid: null,
    tunnelPid: null,
    port,
    localUrl: `http://127.0.0.1:${port}`,
    publicUrl: null,
    url: null,
    startedAt: session.startedAt,
    updatedAt: new Date().toISOString(),
    heartbeatAt: null,
    message: "Starting Vite and the secure tunnel..."
  });

  const logHandle = openSync(logPath, "a");
  let worker;
  try {
    worker = spawn(process.execPath, [scriptPath, "_worker", session.id], {
      cwd: projectRoot,
      detached: true,
      windowsHide: true,
      stdio: ["ignore", logHandle, logHandle],
      env: process.env
    });
    worker.unref();
  } finally {
    closeSync(logHandle);
  }

  mergeState(session.id, { workerPid: worker.pid ?? null });

  const deadline = Date.now() + startupTimeoutMs;
  while (Date.now() < deadline) {
    const state = readState();
    if (state?.sessionId === session.id && state.status === "ready") {
      printReadyState(state, "Phone preview is ready.");
      return;
    }
    if (state?.sessionId === session.id && state.status === "error") {
      throw new Error(`${state.message ?? "The preview failed to start."} Run "npm.cmd run phone -- logs" for details.`);
    }
    if (!isProcessAlive(worker.pid)) {
      throw new Error('The preview launcher exited early. Run "npm.cmd run phone -- logs" for details.');
    }
    await delay(250);
  }

  throw new Error('Startup is taking longer than expected. Run "npm.cmd run phone -- status" in a moment.');
}

async function stopPreview({ quiet }) {
  ensureRuntimeDir();
  const state = readState();
  if (!state || !isManagedWorkerAlive(state)) {
    if (state?.status !== "stopped") {
      writeState({
        ...(state ?? {}),
        status: "stopped",
        updatedAt: new Date().toISOString(),
        message: "Phone preview is not running."
      });
    }
    if (!quiet) console.log("Phone preview is not running.");
    return;
  }

  writeFileSync(stopPath, state.sessionId ?? "stop", "utf8");
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const current = readState();
    if (!isProcessAlive(state.workerPid)) {
      if (!quiet) console.log("Phone preview stopped.");
      return;
    }
    await delay(200);
  }

  for (const pid of [state.tunnelPid, state.vitePid, state.workerPid]) terminateProcess(pid);
  writeState({
    ...state,
    status: "stopped",
    updatedAt: new Date().toISOString(),
    message: "Phone preview was force-stopped after its graceful shutdown timed out."
  });
  if (!quiet) console.log("Phone preview stopped.");
}

function printStatus() {
  const state = readState();
  if (!state) {
    console.log('Phone preview has not been started. Run "npm.cmd run phone".');
    return;
  }
  if (!isManagedWorkerAlive(state) && ["starting", "ready"].includes(state.status)) {
    state.status = "stopped";
    state.message = "The saved preview process is no longer running.";
  }
  if (state.status === "ready") {
    printReadyState(state, "Phone preview is running.");
    return;
  }
  console.log(`Phone preview status: ${state.status ?? "unknown"}`);
  if (state.message) console.log(state.message);
  if (state.startedAt) console.log(`Started: ${state.startedAt}`);
  console.log(`Log: ${logPath}`);
}

function printLogs() {
  if (!existsSync(logPath)) {
    console.log("No phone preview log exists yet.");
    return;
  }
  const lines = readFileSync(logPath, "utf8").trimEnd().split(/\r?\n/u);
  console.log(lines.slice(-120).join("\n"));
}

async function checkPreview() {
  const state = readState();
  const session = readJson(sessionPath);
  if (!state || state.status !== "ready" || !isManagedWorkerAlive(state) || !state.publicUrl) {
    throw new Error('The phone preview is not running. Run "npm.cmd run phone" first.');
  }
  if (!session || session.id !== state.sessionId || !session.token) {
    throw new Error("The running preview session could not be authenticated locally.");
  }

  const unauthorized = await fetchWithTimeout(`${state.publicUrl}/`, { redirect: "manual" }, 10_000);
  if (unauthorized.status !== 401) {
    throw new Error(`The public authorization check returned HTTP ${unauthorized.status}; expected 401.`);
  }

  const authenticatedOptions = { headers: { "x-abiogenesis-preview-token": session.token } };
  const [appShell, mainModule, stylesheet, viteClient] = await Promise.all(
    ["/", "/src/main.ts", "/src/styles.css", "/@vite/client"].map((path) =>
      fetchWithTimeout(`${state.publicUrl}${path}`, authenticatedOptions, 10_000)
    )
  );
  const checkedResources = [
    ["app shell", appShell],
    ["main module", mainModule],
    ["stylesheet", stylesheet],
    ["Vite client", viteClient]
  ];
  for (const [name, response] of checkedResources) {
    if (!response.ok) throw new Error(`The authenticated ${name} returned HTTP ${response.status}.`);
  }
  const [appShellSource, mainModuleSource, stylesheetSource] = await Promise.all([
    appShell.text(),
    mainModule.text(),
    stylesheet.text()
  ]);
  if (!appShellSource.includes('id="abiogenesisBoot"') || !appShellSource.includes('href="/src/styles.css"')) {
    throw new Error("The app shell does not contain the phone recovery screen and direct stylesheet link.");
  }
  if (!mainModuleSource.includes("__abiogenesisMarkReady")) {
    throw new Error("The main module does not contain the phone boot-ready marker.");
  }
  if (!stylesheetSource.includes("lab-panel")) {
    throw new Error("The simulator stylesheet response is incomplete.");
  }
  const viteClientSource = await viteClient.text();
  const wsToken = viteClientSource.match(/const wsToken = "([^"]+)"/u)?.[1];
  if (!wsToken) throw new Error("The Vite hot-reload token was not present in the client response.");

  await checkHotReloadSocket(state.publicUrl, wsToken);
  console.log("Phone preview check passed.");
  console.log("- Private-link authentication: working");
  console.log("- App shell, main module, and stylesheet: reachable");
  console.log("- Hot-reload WebSocket: connected");
  console.log(`\n${withLandscapeMode(state.url)}`);
}

function printReadyState(state, heading) {
  console.log(heading);
  if (state.url) {
    console.log(`\nOpen on your phone and turn it horizontally:\n${withLandscapeMode(state.url)}\n`);
  } else {
    console.log("The tunnel URL is still being assigned.");
  }
  console.log("Edits made on this PC hot-reload in the phone browser.");
  console.log('Status: npm.cmd run phone -- status');
  console.log('Check:  npm.cmd run phone -- check');
  console.log('Stop:   npm.cmd run phone -- stop');
}

function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timeout));
}

function checkHotReloadSocket(publicUrl, wsToken) {
  if (typeof WebSocket === "undefined") {
    throw new Error("This Node version cannot run the hot-reload WebSocket check.");
  }
  const socketUrl = new URL(publicUrl);
  socketUrl.protocol = socketUrl.protocol === "https:" ? "wss:" : "ws:";
  socketUrl.pathname = "/";
  socketUrl.search = "";
  socketUrl.searchParams.set("token", wsToken);

  return new Promise((resolveConnected, rejectConnected) => {
    const socket = new WebSocket(socketUrl, "vite-hmr");
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      try {
        socket.close();
      } catch {
        // The connection already closed.
      }
      if (error) rejectConnected(error);
      else resolveConnected();
    };
    const timeout = setTimeout(() => finish(new Error("The hot-reload WebSocket did not connect within 10 seconds.")), 10_000);
    socket.addEventListener("message", (event) => {
      if (String(event.data).includes('"type":"connected"')) finish();
    });
    socket.addEventListener("error", () => finish(new Error("The hot-reload WebSocket connection failed.")));
    socket.addEventListener("close", () => {
      if (!settled) finish(new Error("The hot-reload WebSocket closed before Vite confirmed the connection."));
    });
  });
}

async function runWorker(expectedSessionId) {
  ensureRuntimeDir();
  const session = readJson(sessionPath);
  if (!session || session.id !== expectedSessionId || !session.token) {
    throw new Error("The phone preview worker could not find its matching session.");
  }

  let vite = null;
  let tunnel = null;
  let stopping = false;
  let stopPoll = null;
  let heartbeat = null;
  let finishWorker;
  const finished = new Promise((resolveFinished) => {
    finishWorker = resolveFinished;
  });

  const finish = async (status, message) => {
    if (stopping) return;
    stopping = true;
    if (stopPoll) clearInterval(stopPoll);
    if (heartbeat) clearInterval(heartbeat);
    terminateChild(tunnel);
    terminateChild(vite);
    mergeState(session.id, {
      status,
      message,
      updatedAt: new Date().toISOString(),
      vitePid: null,
      tunnelPid: null
    });
    rmSync(stopPath, { force: true });
    await delay(150);
    finishWorker();
  };

  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => void finish("stopped", `Phone preview stopped after ${signal}.`));
  }
  process.on("uncaughtException", (error) => {
    logLine("worker", error.stack ?? error.message);
    void finish("error", error.message);
  });
  process.on("unhandledRejection", (error) => {
    const message = error instanceof Error ? error.stack ?? error.message : String(error);
    logLine("worker", message);
    void finish("error", message);
  });

  mergeState(session.id, {
    status: "starting",
    workerPid: process.pid,
    heartbeatAt: new Date().toISOString(),
    message: "Starting the local Vite server...",
    updatedAt: new Date().toISOString()
  });
  logLine("worker", `Starting session ${session.id} on local port ${session.port}.`);
  heartbeat = setInterval(() => {
    mergeState(session.id, { heartbeatAt: new Date().toISOString() });
  }, 5_000);

  const viteBin = join(projectRoot, "node_modules", "vite", "bin", "vite.js");
  if (!existsSync(viteBin)) {
    await finish("error", 'Vite is not installed. Run "npm.cmd install" first.');
    await finished;
    return;
  }

  vite = spawn(process.execPath, [viteBin, "--host", "127.0.0.1", "--port", String(session.port), "--strictPort"], {
    cwd: projectRoot,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      PHONE_PREVIEW_TOKEN: session.token,
      PORT: String(session.port)
    }
  });
  pipeChildOutput(vite, "vite");
  mergeState(session.id, { vitePid: vite.pid ?? null });
  vite.once("error", (error) => void finish("error", `Vite could not start: ${error.message}`));
  vite.once("exit", (code) => {
    if (!stopping) void finish("error", `Vite exited unexpectedly with code ${code ?? "unknown"}.`);
  });

  try {
    await waitForLocalVite(session.port, session.token, 15_000);
  } catch (error) {
    await finish("error", error instanceof Error ? error.message : String(error));
    await finished;
    return;
  }

  const cloudflared = findCloudflared();
  if (!cloudflared) {
    await finish("error", "cloudflared.exe is missing from the project folder and cloudflared is not on PATH.");
    await finished;
    return;
  }

  mergeState(session.id, {
    message: "Vite is ready; requesting the HTTPS tunnel...",
    updatedAt: new Date().toISOString()
  });
  const tunnelArguments = [
    "tunnel",
    "--url",
    `http://127.0.0.1:${session.port}`,
    "--no-autoupdate",
    "--ha-connections",
    "1"
  ];
  const requestedTunnelProtocol = process.env.PHONE_PREVIEW_TUNNEL_PROTOCOL?.trim();
  if (requestedTunnelProtocol) tunnelArguments.push("--protocol", requestedTunnelProtocol);
  tunnel = spawn(
    cloudflared,
    tunnelArguments,
    { cwd: projectRoot, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }
  );
  mergeState(session.id, { tunnelPid: tunnel.pid ?? null });

  let tunnelText = "";
  let assignedPublicUrl = "";
  let tunnelRegistered = false;
  let readinessVerificationStarted = false;
  const verifyTunnelReadiness = () => {
    if (!assignedPublicUrl || !tunnelRegistered || readinessVerificationStarted) return;
    readinessVerificationStarted = true;
    const previewUrl = buildPreviewUrl(assignedPublicUrl, session.token);
    mergeState(session.id, {
      publicUrl: assignedPublicUrl,
      url: previewUrl,
      message: "The tunnel is connected; verifying public access...",
      updatedAt: new Date().toISOString()
    });
    void waitForPublicPreview(assignedPublicUrl, session.token, 20_000)
      .then(() => {
        if (stopping) return;
        mergeState(session.id, {
          status: "ready",
          message: "The authenticated phone preview is ready.",
          updatedAt: new Date().toISOString()
        });
        logLine("worker", `Phone URL ready: ${assignedPublicUrl}/?phonePreview=[hidden]&cloud=false&localSave=off`);
      })
      .catch((error) => {
        if (stopping) return;
        void finish("error", `The tunnel connected but its public health check failed: ${error instanceof Error ? error.message : String(error)}`);
      });
  };
  const inspectTunnelOutput = (source, chunk) => {
    const text = chunk.toString();
    appendLog(source, text);
    tunnelText = `${tunnelText}${text}`.slice(-20_000);
    const match = tunnelText.match(tunnelUrlPattern);
    if (match) assignedPublicUrl = match[0];
    if (tunnelText.includes("Registered tunnel connection")) tunnelRegistered = true;
    verifyTunnelReadiness();
  };
  tunnel.stdout?.on("data", (chunk) => inspectTunnelOutput("cloudflared", chunk));
  tunnel.stderr?.on("data", (chunk) => inspectTunnelOutput("cloudflared", chunk));
  tunnel.once("error", (error) => void finish("error", `cloudflared could not start: ${error.message}`));
  tunnel.once("exit", (code) => {
    if (!stopping) void finish("error", `The HTTPS tunnel exited unexpectedly with code ${code ?? "unknown"}.`);
  });

  stopPoll = setInterval(() => {
    if (!existsSync(stopPath)) return;
    const requestedSession = readFileSync(stopPath, "utf8").trim();
    if (!requestedSession || requestedSession === session.id || requestedSession === "stop") {
      void finish("stopped", "Phone preview stopped normally.");
    }
  }, 500);

  await finished;
}

function waitForLocalVite(port, token, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolveReady, rejectReady) => {
    const attempt = () => {
      const request = httpRequest(
        {
          hostname: "127.0.0.1",
          port,
          path: "/__phone-preview/health",
          method: "GET",
          headers: { "x-abiogenesis-preview-token": token },
          timeout: 1_500
        },
        (response) => {
          response.resume();
          if (response.statusCode === 200) {
            resolveReady();
            return;
          }
          retry(`Vite health check returned HTTP ${response.statusCode ?? "unknown"}.`);
        }
      );
      request.on("timeout", () => request.destroy(new Error("Vite health check timed out.")));
      request.on("error", (error) => retry(error.message));
      request.end();
    };
    const retry = (lastMessage) => {
      if (Date.now() >= deadline) {
        rejectReady(new Error(`Vite did not become ready on port ${port}: ${lastMessage}`));
        return;
      }
      setTimeout(attempt, 250);
    };
    attempt();
  });
}

async function waitForPublicPreview(publicUrl, token, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastMessage = "no response";
  while (Date.now() < deadline) {
    try {
      const response = await fetchWithTimeout(
        `${publicUrl}/__phone-preview/health`,
        { headers: { "x-abiogenesis-preview-token": token } },
        3_000
      );
      if (response.status === 200) return;
      lastMessage = `HTTP ${response.status}`;
    } catch (error) {
      lastMessage = error instanceof Error ? error.message : String(error);
    }
    await delay(350);
  }
  throw new Error(lastMessage);
}

function buildPreviewUrl(publicUrl, token) {
  const previewUrl = new URL(publicUrl);
  previewUrl.searchParams.set("phonePreview", token);
  previewUrl.searchParams.set("cloud", "false");
  previewUrl.searchParams.set("localSave", "off");
  previewUrl.searchParams.set("phoneLandscape", "true");
  return previewUrl.toString();
}

function withLandscapeMode(url) {
  const previewUrl = new URL(url);
  previewUrl.searchParams.set("phoneLandscape", "true");
  return previewUrl.toString();
}

function pipeChildOutput(child, source) {
  child.stdout?.on("data", (chunk) => appendLog(source, chunk.toString()));
  child.stderr?.on("data", (chunk) => appendLog(source, chunk.toString()));
}

function appendLog(source, text) {
  ensureRuntimeDir();
  const normalized = text.replace(/\r\n/gu, "\n");
  for (const line of normalized.split("\n")) {
    if (line) appendFileSync(logPath, `[${new Date().toISOString()}] [${source}] ${line}\n`, "utf8");
  }
}

function logLine(source, message) {
  appendLog(source, `${message}\n`);
}

function findCloudflared() {
  const localNames = process.platform === "win32" ? ["cloudflared.exe"] : ["cloudflared"];
  for (const name of localNames) {
    const candidate = join(projectRoot, name);
    if (existsSync(candidate)) return candidate;
  }
  return "cloudflared";
}

function terminateChild(child) {
  if (!child || child.exitCode !== null || child.killed) return;
  try {
    child.kill();
  } catch {
    // The process already ended.
  }
}

function terminateProcess(pid) {
  if (!isProcessAlive(pid)) return;
  try {
    process.kill(pid);
  } catch {
    // The process already ended.
  }
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function isManagedWorkerAlive(state) {
  if (!state || !isProcessAlive(state.workerPid)) return false;
  const lastContact = Date.parse(state.heartbeatAt ?? state.updatedAt ?? state.startedAt ?? "");
  return Number.isFinite(lastContact) && Date.now() - lastContact < 30_000;
}

async function selectPort(rawPort) {
  if (rawPort !== undefined && rawPort !== "") {
    const requestedPort = parsePort(rawPort);
    if (!(await canBindPort(requestedPort))) {
      throw new Error(`PHONE_PREVIEW_PORT ${requestedPort} is already in use.`);
    }
    return requestedPort;
  }

  for (let port = defaultPort; port < defaultPort + 20; port += 1) {
    if (await canBindPort(port)) return port;
  }
  throw new Error(`Could not find an open preview port from ${defaultPort} through ${defaultPort + 19}.`);
}

function parsePort(rawPort) {
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`PHONE_PREVIEW_PORT must be an integer from 1 to 65535; received "${rawPort}".`);
  }
  return port;
}

function canBindPort(port) {
  return new Promise((resolveAvailable) => {
    const server = createNetServer();
    server.unref();
    server.once("error", () => resolveAvailable(false));
    server.listen({ host: "127.0.0.1", port, exclusive: true }, () => {
      server.close(() => resolveAvailable(true));
    });
  });
}

function ensureRuntimeDir() {
  mkdirSync(runtimeDir, { recursive: true });
}

function readState() {
  return readJson(statePath);
}

function writeState(state) {
  writeJson(statePath, state);
}

function mergeState(sessionId, patch) {
  const current = readState();
  if (!current || current.sessionId !== sessionId) return;
  writeState({ ...current, ...patch });
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

function writeJson(path, value) {
  ensureRuntimeDir();
  const temporaryPath = `${path}.${process.pid}.tmp`;
  writeFileSync(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  try {
    renameSync(temporaryPath, path);
  } catch {
    rmSync(path, { force: true });
    renameSync(temporaryPath, path);
  }
}

function delay(milliseconds) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));
}
