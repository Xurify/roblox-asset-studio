<div align="center">

# Roblox Asset Studio

**Describe a model. Watch it get built. Drop it into your Roblox game.**

<img src="docs/pictures/readme/hero.jpg" alt="Seven models in a row: a sleeping dragon statue, a lighthouse, a wooden ice cream truck, a thatched cottage, a pastel ice cream truck, a wizard's hut and a rowboat" width="100%">

Every model here is made only of ordinary Roblox parts. Nothing to upload, nothing to buy.

[Get started](#get-started) · [Match your game](#match-your-game) · [How it works](#how-it-works) · [Limits](#good-to-know)

</div>

## What it is

Roblox Asset Studio is an app that runs on your own computer and opens in your browser. You type what you want, and Claude builds it out of Roblox parts while you watch. It looks at pictures of its own work, fixes what's wrong, and gives you a `.rbxm` file to drag into Roblox Studio.

- **Use your own words.** "A wizard's hut under a crooked old tree" is enough.
- **Change it by asking.** "Make it autumn." "Older, with moss."
- **Match your game.** Show it your game, and new models follow its style.
- **Get real parts.** They are anchored, named and easy to edit in Studio.
- **Redesign part of a game.** Open a `.rbxl` place, mark an area, and say what it should become.
- **Look inside games.** Walk around a place without Studio.

## Made from a sentence

<table>
<tr>
<td width="33%"><img src="docs/pictures/readme/wizard-hut.jpg" alt="A thatched hut with glowing windows, a big tree and a green cauldron"><br><sub><b>"a wizard's hut under a crooked old tree, with a thatched roof, mossy rocks, a glowing window and a bubbling cauldron outside"</b></sub></td>
<td width="33%"><img src="docs/pictures/readme/prop-panic-dragon.jpg" alt="A mint green toy dragon curled up asleep on a round stand"><br><sub><b>"a sleeping dragon statue on a stand"</b><br>matched to a toy-room game</sub></td>
<td width="33%"><img src="docs/pictures/readme/cloudwright-boat.jpg" alt="A red and white wooden rowboat tied to a post"><br><sub><b>"a small rowboat with oars tied to a dock post"</b><br>matched to an airship game</sub></td>
</tr>
</table>

There is no ready-made cauldron, dragon or boat in the app. Claude designed them from basic shapes.

**Then change it in words.** Only what you ask for changes:

<table>
<tr>
<td width="50%"><img src="docs/pictures/readme/cottage.jpg" alt="A thatched cottage with a pink blossom tree"><br><sub><b>"a small storybook cottage with a thatched roof and a garden"</b></sub></td>
<td width="50%"><img src="docs/pictures/readme/autumn.jpg" alt="The same cottage with a slate roof, an orange tree and pumpkins"><br><sub><b>"make it autumn, and put smoke-grey slate on the roof"</b></sub></td>
</tr>
</table>

<sub>The cottage is one of the five recorded examples that come with the app.</sub>

## Match your game

A model can be lovely and still look wrong in your game. So show the app your game first.

Both trucks below came from the same words, **"a food truck that sells ice cream"**:

![Top: a toy-room game, then a pastel truck and a dragon made for it. Bottom: an airship game, then a wooden truck with brass lanterns and a rowboat made for it. The models are photographed in Roblox Studio](docs/pictures/own-objects/two-games.jpg)

1. Press **Open file** and choose your `.rbxl`. If the world is built by code, press **Run its scripts**.
2. Turn to a view that shows the style and press **Match this game's look**. Two or three views work better than one.
3. Describe a model. It follows the game's colors, materials, shapes and level of detail.

If a game is too big to run here, open **Match a game** and add screenshots of it instead.

**It keeps the set consistent.** The last three models you downloaded for a game are shown to Claude the next time you build for it, and objects it designed for them can be used again.

## Redesign an area

**"a little sky market: two stalls and a tea table under strings of lanterns"**, in place of two cottages and a tree:

<table>
<tr>
<td width="50%"><img src="docs/pictures/area/market-marked.jpg" alt="The app with a floating island open. Two cottages and a tree are marked in green"></td>
<td width="50%"><img src="docs/pictures/area/market-built.jpg" alt="The same island with two striped stalls, a tea terrace and strings of lanterns where the cottages were"></td>
</tr>
</table>

**"a pirate ship bed with a mast, a sail and a treasure chest"**, in place of a plain bed:

<table>
<tr>
<td width="50%"><img src="docs/pictures/area/bed-before.jpg" alt="A child's bedroom with a plain wooden bed"></td>
<td width="50%"><img src="docs/pictures/area/bed-after.jpg" alt="The same bedroom. The bed is now a pirate ship with a skull on its sail and a treasure chest beside it"></td>
</tr>
</table>

1. Open your game. If the world is built by code, press **Run its scripts**.
2. Press **Redesign an area**. Drag a box over the ground, or click one thing.
3. Say what it should become. The new design is built in the game itself, in its style, around what stays.
4. Switch between **As it was** and the new version, and keep changing it in words. **Redesign another area** goes on from there.
5. **Download place** saves a copy of your game with the area swapped. Your own file is never changed.

- **Things that work stay.** Anything with a script, prompt, seat, spawn or tag is left alone unless you say otherwise.
- **Worlds built by code** can't be saved that way, because the code would build the old things again. You get the new model, set to land in the right spot, and the names of what to take out of the code.

## Get started

You need [Node](https://nodejs.org) 20 or newer and [Lune](https://lune-org.github.io/docs) 0.11 or newer.

```bash
npm install
```

Claude checks its work with pictures, taken in Chrome or Edge. If you have neither, run `npx playwright install chromium`.

Then pick how Claude should work for you:

| | In Claude Code | In the browser app |
|---|---|---|
| **Needs** | Your Claude plan, no API key | An API key |
| **Paid by** | Your plan's usage limits | Each build, billed to the key |
| **You see** | Pictures in the chat | The model growing as it is built |
| **Match your game** | Yes | Yes |
| **Redesign an area** | Not yet | Yes |
| **Saves** | `.rbxm`, or `.luau` code | `.rbxm`, or the whole place |

### In Claude Code, without an API key

```bash
claude mcp add --scope user asset-studio -- node /full/path/to/roblox-asset-studio/bin/mcp.mjs
```

Then ask in any project: *"Use asset-studio to make a market stall and save it in this game."* Other AI apps that support local MCP servers can run the same command.

- **Go on later.** Models are kept, so "make yesterday's stall older, with moss" works in a new chat.
- **Match your game.** Say *"save the look of my game from game.rbxl"*. Claude runs the game's scripts in a stand-in for Roblox, takes pictures and measures its colors and materials. The browser app's **Match this game's look** works too, and needs no key either.
- **Work in the cloud.** `npm pack` makes one small file that another repository can install, so Claude's cloud sessions there have the studio too. [roblox-game-labs](https://github.com/Xurify/roblox-game-labs/tree/main/tools/asset-studio) does this. Set `ASSET_STUDIO_HOME` to a folder in that repository to keep looks and models with it.
- **Save as code.** A `.luau` file is a ModuleScript that builds the same parts, for games made only from code.
- **Check who pays.** If `ANTHROPIC_API_KEY` is set where Claude Code runs, Claude Code may bill that key instead of your plan.

### In the browser app

```bash
node bin/studio.mjs               # then open the address it prints
```

That already gives you five recorded examples to build, change and download.

**To use your own words here,** set a [Claude API key](https://platform.claude.com/settings/keys) before that command:

```bash
export ANTHROPIC_API_KEY=...      # macOS, Linux, Git Bash
$env:ANTHROPIC_API_KEY = "..."    # Windows PowerShell
```

![The app in a browser: a cottage in the middle, its two versions on the left, and a box to describe the next change](docs/pictures/page/desktop.jpg)

<details>
<summary><b>Settings</b></summary>
<br>

| Setting | Meaning |
|---|---|
| `ANTHROPIC_API_KEY` | Your Claude API key. It is only read from the environment |
| `ASSET_STUDIO_MODEL` | The Claude model, `claude-opus-5-6` by default. That model needs 30-day data retention on the API account |
| `ASSET_STUDIO_EFFORT` | `low` to `max`, `medium` by default |
| `ASSET_STUDIO_HOME` | Where game looks and designed objects are kept, `~/.asset-studio` by default |
| `--port N` | Another port. The default is 4173 |

</details>

### Time, cost and privacy

- **Time:** the hut took 51 seconds. Things Claude had to design from nothing took two to four minutes.
- **Cost:** in the browser app, each build is billed to your key. In Claude Code, it counts toward your plan. Matching a game and designing new objects cost more, because Claude sees more pictures and writes more.
- **Privacy:** the app and the MCP server only answer your own computer. A build sends Claude your words, pictures of the model and, if you picked a game, its pictures.

## How it works

```mermaid
flowchart LR
    A["Your words"] --> C["Claude plans<br>and builds"]
    B["Your game's look<br>(optional)"] --> C
    C --> D["Pictures from<br>every side"]
    D --> E{"Looks right?"}
    E -- "Fix it" --> C
    E -- "Yes" --> F[".rbxm for Studio"]
```

1. **It starts with good pieces.** 27 generators make things like rooms, roofs, trees, lamps and fences, with the trim and uneven color already done. [See them all](docs/GENERATORS.md).
2. **It designs what's missing.** Anything else is made from basic shapes that can be repeated, bent, ringed and mirrored.
3. **It checks its work.** After building, Claude gets pictures from all sides, a list of floating or flickering parts, and anything that strays from your game's colors and materials. It gets up to two rounds of fixes.
4. **The preview is matched to Studio.** Colors were measured against 42 materials photographed in real Roblox Studio. [See the comparison](docs/LOOK-MATCH.md).

## Good to know

- **Parts only.** No meshes, scripts, sound, animation or characters.
- **One model or area at a time, not whole worlds.** A model can have up to 6,000 parts. An area can be up to 160 by 160 studs.
- **Saved terrain isn't drawn,** so mark areas that stand on parts.
- **Reloading the page clears your versions,** so download what you want to keep.
- **Up close, leaves are visibly round balls,** and very large rocks look blocky.
- **Grass is a little darker in the app** than in Studio. Metal and glowing parts also differ a bit.
- **Very large games may not finish loading** when their scripts run.

## For developers

| Page | What's in it |
|---|---|
| [Add a generator](docs/GENERATORS.md) | Teach the app to make a new kind of thing |
| [placeview](docs/PLACEVIEW.md) | The command line: pictures of any Roblox place without Studio, also in the cloud |
| [Decisions](docs/DECISIONS.md) | What was chosen, and why |
| [Look match](docs/LOOK-MATCH.md) | How close the preview is to Studio |

```bash
bash scripts/check.sh            # format, lint and tests
bash scripts/check.sh --render   # the same, plus the whole page in a real browser at two sizes
node scripts/pictures.mjs        # redraws the pictures; add kit, examples, page or readme for only those
```
