# Brief: Asset Studio, first version

You work alone (no subagents) on a Linux cloud machine, without Roblox Studio. Nobody can answer questions, so decide yourself and write each decision in `docs/DECISIONS.md`. Read `CLAUDE.md` first, then `README.md`.

## What the owner wants
An app that:
1. **Opens Roblox files** (`.rbxl` places and `.rbxm` models) and shows them in the browser, so you can orbit around them.
2. **Builds a really nice-looking model from a description.** You type "a cozy wooden bus stop with a lamp" and get a Roblox model built from parts. You refine it in words ("older, add moss, make the roof green") and download a `.rbxm` that drops straight into Studio with no upload.

It is for the owner's own games first and other creators later. The owner chose these three:
- AI from a description as the way to create;
- a **local web app**: a small Node server that runs on the user's own machine and serves a browser page;
- for us first.

The models the owner's games use are built from parts with nothing uploaded. That is the strength this app builds on.

## The hard truths to design around
- **An AI that places raw blocks makes lumpy toys, because it cannot see what it builds.** So:
  - Give the AI a **kit of good generators** to call, with settings, for example:
    - `tree(height, kind, lean, seed)`;
    - `rock(size, roughness, moss)`;
    - `window_row(count, arch, frame)`;
    - `roof(type, overhang, material)`;
    - `plank_wall(width, height, weathering)`;
    - `lamp(style, light_color)`;
    - `bench`, `fence`, `railing`, `stairs`, `sign`, `crate`, `pot_plant`.
  - Each generator already contains the craft:
    - trim and edge pieces;
    - slight color variation between parts;
    - wedges and cylinders where they read better;
    - sensible proportions in studs;
    - lights that actually light;
    - nothing floating and nothing clipping.
  - The AI composes and places these pieces. It also gets a raw `part` tool for details.
- **The AI must look at its own work.** Render the model from 3 or 4 views, send the pictures back to the AI, and let it fix what's wrong. Cap it at a few rounds.
- **What looks good in the app must look the same in Roblox.** The renderer only approximates Roblox's lighting and materials. Measure that first (step 1) and keep it honest.

## Steps, in order
Commit after each step. `bash scripts/check.sh` must pass before every commit.

**0. Setup and Linux check.**
- Run `git fetch origin` and create branch `feat/asset-studio` from `origin/docs/asset-app-brief`.
- Run `bash scripts/cloud-setup.sh`, then `export PATH="$HOME/.rokit/bin:$PATH"`.
- For the browser, Playwright may be installed here, because this is a cloud machine: `npm i -D playwright`, then `npx playwright install --with-deps chromium`.
- Make `bash scripts/check.sh --render` pass on Linux. placeview has only ever run on Windows, so fix whatever breaks and note each fix.
- Also finish the package setup:
  - `package.json` still holds the `bun init` template (`module: index.ts`, a TypeScript peer dependency);
  - give it a name, version `0.1.0`, the `bin` entries and real scripts.

**1. Look match.**
- Clone the owner's public games repo (`git clone --depth 1 https://github.com/Xurify/roblox-game-labs /tmp/games`).
- It holds real Studio screenshots in `docs/pictures/<game>/`. Build two games:
  - `catalyst-isles` is the closest match today;
  - pick one more that has pictures.
- To build each one: `cd /tmp/games/games/<slug>`, then `bash /tmp/games/scripts/cloud-setup.sh <slug>` (it installs rojo), then `rojo build -o x.rbxl`.
- Render with placeview from matching camera angles.
- Write `docs/LOOK-MATCH.md` with side-by-side pictures and a ranked list of the differences, covering material look, sky color, shadow strength, exposure and fog.
- Fix the 3 biggest differences in `web/render.js` and `web/materials.js`, and show before and after. Don't chase pixel perfection: stop when a model you'd call good in the app would also look good in Studio.

**2. Model format, export and the server.**
- Define a model spec in JSON: a tree of Parts, WedgeParts, CornerWedgeParts, TrussParts, Models and Folders, plus PointLights, SpotLights and SurfaceLights. Each part has size, CFrame, color, Material, shape, transparency, reflectance, Anchored and CastShadow.
- Write it to `.rbxm` with Lune (`@lune/roblox` `serializeModel`). Set the Model's PrimaryPart and WorldPivot, and anchor everything.
- Add a spec that writes a model, reads it back with `deserializeModel`, and compares.
- Server: plain Node (`app/server.mjs`), no framework needed. It serves:
  - the page;
  - `POST /api/open`: an uploaded `.rbxl` or `.rbxm` file becomes a scene, using the existing Lune export;
  - `POST /api/make` and `POST /api/refine`, which stream progress;
  - `GET /api/model.rbxm`.
- Command: `node bin/studio.mjs` starts the server on `localhost` and prints the URL.

**3. The kit.**
- Build the generators in `lune/kit/` or `app/kit/`; pick one place and say why.
- Pure functions: settings plus seed in, model spec out. Give each one a spec.
- Make a "kit sheet" page that renders every generator in 2 or 3 settings. Look at it critically, piece by piece, and rework anything that looks cheap. Typical cheap signs:
  - one flat color per object;
  - perfect symmetry everywhere;
  - no trim;
  - floating pieces;
  - wrong scale against a 5-stud-tall character. Include a character silhouette for scale.
- Aim for at least 15 generators that look good, not 40 that look average.

**4. The AI.**
- Use the Claude API with tool use, reading `ANTHROPIC_API_KEY` from the environment. The default model is `claude-opus-5-6`, and the model can be set in the environment.
- The kit generators are the tools. The system prompt teaches composition: a focal point, grounding, scale, and weathering that matches the description.
- Then the look-and-fix loop: render the views in headless Chromium, send the images back, and let the AI correct its build. The default is 2 rounds.
- Refine sends the current spec plus the new instruction.
- **No key exists on this machine.** Never ask for one and never commit one. Build an adapter with a recorded transcript, so the whole flow runs and is tested without a key.
- Write 5 or more transcripts by hand as the AI's tool calls, for example:
  - a bus stop;
  - a market stall;
  - a cottage;
  - a lighthouse;
  - a park corner.
  - These are the end-to-end tests, and their renders are your proof.
- When the key is missing, the page says so in one plain line and offers the recorded examples.

**5. The page.**
- One calm screen:
  - the 3D view, filling most of it;
  - a prompt box;
  - a history of refinements you can step back through;
  - Download `.rbxm`;
  - Open file.
- When the model changes, show a short cross-fade or rebuild animation, never a jump.
- Check it at 1440×900 and at 390×844 with screenshots. It must work at both.

## Done means
- `bash scripts/check.sh --render` passes on Linux. Paste its tail in the pull request.
- `node bin/studio.mjs` runs. Opening a `.rbxl` shows it, and each recorded example builds, renders and downloads a `.rbxm` that reads back correctly.
- `docs/LOOK-MATCH.md`, `docs/DECISIONS.md` and an updated `README.md` ("how to run", "how to add a generator", "what it can't do").
- A **draft pull request** into `main` with:
  - pictures: the kit sheet, every recorded example from 3 views, the page at both sizes, and the look-match before and after;
  - an honest list of what still looks weak.
- Don't merge.

## Taste
- The owner notices cheap models at once, such as feet inside coats or props floating in the air. Look at every result close up before calling it done.
- They love handmade, warm, slightly imperfect detail. They dislike brass, bulbs and fussy decoration, and on-screen text that sounds like AI.
- "Plain" never means bare or cold.

## Commits
End every commit message with:
`Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`
End the pull request body with:
`🤖 Generated with [Claude Code](https://claude.com/claude-code)`
