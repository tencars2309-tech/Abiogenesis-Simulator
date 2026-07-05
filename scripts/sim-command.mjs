const DEFAULT_ENDPOINT = "http://127.0.0.1:8792";

const rawArgs = process.argv.slice(2);
const { endpoint, args } = parseEndpointArg(rawArgs);

if (args.length === 0 || args[0] === "help" || args[0] === "--help" || args[0] === "-h") {
  printHelp();
  process.exit(0);
}

const command = parseCommandArgs(args);
const requestPath = command.__liveRequest === "record" ? "/api/live/record" : "/api/live/command";
const requestBody = command.__liveRequest === "record"
  ? { durationMs: command.durationMs, fps: command.fps }
  : command;

const response = await fetch(`${endpoint}${requestPath}`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(requestBody)
});

const text = await response.text();
let payload;
try {
  payload = JSON.parse(text);
} catch {
  payload = { raw: text };
}

if (!response.ok) {
  console.error(`[Abiogenesis command] Bridge rejected command: HTTP ${response.status}`);
  console.error(JSON.stringify(payload, null, 2));
  process.exit(1);
}

if (command.__liveRequest === "record") {
  console.info(
    `[Abiogenesis recording] queued #${payload.recording?.id ?? "?"}: ${Math.round((command.durationMs ?? 0) / 1000)}s at ${command.fps}fps`
  );
} else {
  console.info(`[Abiogenesis command] queued #${payload.command?.id ?? "?"}: ${JSON.stringify(command)}`);
}

function parseEndpointArg(values) {
  const args = [];
  let endpoint = process.env.LIVE_CONTROL_ENDPOINT ?? DEFAULT_ENDPOINT;

  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value === "--endpoint") {
      const next = values[index + 1];
      if (!next) throw new Error("--endpoint requires a URL.");
      endpoint = next;
      index += 1;
      continue;
    }
    if (value.startsWith("--endpoint=")) {
      endpoint = value.slice("--endpoint=".length);
      continue;
    }
    args.push(value);
  }

  return { endpoint: normalizeEndpoint(endpoint), args };
}

function parseCommandArgs(args) {
  const verb = normalizeVerb(args[0]);

  if (verb === "raw" || verb === "json") {
    return parseRawJson(args.slice(1).join(" "));
  }
  if (args[0].trim().startsWith("{")) {
    return parseRawJson(args.join(" "));
  }

  switch (verb) {
    case "record":
    case "recording":
    case "clip":
      return {
        __liveRequest: "record",
        durationMs: parseDurationMs(args[1] ?? "60"),
        fps: Math.max(1, Math.min(60, Math.round(args[2] === undefined ? 12 : parseNumberArg(args[2], "recording fps"))))
      };
    case "pulse":
    case "pulsevents":
    case "pulsevent":
    case "vents":
      return { type: "pulseVents" };
    case "volcano":
    case "volcanic":
    case "volcanicevent":
      return { type: "triggerVolcanicEvent" };
    case "seed":
    case "cells":
    case "protocells":
      return { type: "seedProtocells", count: parseNumberArg(args[1] ?? "1", "seed count") };
    case "pause":
      return { type: "setPaused", value: true };
    case "resume":
    case "play":
    case "unpause":
      return { type: "setPaused", value: false };
    case "speed":
      return { type: "setSimulationSpeed", value: parseNumberArg(args[1], "speed") };
    case "ventoutput":
    case "vent":
      return { type: "setVentOutput", value: parseNumberArg(args[1], "vent output") };
    case "swell":
    case "oceanswell":
      return { type: "setOceanSwell", value: parseNumberArg(args[1], "ocean swell") };
    case "current":
    case "bottomcurrent":
      return { type: "setBottomCurrentStrength", value: parseNumberArg(args[1], "bottom current") };
    case "eddy":
      return { type: "setEddyStrength", value: parseNumberArg(args[1], "eddy strength") };
    case "mutation":
    case "mutations":
      return { type: "setMutationRate", value: parseNumberArg(args[1], "mutation rate") };
    case "innovation":
    case "jump":
    case "jumprate":
      return { type: "setInnovationRate", value: parseNumberArg(args[1], "innovation rate") };
    case "food":
    case "clearfood":
      return { type: "clearFood" };
    case "clearcells":
    case "clearprotocells":
      return { type: "clearProtocells" };
    case "carnivory":
    case "predator":
    case "seedcarnivory":
    case "seedpredator":
      return { type: "seedCarnivory" };
    case "rhythm":
    case "movement":
    case "seedrhythm":
      return { type: "seedRhythmicMovement" };
    case "shell":
    case "wall":
    case "seedshell":
      return { type: "seedCellWall" };
    case "jaw":
    case "breach":
    case "seedjaw":
      return { type: "seedLyticBreach" };
    case "parasite":
    case "seedparasite":
      return { type: "seedParasitism" };
    default:
      throw new Error(`Unknown simulation command: ${args[0]}. Run "npm run sim:command -- help" for examples.`);
  }
}

function parseDurationMs(value) {
  const normalized = String(value).trim().toLowerCase();
  const multiplier = normalized.endsWith("ms") ? 1 : normalized.endsWith("m") ? 60_000 : 1000;
  const numeric = normalized.replace(/ms$|s$|m$/g, "");
  const parsed = Number(numeric);
  if (!Number.isFinite(parsed)) throw new Error("recording duration must be a finite number.");
  return Math.max(1_000, Math.min(300_000, Math.round(parsed * multiplier)));
}

function parseRawJson(value) {
  if (!value.trim()) throw new Error("raw/json requires an AbiogenesisCommand JSON object.");
  const parsed = JSON.parse(value);
  if (!parsed || typeof parsed !== "object" || typeof parsed.type !== "string") {
    throw new Error("Raw command must be a JSON object with a string type.");
  }
  return parsed;
}

function parseNumberArg(value, label) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`${label} must be a finite number.`);
  return parsed;
}

function normalizeVerb(value) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function normalizeEndpoint(value) {
  return value.trim().replace(/\/+$/, "");
}

function printHelp() {
  console.info(`Abiogenesis live command helper

Usage:
  npm run sim:command -- pulse-vents
  npm run sim:command -- volcanic-event
  npm run sim:command -- seed 5
  npm run sim:command -- pause
  npm run sim:command -- resume
  npm run sim:command -- speed 5
  npm run sim:command -- record 60
  npm run sim:command -- record 30 12
  npm run sim:command -- predator
  npm run sim:command -- parasite
  npm run sim:command -- raw "{\\"type\\":\\"setVentOutput\\",\\"value\\":3}"

Options:
  --endpoint <url>   Bridge endpoint. Defaults to ${DEFAULT_ENDPOINT}.

Environment:
  LIVE_CONTROL_ENDPOINT can override the default endpoint.
`);
}
