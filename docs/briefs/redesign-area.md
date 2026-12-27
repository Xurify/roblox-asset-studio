# Redesign one area of a game

Open a place, mark an area, say what it should become, compare in place, download. The original file is never written to.

## The flow
1. **Mark.** "Redesign an area" on an opened place. Drag over the ground for a box, or click one thing. Marked things light up. Escape cancels.
2. **Ask.** The prompt card now says "Redesign this area".
3. **Watch.** Old things vanish, new ones appear in the place itself.
4. **Compare.** The versions list starts with "As it was". Changes in words add versions.
5. **Go on.** "Redesign another area" keeps this one and starts again.
6. **Download.** A copy of the place with the area swapped. If code built the area, a model that sits at the right spot, plus the names of what the code should stop making.

## Rules
- **Ground stays.** Only parts inside the box go; a floor that runs past it stays.
- **Things that work stay.** Anything with a script, prompt, click detector, seat, spawn, tag or humanoid is kept unless the person says otherwise.
- **The AI may keep originals** by name (`keep_original`), so "make this nicer" need not redo a good tree.
- **The site is the AI's own space:** 0, 0, 0 is the middle of the area on the ground, and -Z faces the person's camera, in quarter turns.
- Leaving the box is a measured fault, like floating.
- The game's look is always matched: measured from the open place, with pictures of the area and what is round it.

## Pieces
- `lune/Scene.luau`: every part says which container it is in (`u`, into `tree`) and its number in the file (`i`). Invisible parts are listed too.
- `app/area.js`: pure. Names the things in an area, frames the site, crops the scene, joins new and old, measures faults.
- `lune/swap.luau`: the copy of the place, with parts taken out and models put in.
- `app/ai.js`: `runBuild({ site })`. `app/server.mjs`: `/api/area`, and downloads.
- `web/area.js`: marking. `web/render.js`: `mark()` and `swap()`, so a big place isn't loaded again at each step.
