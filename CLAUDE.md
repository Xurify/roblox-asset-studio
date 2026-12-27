# Roblox Asset Studio

Public repository https://github.com/Xurify/roblox-asset-studio, so never commit pictures of games that aren't public. It began as **placeview**, which runs a Roblox place's scripts in Lune with no Roblox Studio and draws the result with three.js in headless Chromium. It is growing into an app that opens Roblox files and builds good-looking models from a description. The plan for that app is `docs/briefs/asset-app.md`.

## Layout
- `bin/studio.mjs`, `app/server.mjs`: the app's command and its local server.
- `bin/mcp.mjs`, `app/mcp.js`: the same studio as an MCP server, for Claude Code without an API key. It must never call an AI itself.
- `web/studio.html`, `studio.css`, `studio.js`: the page. `web/kit.html`: the kit sheet at `/kit`.
- `app/kit/`: the generators. `maker.js` is the workbench they share; `index.js` lists them and checks settings; `sheet.js` picks what the kit sheet shows.
- `app/recipe.js`: a model as a list of generator calls, and the AI's tools. `app/spec.js`: the parts that become a picture and a `.rbxm`. `app/inspect.js`: finds floating parts and flickering faces.
- `app/object.js`: objects the AI designs itself. `app/look.js`: measures a game's look and what strays from it. `app/store.js`: saved looks and objects.
- `app/ai.js`: the build loop. `app/live.js` (Claude) and `app/recorded.js` (transcripts in `examples/`) are its two clients. `app/prompt.js`: the system prompt.
- `app/render.js`: pictures in headless Chromium. `app/browser.js`: which browser that is.
- `app/lune.js`: runs the Lune scripts. `app/luau.js`: a model as a ModuleScript.
- `lune/ModelIO.luau`, `lune/model.luau`: spec to `.rbxm` and back.
- `lune/engine/`: a fake Roblox engine for Lune (clock, signals, remotes, player, EditableMesh, EditableImage).
- `lune/Scene.luau`, `lune/export.luau`: turn a place into `scene.json` + `scene.bin`.
- `web/render.js`, `materials.js`, `template.js`: the three.js renderer and the light models are shown in.
- `bin/placeview.mjs`: the command line (`shot`, `open`, `export`).
- `tests/`: Lune specs (`lune run tests/run`), `app.test.mjs`, `area.test.mjs` and `mcp.test.mjs` (Node), and `render-smoke.mjs` and `page-smoke.mjs` (Chromium).
- `scripts/pictures.mjs`: redraws `docs/pictures/` and `web/thumbs/`. Run it after changing the kit, the renderer or the page.

## Rules
- `bash scripts/check.sh` must pass before every commit; `--render` adds the browser test. On a fresh Linux machine, run `bash scripts/cloud-setup.sh` first, then `export PATH="$HOME/.rokit/bin:$PATH"`.
- Write files with LF line endings: CRLF breaks `stylua --check`.
- Lune limits learned the hard way:
  - it errors on a missing default value, on bad property info, and on access to a destroyed instance;
  - some enums are missing;
  - empty tables serialise as `{}`;
  - Vector3 and CFrame userdata are slow, so avoid them in hot loops.
- Built-in `rbxasset://` content is fine. Never use uploaded asset IDs in models the app makes: models must drop into Studio with no upload.
- Interface text: short and plain, never chatty or "AI-sounding". The look is flat, calm and beautiful, with smooth transitions and no decoration for its own sake.
- Log every design decision in `docs/DECISIONS.md`: what was chosen, why, and the source actually read.
- Pictures beat descriptions. Put screenshots of real results in `docs/pictures/` and in pull requests.
- Never commit secrets, such as `ANTHROPIC_API_KEY`. Read keys from the environment.
- Conventional commits. Branches are named `type/short-topic`. Open draft pull requests into `main`. Never merge: merging is the owner's call.
