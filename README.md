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

## Saves And Logs

Snapshots and wallpaper logs are stored in browser `localStorage`.

- Latest save: `abiogenesis.latest_save.json`
- Rolling autosaves: `abiogenesis.autosave_1.json`, `abiogenesis.autosave_2.json`, `abiogenesis.autosave_3.json`
- Wallpaper stats log: `abiogenesis.wallpaper_stats_log.json`

Autosave runs every 60 seconds and also runs on page unload when the browser allows it. Wallpaper stats logs include runtime, tick count, population, species count, food particles, predator count, parasite count, births, and deaths.

In wallpaper mode, autosave is more aggressive: it saves every 15 seconds and also saves when the page is hidden, frozen, unloaded, or moved away from by the wallpaper host. This is meant to survive Lively Wallpaper reloading its webview. Use the same exact URL/origin each time, because browser storage is separate for `127.0.0.1:5173`, `127.0.0.1:4173`, `localhost`, and local `file://` launches.

Cloud runner saves are stored on the server filesystem instead:

- Latest save: `${DATA_DIR}/latest_save.json`
- Rolling autosaves: `${DATA_DIR}/autosave_1.json`, `${DATA_DIR}/autosave_2.json`, `${DATA_DIR}/autosave_3.json`
- Stats log: `${DATA_DIR}/stats.jsonl`

## Project Shape

- `src/abiogenesis/sim.ts` contains the active simulation rules.
- `src/renderer.ts` contains canvas rendering.
- `src/ui.ts` owns lab panel controls and stats.
- `src/main.ts` wires startup, animation, wallpaper mode, and persistence.
- `src/abiogenesis/save.ts` owns snapshot save/load and wallpaper stats logging.
- `server/cloud-runner.ts` runs the headless cloud simulation and serves the wallpaper viewer.
