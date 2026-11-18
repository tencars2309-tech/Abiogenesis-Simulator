# Living Wallpaper Lab

A browser-based abiogenesis and evolution simulator built with Vite, TypeScript, and HTML Canvas.

## Run Normal Mode

```powershell
npm.cmd run dev
```

Open:

```text
http://127.0.0.1:5173/
```

In local dev mode, **Save Snapshot**, **Load Snapshot**, and autosave write through the Vite server to a persistent PC file at:

```text
%LOCALAPPDATA%\AbiogenesisWallpaper\saves\latest_save.json
```

That save is loaded automatically the next time you start the app from `npm.cmd run dev`.
The Lab panel also includes **Save Games**, where you can save a named file or leave the name blank for an automatic simulation name, then open any saved file from the scrollable list.

## Run Wallpaper Mode

Wallpaper mode is enabled with a URL parameter:

```text
http://127.0.0.1:5173/?wallpaper=true
```

You can also click **Launch Wallpaper Mode** in the Lab panel. That saves the current world, reloads into `?wallpaper=true`, and uses a clean wallpaper preset.

Useful options:

```text
http://127.0.0.1:5173/?wallpaper=true&fps=30&hud=false&lowPower=true
```

- `fps`: render cap from 1 to 60. Default is `30`. Simulation time uses a separate 60-tick fixed clock, so monitor refresh rate does not change evolution speed.
- `hud`: subtle wallpaper HUD. Default is `true`; use `hud=false` to hide it.
- `lowPower`: disables extra render effects. Default is `false`.
- `seedCells`: number of starter cells if no saved world has cells. Default is `8`.

## Production Preview

```powershell
npm.cmd run build
npm.cmd run preview
```

Open:

```text
http://127.0.0.1:4173/?wallpaper=true
```

## Lively Wallpaper

Recommended setup:

1. Run `npm.cmd run build`.
2. Run `npm.cmd run preview`.
3. In Lively Wallpaper, add a webpage wallpaper.
4. Use this URL:

```text
http://127.0.0.1:4173/?wallpaper=true&fps=30&lowPower=true&hud=false
```

For editing sessions, you can also point Lively at the Vite dev server:

```text
http://127.0.0.1:5173/?wallpaper=true&fps=30&lowPower=true&hud=false
```

The built app uses relative asset paths, so opening `dist/index.html?wallpaper=true` may work in simple local-file hosts, but the localhost preview server is more reliable for browser storage and image assets.

If the wallpaper is served from Render, do not rely on clicking **Launch Wallpaper Mode** inside Lively as the permanent setup. Lively reopens the URL saved in its wallpaper settings after Windows restarts, so configure Lively with the final wallpaper URL directly:

```text
https://your-render-app.onrender.com/?wallpaper=true&cloud=true&fps=30&lowPower=true&hud=false
```

Using `cloud=true` makes Lively a viewer of the Render-hosted simulation instead of a separate browser-local simulation. Browser saves from Chrome, Codex, and Lively do not port between each other automatically.

If you want the Render page to run the simulation in Lively but save the world to files on this PC, run the local save bridge below and use:

```text
https://your-render-app.onrender.com/?wallpaper=true&cloud=false&localSave=true&fps=30&lowPower=true&hud=false
```

## Cloud Persistent Wallpaper

Cloud persistent mode runs Abiogenesis in a small always-on Node server. The wallpaper page becomes a viewer that pulls live snapshots from that server, so the ecology can keep evolving when your desktop is off or Lively reloads.

Local smoke test:

```powershell
npm.cmd run build:cloud
npm.cmd run start:cloud
```

Open:

```text
http://127.0.0.1:8787/?wallpaper=true&cloud=true&hud=false
```

Useful cloud runner environment variables:

- `PORT`: web server port. Default `8787`.
- `DATA_DIR`: persistent save/log directory. Default `abiogenesis-cloud-state` locally, `/data` in Docker.
- `CLOUD_TICKS_PER_SECOND`: headless sim speed. Default `20`.
- `CLOUD_AUTOSAVE_MS`: save interval. Default `60000`.
- `CLOUD_STATS_LOG_MS`: stats log interval. Default `60000`.
- `CLOUD_MAX_STATS_LOG_BYTES`: rotate `stats.jsonl` after this size. Default `5000000`; one previous log is retained as `stats.jsonl.1`.
- `CLOUD_SEED_CELLS`: starter cells if no save exists. Default `8`.
- `CLOUD_ADMIN_TOKEN`: optional bearer token for admin endpoints.

Public viewer URL:

```text
https://your-cloud-host.example/?wallpaper=true&cloud=true&hud=false
```

When hosted on a non-local HTTP(S) origin, the app will also accept `cloud=auto` and try the same-origin cloud snapshot endpoint before falling back to browser-local wallpaper mode:

```text
https://your-cloud-host.example/?wallpaper=true&cloud=auto&hud=false
```

Health/snapshot endpoints:

```text
https://your-cloud-host.example/api/health
https://your-cloud-host.example/api/render-snapshot
```

Docker deployment:

```powershell
docker build -t abiogenesis-cloud .
docker run --name abiogenesis-cloud -p 8787:8787 -v abiogenesis-data:/data abiogenesis-cloud
```

For Fly.io, Railway, Render, or a VPS, deploy the included `Dockerfile` and make sure the `/data` volume/path is persistent. Without persistent storage, the cloud sim will still run, but it will restart from scratch whenever the host restarts the container.

On Render, mount a persistent disk at `/data` to match the Dockerfile default. You can verify the running service sees a save file by opening `/api/health` and checking `save.exists`, `save.bytes`, and `save.modifiedAt`.

## PC Local Save Bridge

The browser cannot write directly to arbitrary local files, so PC-local saves use a small localhost bridge. It listens only on `127.0.0.1` by default and writes JSON saves to:

```text
%LOCALAPPDATA%\AbiogenesisWallpaper\saves\latest_save.json
```

When running from this repo with `npm.cmd run dev` or `npm.cmd run preview`, the Vite server now provides the same local-save endpoints automatically. You only need the standalone bridge for pages served from somewhere else, such as a Render-hosted URL opened in Lively.

Build and run it:

```powershell
npm.cmd run build:local-save
npm.cmd run start:local-save
```

Use this Lively URL when the wallpaper page should save and boot from the PC file:

```text
https://your-render-app.onrender.com/?wallpaper=true&cloud=false&localSave=true&fps=30&lowPower=true&hud=false
```

Useful local save options:

- `localSave=true`: load from the PC save bridge on boot and autosave to it.
- `localSaveEndpoint`: bridge base URL. Default `http://127.0.0.1:8791`.
- `LOCAL_SAVE_DIR`: override the bridge save directory.
- `LOCAL_SAVE_PORT`: override the bridge port. Default `8791`.

Health/latest endpoints:

```text
http://127.0.0.1:8791/api/local-save/health
http://127.0.0.1:8791/api/local-save/latest
http://127.0.0.1:8791/api/local-save/saves
```

To make this survive Windows restarts, start the bridge at login with Task Scheduler or a startup shortcut, then let Lively open the wallpaper URL above.

## Phone Preview (Recommended)

The phone preview runs the real development build in the phone browser through a private-link HTTPS tunnel. It hot-reloads as Codex edits files, works over cellular or another Wi-Fi network, and does not need the live-control bridge or a publisher tab.

Start it with one command:

```powershell
npm.cmd run phone
```

The command starts Vite and `cloudflared` in the background, waits for both, and prints one clickable phone URL. The URL contains a random access token; the first visit exchanges it for a secure browser cookie and removes the token from the address bar. The preview explicitly runs the simulation in the phone browser, uses a landscape canvas when the phone is held horizontally, and keeps its test state separate from the PC wallpaper save. Keep the URL private while the preview is running.

Useful lifecycle commands:

```powershell
npm.cmd run phone -- status
npm.cmd run phone -- check
npm.cmd run phone -- restart
npm.cmd run phone -- logs
npm.cmd run phone -- stop
```

When working from Codex mobile, simply ask: **“Start the phone preview and give me the link.”** Codex can run the command on this PC and return the URL for you to tap. Later edits appear in the phone browser through Vite hot reload; refresh manually if the phone suspended the tab.

The PC must remain awake and online. The free Cloudflare quick-tunnel URL remains valid while this preview process is running and changes after a restart. Runtime state and logs live in the git-ignored `.phone-preview` folder. No Cloudflare account is required.

The launcher lets `cloudflared` automatically choose QUIC with HTTP/2 fallback. If the quick tunnel reconnects while a phone is loading the page, the built-in recovery screen waits for the health endpoint and reloads the app instead of leaving raw HTML behind. Set `PHONE_PREVIEW_TUNNEL_PROTOCOL` only when manually diagnosing a transport-specific problem.

## Advanced Live View And Codex Commands

Live-control mode lets one browser tab on this PC own the simulation while your phone watches it over the same Wi-Fi network. For cellular/off-Wi-Fi viewing, the bridge can also run the authoritative simulation itself so the feed keeps moving when Chrome backgrounds or throttles a tab. Codex mobile can then send commands by running the local helper on this PC.

Build and start the bridge:

```powershell
npm.cmd run build:live-control
npm.cmd run start:live-control
```

For phone/cellular viewing, start the bridge in headless authority mode:

```powershell
$env:LIVE_CONTROL_HEADLESS="true"
$env:LIVE_CONTROL_SEED_CELLS="90"
$env:LIVE_CONTROL_MAX_CELLS="120"
$env:LIVE_CONTROL_MAX_FOOD="50"
$env:LIVE_CONTROL_SNAPSHOT_MS="2000"
npm.cmd run start:live-control
```

In another terminal, start Vite on the LAN:

```powershell
npm.cmd run dev:lan
```

Open the authoritative simulation tab on this PC:

```text
http://127.0.0.1:5173/?liveControl=host&liveBridgeEndpoint=http://127.0.0.1:8792
```

Find this PC's Wi-Fi/LAN IPv4 address, then open this URL on your phone:

```text
http://<PC_LAN_IP>:5173/?wallpaper=true&cloud=true&cloudSnapshot=/api/live/snapshot&cloudIntervalMs=2000&cloudEntityScale=3&lowPower=true&hud=true&fps=12
```

For image-frame streaming, run the bridge in normal browser-tab mode, then open a local publisher tab on this PC:

```text
http://127.0.0.1:5173/?wallpaper=true&liveControl=host&liveBridgeEndpoint=http://127.0.0.1:8792&framePublisher=true&framePrimary=true&framePublisherId=phone-replay&frameSource=canvas&framePublishMs=83&frameWidth=960&frameHeight=540&frameQuality=0.72&frameMime=webp&timerLoop=true&fps=24&lowPower=false&hud=false&seedCells=90
```

Then open the image-only phone viewer:

```text
http://<PC_LAN_IP>:5173/?wallpaper=true&frameViewer=true&frameEndpoint=/api/live/frame&frameIntervalMs=250&phoneLandscape=true&hud=false
```

To make a short downloadable replay from the PC-rendered frames instead of streaming or running the simulation on the phone:

```powershell
npm.cmd run sim:command -- record 60
```

When the recording finishes, open the latest replay on the phone:

```text
http://<PC_LAN_IP>:5173/api/live/clip
```

For the most faithful replay, launch the publisher Chrome window with remote debugging and use the screenshot recorder helper:

```powershell
$url = "http://127.0.0.1:5173/?wallpaper=true&liveControl=host&liveBridgeEndpoint=http://127.0.0.1:8792&timerLoop=true&fps=30&lowPower=false&hud=false&seedCells=120"
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --user-data-dir="$PWD\.codex-live-chrome-smooth-profile" --remote-debugging-port=9226 --remote-allow-origins=* --no-first-run --no-default-browser-check --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --window-size=1280,720 --new-window $url
```

```powershell
npm.cmd run sim:record -- 60 30 --port 9226 --bitrate 8000000
```

Useful command helper examples:

```powershell
npm.cmd run sim:command -- pulse-vents
npm.cmd run sim:command -- volcanic-event
npm.cmd run sim:command -- seed 5
npm.cmd run sim:command -- pause
npm.cmd run sim:command -- resume
npm.cmd run sim:command -- speed 5
npm.cmd run sim:command -- record 60
npm.cmd run sim:command -- record 30 12
npm.cmd run sim:record -- 60 30 --port 9226 --bitrate 8000000
npm.cmd run sim:command -- predator
npm.cmd run sim:command -- parasite
npm.cmd run sim:command -- raw "{\"type\":\"setVentOutput\",\"value\":3}"
```

Useful live-control options:

- `LIVE_CONTROL_PORT`: bridge port. Default `8792`.
- `LIVE_CONTROL_HOST`: bridge host. Default `0.0.0.0` so phones on the LAN can read snapshots.
- `LIVE_CONTROL_HEADLESS`: run the authoritative simulation inside the bridge instead of relying on a foreground browser tab. Default `false`.
- `LIVE_CONTROL_SEED_CELLS`: starter cells for headless mode. Default `64`.
- `LIVE_CONTROL_MAX_CELLS`: max protocells included in each headless phone snapshot. Default `220`.
- `LIVE_CONTROL_MAX_FOOD`: max food particles included in each headless phone snapshot. Default `120`.
- `LIVE_CONTROL_MAX_RECORDING_BUFFER_BYTES`: memory cap for frame-based replay capture. Default `48000000`.
- `LIVE_CONTROL_SNAPSHOT_MS`: headless snapshot publish interval. Default `1000`.
- `liveSnapshotMs`: host-tab snapshot publish interval. Default `1000`.
- `liveCommandMs`: host-tab command poll interval. Default `350`.
- `liveMaxCells`: max protocells included in each phone snapshot. Default `220`.
- `liveMaxFood`: max food particles included in each phone snapshot. Default `120`.
- `liveCompact`: compact the phone snapshot by stripping detailed membrane data and rounding coordinates. Default `true`.
- `liveEmitters`: include detailed food emitter and bottom seep metadata in phone snapshots. Default `false`.
- `cloudEntityScale`: draw streamed cells and food larger in the phone viewer. Default `2.75` in wallpaper cloud mode.
- `cloudIntervalMs`: phone snapshot fetch interval. Use `2000` for public tunnel/cellular viewing; lower it only if the phone is handling the stream smoothly.
- `framePublisher=true`: render a fixed-size compressed image frame on this PC and publish it to the bridge.
- `framePrimary=true` / `framePublisherId`: make this publisher tab the active frame source so old tabs are ignored.
- `timerLoop=true`: use a timer-driven wallpaper loop for the dedicated publisher tab so recordings continue when `requestAnimationFrame` would be throttled.
- `frameViewer=true`: make the phone page display the latest published image frame instead of rendering JSON entities.
- `frameWidth` / `frameHeight`: frame publisher output size. Default `640x360`.
- `framePublishMs`: image publish cadence. Default `250`; use `83` for up to 12 fps when the PC/browser can keep up.
- `frameMime`: frame image format. Defaults to `webp`; `jpeg` can encode faster for replay captures.
- `frameSource=canvas`: capture the already-rendered laptop canvas for replay frames instead of re-rendering into an offscreen canvas.
- `frameIntervalMs`: phone image refresh cadence. Default `250`.
- `/api/live/clip`: latest self-contained replay page generated from buffered PC-rendered frames.

Security notes: LAN devices normally read `/api/live/snapshot` through Vite on port `5173`, while snapshot publishing, command queueing, and command polling remain loopback-only on the bridge. If Windows Firewall prompts for Node/Vite, allow private-network access so your phone can load the viewer.

## Saves And Logs

Local `npm.cmd run dev` and `npm.cmd run preview` sessions save snapshots to the PC filesystem first, then keep browser `localStorage` as a fallback.

PC local save files:

- Latest save: `%LOCALAPPDATA%\AbiogenesisWallpaper\saves\latest_save.json`
- Rolling autosaves: `%LOCALAPPDATA%\AbiogenesisWallpaper\saves\autosave_1.json`, `autosave_2.json`, `autosave_3.json`
- Named save games: `%LOCALAPPDATA%\AbiogenesisWallpaper\saves\save_*.json`

Browser fallback saves and wallpaper logs are stored in `localStorage`.

- Latest save: `abiogenesis.latest_save.json`
- Rolling autosaves: `abiogenesis.autosave_1.json`, `abiogenesis.autosave_2.json`, `abiogenesis.autosave_3.json`
- Wallpaper stats log: `abiogenesis.wallpaper_stats_log.json`

Startup compares valid browser, rolling-autosave, interrupted-write, and PC snapshots by `savedAt` and opens the newest one. Corrupt candidates are preserved for diagnosis, while quota recovery evicts only the oldest valid rotating autosave. Simulation RNG and transient emission/timer cursors are saved too, so a resumed run continues exactly from its saved state.

Autosave runs every 60 seconds and also runs on page unload when the browser allows it. Wallpaper stats logs include runtime, tick count, population, species count, food particles, predator count, parasite count, births, and deaths.

In wallpaper mode, autosave is more aggressive: it saves every 15 seconds and also saves when the page is hidden, frozen, unloaded, or moved away from by the wallpaper host. This is meant to survive Lively Wallpaper reloading its webview. Use the same exact URL/origin each time, because browser storage is separate for `127.0.0.1:5173`, `127.0.0.1:4173`, `localhost`, and local `file://` launches.

Cloud runner saves are stored on the server filesystem instead:

- Latest save: `${DATA_DIR}/latest_save.json`
- Rolling autosaves: `${DATA_DIR}/autosave_1.json`, `${DATA_DIR}/autosave_2.json`, `${DATA_DIR}/autosave_3.json`
- Stats log: `${DATA_DIR}/stats.jsonl`

PC local save bridge files are stored on the computer running Lively:

- Latest save: `${LOCAL_SAVE_DIR}/latest_save.json`
- Rolling autosaves: `${LOCAL_SAVE_DIR}/autosave_1.json`, `${LOCAL_SAVE_DIR}/autosave_2.json`, `${LOCAL_SAVE_DIR}/autosave_3.json`

## Verification

```powershell
npm.cmd test
npm.cmd run test:soak
npm.cmd run build
```

The core suite covers frame-rate-independent timing, transactional load rejection, predation ordering, exact save/resume continuation, full phylogeny retention, bounded archived relationship data, and finite-state invariants. The soak variant runs 3,000 simulation ticks and reloads a 10,000-species archive.

## Project Shape

- `src/abiogenesis/sim.ts` contains the active simulation rules.
- `src/renderer.ts` contains canvas rendering.
- `src/ui.ts` owns lab panel controls and stats.
- `src/main.ts` wires startup, animation, wallpaper mode, and persistence.
- `src/abiogenesis/save.ts` owns snapshot save/load and wallpaper stats logging.
- `server/cloud-runner.ts` runs the headless cloud simulation and serves the wallpaper viewer.
