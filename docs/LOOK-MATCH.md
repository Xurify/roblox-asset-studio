# Look match

How close is the app's picture to Studio's? Two of the owner's games were built with rojo, run for 12 simulated seconds, and drawn from the camera position their own code uses. The Studio screenshots come from `docs/pictures/` in the games repository.

**Catalyst Isles, One Spark court** (camera from `OneSpark.luau`: 35 studs up, 34 back, 48° lens). It shows whites, painted colors and hard shadows.

![Court: Studio, before, after](pictures/look-match/court.jpg)

**Cloudwright, chase camera** (`ChaseCam.luau`, 66° lens). It uses the built-in Wood, Metal, Slate and Plaster.

![Wreck: Studio, before, after](pictures/look-match/wreck.jpg)

## Differences, worst first

| # | Difference | What was measured | State |
|---|---|---|---|
| 1 | **Exposure and shadow strength.** Everything was dim, with muddy whites | The court's white tiles read about 238 in Studio and 205 here. Ambient light was about three times too weak, because three.js divides light by pi. An ACES film curve then darkened the mid tones, painted skies included | Fixed |
| 2 | **Sun position.** Shadows fell the wrong way | Studio's sun is `z = sin(latitude - 23.5)`, turning once a day round that axis. `the-bus-game` measured it. Our sun ignored the 23.5, and the fake engine's `GetSunDirection` ignored latitude altogether | Fixed |
| 3 | **Material grain and tint.** Wooden meshes were flat brown and the picture was pink | Meshes with vertex colors got no material texture. The ColorCorrection tint was applied as linear light, which cost green about 17% | Fixed |
| 4 | Pink cast on Cloudwright's clouds | Lit cloud: 219,173,174 in Studio, 235,169,200 here. The game changes its light with place and weather, and the screenshot was taken later in play than our run, so part of this isn't the renderer | Open |
| 5 | Sea color | 19,199,217 in Studio, 49,176,212 here. Water reflects too much sky | Open; models have no water |
| 6 | Contact shadow | Studio darkens corners slightly where parts meet. We don't | Open; a model looks a little better grounded in Studio than here |
| 7 | Shadow edges | Studio's soften with distance. Ours are equally soft everywhere | Open |
| 8 | Fog | Close at mid distance; far islands are a little too clear here | Open |

## What this means for models

- Light, shade and color can be trusted to within a small step.
- **Material patterns are stand-ins.** We draw our own planks, bricks and grass at about the right scale. No model should depend on where one plank or brick lands.
- No screenshot covered Brick, Cobblestone, LeafyGrass or the roof materials, so those are unmeasured guesses.
- Models are shown under the lighting we believe Studio's Baseplate template uses (`web/template.js`). Those values are from memory and still need checking against a real new place.
