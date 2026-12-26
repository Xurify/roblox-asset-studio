# placeview

See what a Roblox place looks like without Roblox Studio. It runs on Windows, macOS and Linux, including cloud machines and CI.

```
placeview shot  game.rbxl --run 20            # pictures: game camera, overview, map, player view, contact sheet
placeview open  game.rbxl --run 20            # one HTML file you can orbit around in a browser
placeview export game.rbxl scene.json --run 20 # just the scene data
```

## Why

Roblox Studio only runs on a desktop with a screen. An AI agent or build machine in the cloud can lint and test Luau, but it can't see the game it changed. placeview gives it pictures.

## How it works

1. **Read.** [Lune](https://lune-org.github.io/docs) loads the `.rbxl`/`.rbxlx`/`.rbxm` into a real instance tree.
2. **Play (`--run N`).** Many games build their world from code at runtime, so the file alone holds little more than scripts. placeview runs the place's server and client scripts for N simulated seconds:
   - Scripts see every instance through a proxy, so any member can be emulated: derived properties (`Position`, `WorldPivot`, `AbsoluteSize`), signals (`ChildAdded`, `GetAttributeChangedSignal`, `Heartbeat`), services (`TweenService`, `CollectionService`, `RunService`, `Players`, `DataStoreService` in memory), `EditableMesh` → `CreateMeshPartAsync`, and `EditableImage` with real pixels.
   - `task.wait`, `task.delay` and `os.clock` follow a simulated clock, so 20 seconds of boot take as long as the code needs.
   - One player joins and gets a character. Client scripts run with `LocalPlayer`, and remotes are wired between the two sides. Like Roblox, a remote holds messages that arrive before anyone listens.
   - `--press`, `--click` and `--driver` get past title screens: key presses reach `UserInputService`, `ContextActionService` and Input Actions, clicks reach buttons by their text or name, and a driver script can read game modules and act on them.
   - Errors are caught per script and reported with the script's name, along with every engine member a script needed that isn't emulated yet.
   - Threads still waiting at the end are listed with their script and line, so a world that never appears points at the loop that held it up.
3. **Export.** Parts (every shape), code-built meshes with vertex colors and UVs, painted images (mesh textures, decals, textures, skyboxes), lights, SurfaceGui text, terrain fills, water, Lighting, Atmosphere, Bloom, ColorCorrection, cameras, spawns and characters go into one JSON scene.
4. **Draw.** three.js in headless Chromium, tuned toward Studio's look:
   - procedural textures for all 40+ materials;
   - the sun placed from `ClockTime` and `GeographicLatitude`, with sky-based ambient light and soft shadows;
   - Atmosphere as fog, Neon glow through bloom, and color correction.

## Install

Needs Lune 0.11+, Node 20+ and Playwright's Chromium.

```
npm install                       # three.js and Playwright
npx playwright install chromium   # the browser that draws the pictures
node bin/placeview.mjs shot path/to/game.rbxl --run 20 --out pictures/
```

Settings: `PLACEVIEW_LUNE` points at a Lune binary. `PLACEVIEW_PLAYWRIGHT` points at an existing Playwright install.

## Options

| Option | Meaning |
|---|---|
| `--run N` | Run the place's scripts for N simulated seconds first (code-built worlds need this) |
| `--server-only` | Don't run client scripts |
| `--views game,overview,top,player` | Pick views. `game` is the camera after the run, `player` is Roblox's default third-person camera behind the first character |
| `--view "x,y,z>x,y,z@fov"` | An extra view from a point toward a point |
| `--size 1280x720` | Picture size |
| `--png` | PNG instead of JPEG |
| `--press "E@3,Space@5"` | Press keys at simulated seconds |
| `--click "Play@2"` | Click a button by its text or name at a simulated second |
| `--driver file.luau` | Run a client-side script that returns `function(api)`. `api` has `player`, `wait`, `press`, `hold`, `click`, `button`, `fire` and `log` |
| `--out DIR` | Where to write the pictures, `scene.json` and `scene.report.json` |

`scene.report.json` lists script errors with tracebacks, print and warn output, members that aren't emulated, default values that were guessed, and real time spent per script. Add `--profile` to `lune run lune/export` to time every module function.

## What it doesn't do (yet)

- **Physics, animation, particles, sound.** The calls succeed quietly. Pictures show the world as built, not in motion.
- **Uploaded assets.** Meshes, images and decals by asset id can't be fetched offline, so they're drawn as boxes and counted as placeholders. Meshes built with `EditableMesh` and images painted with `EditableImage` are drawn exactly (images at up to 512 pixels a side).
- **On-screen UI.** ScreenGuis are not drawn yet; SurfaceGui text is.
- **Terrain voxels saved in a place file.** Terrain built with `Fill*` calls during a run is drawn. Holes made with Air aren't cut.
- **Speed.** Lune's `Vector3`/`CFrame` are host objects, roughly 50 to 100 times slower than Roblox's built-in vectors in tight loops. A game that bakes many meshes or paints textures at startup takes 20 to 70 seconds of real time to boot.

## Checks

```
bash scripts/check.sh           # stylua, selene, Lune specs
bash scripts/check.sh --render  # plus an end-to-end render of a test place
```
