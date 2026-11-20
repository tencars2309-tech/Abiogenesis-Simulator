# Living Wallpaper Lab: Abyss

A living deep-sea vent wallpaper. Single cells evolve from a real genome under real ecological pressure: vent chemistry, light, predators, parasites, colonies, symbiosis and deep time. Built with Vite, TypeScript and raw WebGL2. The design and job history are in `docs/UPSCALE_PLAN.md` and `docs/PROGRESS.md`.

## Quick start: the wallpaper

```powershell
npm.cmd install
npm.cmd run pack:lively                 # builds dist-lively/abyss-lively.zip
```

In Lively Wallpaper click **+** (Add wallpaper) and drop `dist-lively/abyss-lively.zip`. The Customize panel exposes glow, colour saturation, motion trails, evolution speed, frame-rate cap, daylight (your clock / fast sim days / always day), the calm zone for desktop icons, milestone captions, the deep-time readout and low power.

To start from your existing lab world instead of a fresh tank:

```powershell
node scripts/pack-lively.mjs --seed-save "$env:LOCALAPPDATA\AbiogenesisWallpaper\saves\latest_save.json"
```

The wallpaper is one self-contained file (`dist-wallpaper/index.html`, built by `npm.cmd run build:wallpaper`) that opens straight from disk: no server. The simulation runs in a Web Worker; the world saves to IndexedDB every 2 minutes and whenever the wallpaper is paused or hidden.

Press `L` on the wallpaper page (or use the corner "Lab" button, or `?lab=1`) to open the lab pane and change the running world: vents and flow, food, mutation and jump rates, population cap, render limits, look, seeding and resets.

Useful URL parameters when opening the file in a browser: `fps` (render cap, default 30), `speed` (sim speed), `daylight=clock|sim|off`, `captions=0`, `readout=1`, `lowPower=1`, `renderer=canvas` (old 2D renderer), `worker=false`, `seedCells=N` (fresh worlds; default 1), `fresh=1` (start a new world instead of loading the saved one), `environment=classic` (the old open seabed), look overrides `glow`, `saturation`, `trails` (0-100), and the cell level-of-detail limits `detailLimit` and `simpleLimit` (full membranes up to the first, simple discs up to the second, a low-resolution pixel field beyond).

### The terrarium

The wallpaper's world is a cross-section through a vent field with solid rock, so there are different places to live and different ways to earn a living in each:

| Place | What it offers |
|---|---|
| Sunlit shelf (left) | A high plateau that reaches into lit water. Little food, so light is the income. |
| Cliff cave (under the shelf's awning) | Shade and slack water. A small vent's plume pools under the roof: warm and reducing. |
| Smoker mound (centre) | Tall black smokers: hot, reductant-rich, strong jets, and a faint thermal glow that never sets. |
| Trench (half roofed) | The deepest pocket. Marine snow collects, and a cold seep leaks reductant without heat. |
| Alkaline terrace (right) | Pale carbonate towers under a rock flange: warm, gentle, hydrogen-rich, full of pores. Life begins here. |

A new world starts from one cell at an alkaline pore; if the lineage dies, life arises again in the pores. Rock blocks cells, food, currents, chemistry and light. A cell can only cling to walls and ceilings once its lineage has gained an adhesion gene (a holdfast: one mutation, a jump), and small mutations then tune how strong a current it can hold in. Two slow currents spread life from the terrace: smoker plumes draw deep water in toward the mound, and the upper water drifts toward the shelf, so a drifting cell is pulled to the mound, lifted, and dropped further left. The wallpaper holds the terrarium near 1,300 to 1,500 cells so the simulation keeps up with real time. Soft sediment lies on the seabed in the trench, the cave and between the alkaline towers; seeps and two small warm vents rise through it. A lineage that gains a burrow gene (another jump) can sink into it, out of the current and out of reach of predators that cannot dig as deep. The geometry is `src/world/terrariumGeometry.ts`; `node scripts/terrain-probe.mjs` prints where cells end up and the light and chemistry of each place.

### What is simulated

- **Classic flow physics**, frozen exactly as the original (pinned by a golden test). The terrarium runs the same flow model and then bends it around its rock.
- **Chemistry fields** at the flow-grid resolution: temperature, reductant from the vents, oxygen from the surface, dissolved organic carbon from life, plus a light gradient and day/night.
- **Genomes**: body, membrane, mutation-rate, receptor, flagella, motor, enzymes, walls, breach, parasite keys, adhesion, detox and a small sense-to-act controller network. Novelty comes from duplication and divergence, deletion, silencing, enzyme pathway switches and rare de-novo genes. Nothing is unlocked by script.
- **Metabolism**: grazing, chemosynthesis (reductant + oxidant), photosynthesis (releases oxygen), dissolved-carbon uptake, oxygen toxicity and detox, thermal optima.
- **Interactions**: graded predation, lock-and-key parasites, horizontal gene transfer, lysis into detritus, colonies with shared energy, rare endosymbiosis.
- **Habitat and deep time**: chimney pores as refuges, sediment decay, stromatolite mats, drifting vent activity, marine snow, spontaneous origin of life in pores.
- **Milestones** are detected, never caused, and shown as documentary captions.

### Checks

```powershell
npx tsc --noEmit
node scripts/run-core-tests.mjs          # includes the golden flow test
node scripts/evolve.mjs --smoke          # headless evolution gate
node scripts/evolve.mjs --seed 1 --ticks 100000 --out runs/seed1   # long headless run with metrics
node scripts/shot.mjs --url "file:///.../dist-wallpaper/index.html" --sizes 1920x1080 --at 10 --timing 5
```

## The lab (development UI)

The sections below describe the original lab UI and its tools, which still work for experiments.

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

- `fps`: render cap from 1 to 60. Default is `30`.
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

## Wallpaper build (Lively)

A lean, self-contained wallpaper (classic environment, no lab UI, no server needed):

```powershell
npm.cmd run build:wallpaper
```

This writes a single file, `dist-wallpaper/index.html`, with the script and CSS inlined, so it opens straight from disk. In Lively Wallpaper, add a wallpaper from a local file and pick `dist-wallpaper/index.html`. To pass options, use it as a webpage wallpaper with a `file:///` URL:

```text
file:///C:/path/to/wallpaper-simulator/dist-wallpaper/index.html?fps=30&lowPower=true&speed=1&seedCells=8
```

- `fps`: render frame cap, 1-60 (default 30). The sim always runs at 60 ticks/s x speed, whatever the frame rate.
- `lowPower`: cheaper rendering (default false).
- `speed`: sim speed multiplier, 0.25-25 (default: the saved world's speed, else 1).
- `seedCells`: cells seeded when the world has none (default 8).

Rendering and the sim pause while the page is hidden. The world is saved to IndexedDB (database `abiogenesis-wallpaper`, a current and a backup slot) every 2 minutes and when the page is hidden or closed, with a localStorage copy as a fallback. On the very first run it imports the lab's latest browser save (`abiogenesis.latest_save.json`) if the same browser origin has one; note that a `file://` page does not share storage with the `http://127.0.0.1` lab. For development, `npm run dev` also serves the wallpaper at `/wallpaper.html`.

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

## Phone Live View And Codex Commands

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

Autosave runs every 60 seconds and also runs on page unload when the browser allows it. Wallpaper stats logs include runtime, tick count, population, species count, food particles, predator count, parasite count, births, and deaths.

In wallpaper mode, autosave is more aggressive: it saves every 15 seconds and also saves when the page is hidden, frozen, unloaded, or moved away from by the wallpaper host. This is meant to survive Lively Wallpaper reloading its webview. Use the same exact URL/origin each time, because browser storage is separate for `127.0.0.1:5173`, `127.0.0.1:4173`, `localhost`, and local `file://` launches.

Cloud runner saves are stored on the server filesystem instead:

- Latest save: `${DATA_DIR}/latest_save.json`
- Rolling autosaves: `${DATA_DIR}/autosave_1.json`, `${DATA_DIR}/autosave_2.json`, `${DATA_DIR}/autosave_3.json`
- Stats log: `${DATA_DIR}/stats.jsonl`

PC local save bridge files are stored on the computer running Lively:

- Latest save: `${LOCAL_SAVE_DIR}/latest_save.json`
- Rolling autosaves: `${LOCAL_SAVE_DIR}/autosave_1.json`, `${LOCAL_SAVE_DIR}/autosave_2.json`, `${LOCAL_SAVE_DIR}/autosave_3.json`

## Project Shape

- `src/abiogenesis/sim.ts` contains the active simulation rules.
- `src/renderer.ts` contains canvas rendering.
- `src/ui.ts` owns lab panel controls and stats.
- `src/main.ts` wires startup, animation, wallpaper mode, and persistence.
- `src/abiogenesis/save.ts` owns snapshot save/load and wallpaper stats logging.
- `server/cloud-runner.ts` runs the headless cloud simulation and serves the wallpaper viewer.

## Screenshot harness

`scripts/shot.mjs` drives headless Chrome (Edge as a fallback) over the DevTools protocol with no npm dependencies. With the dev server running (`npm run dev`):

```sh
node scripts/shot.mjs                                  # 1920x1080 and 2560x1440 at 5 s and 30 s
node scripts/shot.mjs --sizes 1920x1080 --at 5 --timing 20
```

Options: `--url`, `--sizes WxH,...`, `--at 5,30` (seconds after load), `--out` (default `runs/shots/<timestamp>`), `--timing <seconds>` (rAF frame-interval p50/p95/max, fps and JS heap per size, written to `timing.json`), `--chrome <path>`. PNGs are named `<W>x<H>-<t>s.png`. Headless frame timings are for relative comparisons; absolute numbers differ from a visible Lively window.
