# Roblox Asset Studio

Private repository https://github.com/Xurify/roblox-asset-studio. It began as **placeview**, which runs a Roblox place's scripts in Lune with no Roblox Studio and draws the result with three.js in headless Chromium. It is growing into an app that opens Roblox files and builds good-looking models from a description. The plan for that app is `docs/briefs/asset-app.md`.

## Layout
- `lune/engine/`: a fake Roblox engine for Lune (clock, signals, remotes, player, EditableMesh, EditableImage).
- `lune/Scene.luau`, `lune/export.luau`: turn a place into `scene.json` + `scene.bin`.
- `web/`: the three.js renderer (`render.js`, `materials.js`, `index.html`).
- `bin/placeview.mjs`: the command line (`shot`, `open`, `export`).
- `tests/`: Lune specs (`lune run tests/run`) and `render-smoke.mjs`.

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
