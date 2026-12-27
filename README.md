# Roblox Asset Studio

Describe a model and get one built from Roblox parts, with nothing to upload. Refine it in words, turn it around in the browser, and download a `.rbxm` for Studio. It also opens `.rbxl` places and `.rbxm` models.

![A cottage built from a description, then changed to autumn](docs/pictures/page/desktop.jpg)

## How to run

You need Node 20+ and [Lune](https://lune-org.github.io/docs) 0.11+.

```
npm install
npx playwright install chromium      # the browser that takes the AI's pictures
export ANTHROPIC_API_KEY=...         # optional, see below
node bin/studio.mjs                  # prints the address, usually http://localhost:4173
```

Without a key, five recorded examples still build, change and download. With a key, you can describe anything. Each build sends Claude your words, the tool list and up to two rounds of pictures, billed to your key. With a game chosen, it also sends that game's pictures.

| Setting | Meaning |
|---|---|
| `ANTHROPIC_API_KEY` | Your Claude API key. It is only read from the environment |
| `ASSET_STUDIO_MODEL` | The Claude model, `claude-opus-5-6` by default. That model needs 30-day data retention on the API account |
| `ASSET_STUDIO_EFFORT` | `low` to `max`, `medium` by default |
| `ASSET_STUDIO_HOME` | Where game looks and designed objects are kept, `~/.asset-studio` by default |
| `--port N` | Another port |

The server listens on this machine only.

**Opening a place.** Many games build their world from code, so the saved file is nearly empty. The page then offers **Run its scripts**, which plays the place for 12 simulated seconds and starts the view behind the player.

**Matching a game.** Open your game, run its scripts, turn to a view that shows its style and press **Match this game's look**. Add two or three views for a closer match. If a game doesn't run here, use **Add screenshots**. New models then follow its colors, materials, shapes and level of detail. Each model you download joins the game's set and is shown to the AI next time, so the set stays consistent.

![Each row: the game, then two models made for it, in Studio](docs/pictures/own-objects/two-games.jpg)

## How it builds

1. The AI calls **generators** such as `room`, `roof`, `tree` and `bench`. Each one already has the trim, uneven color and proportions, so the AI composes and doesn't stack blocks.
   For anything without a generator it designs its own **object** from parts (`app/object.js`) and can reuse it later.
2. The calls are kept as a **recipe** (`app/recipe.js`). The same recipe always makes the same parts, and a change edits only the pieces it names.
3. When the AI stops, it gets pictures from four sides and a measured list of faults: pieces that float, and faces that would flicker. It fixes them, for two rounds at most.
4. Lune writes the parts to `.rbxm`, anchored, with a primary part and a pivot at the model's foot.

![Every generator](docs/pictures/kit/sheet.jpg)

`http://localhost:4173/kit` draws this sheet live.

## How to add a generator

1. Write it in `app/kit/plants.js`, `building.js` or `props.js`:

   ```js
   export const stool = {
   	about: "A three-legged stool. The AI reads this line to decide when to use it.",
   	settings: {
   		height: { type: "number", min: 1, max: 4, default: 1.9, about: "studs to the seat" },
   		color: { type: "color", default: "#9a6d47" },
   	},
   	make(m, s) {
   		const wood = rgb(s.color);
   		m.cylinder("Seat", 1.6, 0.25, [0, s.height, 0], m.vary(wood, 0.06), "Wood");
   		for (let i = 0; i < 3; i++)
   			m.within([0, 0, 0], [0, i * 120, 0], () => m.beam("Leg", [0, 0, -0.8], [0, s.height, -0.4], 0.2, 0.2, m.vary(wood, 0.08), "Wood"));
   	},
   };
   ```

   It stands on y = 0 and faces -Z. `m` is the workbench in `app/kit/maker.js`. Take every random number from `m`, so the same seed gives the same parts.
2. Add its name to `KIT` in `app/kit/index.js`. The AI's tool, the checks on its settings and the tests follow from that.
3. Add two or three settings to `SHEET` in `app/kit/sheet.js` and look at `/kit`. The figure is 5 studs tall.
4. Run `bash scripts/check.sh`. It fails if anything on the sheet floats.

## What it can't do

- **It hasn't talked to Claude yet.** No key was available while it was built. The request is tested against a stand-in, and the recorded examples were written by hand.
- **It hasn't been opened in Studio yet.** The files read back correctly in Lune. The look was matched to Studio screenshots of two games ([docs/LOOK-MATCH.md](docs/LOOK-MATCH.md)), but material patterns are stand-ins.
- **Parts only.** No meshes, scripts, sound, animation or characters. Vehicles, animals and furniture without a generator come out plain, because the AI has to use bare parts.
- **Opened files can't be changed,** only viewed.
- **Versions last as long as the page.** Reloading clears them, so download what you want to keep.

---

# placeview

The command line the app grew from. See what a Roblox place looks like without Roblox Studio. It runs on Windows, macOS and Linux, including cloud machines and CI.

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

As above. Then:

```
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
bash scripts/check.sh           # format, lint, Lune specs, and the app: kit, build loop, server, .rbxm round trips
bash scripts/check.sh --render  # plus a test place and the whole page in Chromium, at 1440x900 and 390x844
node scripts/pictures.mjs       # redraws docs/pictures; add kit, examples or page to redraw only that
```
