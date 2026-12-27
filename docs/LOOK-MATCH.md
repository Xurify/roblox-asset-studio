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
| 4 | Pink cast on Cloudwright's clouds | Lit cloud (`0.14, 0.62`): 233,159,183 before -> 218,160,170 after (Studio `docs/LOOK-MATCH.md` sample: 219,173,174). Lowering `AMBIENT` relative to `SUN_PER_BRIGHTNESS` reduced purple `OutdoorAmbient` flooding, cutting B-G excess from +24 to +10. Part of the remaining tint comes from time-of-day/weather differences vs the Studio capture | Improved |
| 5 | Sea color | Catalyst Isles (`0.06, 0.20`): 34,172,211 before -> 13,178,197 after (Studio: 19,199,217). Deep terrain water is now opaque instead of letting skybox clouds bleed through from underneath | Improved |
| 6 | Material brightness, patterns and Glass/Neon | Measured across all 42 materials in `swatches.rbxl` (`node scripts/swatches.mjs <ref>`). Median CIE Lab delta E dropped from **11.6 → 7.5** (Fabric 36.7 → 4.4, Granite 34.1 → 7.2, Asphalt 31.8 → 5.4, Ground 31.1 → 7.0, LeafyGrass 30.0 → 6.8, Mud 28.9 → 6.9, Pavement 25.8 → 5.1, CorrodedMetal 29.8 → 10.1, CrackedLava 21.8 → 7.5, Glass 16.4 → 6.8, Grass 14.0 → 7.4, ClayRoofTiles 12.3 → 6.7, SmoothPlastic 10.2 → 6.7). Glass is now opaque at `Transparency = 0`. Default sky is a richer cyan-blue with cool sky diffuse fill, fixing the washed-out shadows and `park-corner` pond reflection | Improved |
| 7 | Contact shadow | Studio darkens corners slightly where parts meet. We don't | Open; a model looks a little better grounded in Studio than here |
| 8 | Shadow edges | Studio's soften with distance. Ours are equally soft everywhere | Open |
| 9 | Fog | Close at mid distance; far islands are a little too clear here | Open |

## Models in Studio

Top: before, in Studio. Middle: now, in Studio. Bottom: now, in the app. Lawns are still a little darker and grayer in the app.

![Three models: Studio before, Studio now, app now](pictures/look-match/models.jpg)

## What this means for models

- Light, shade and color can be trusted to within a small step (SmoothPlastic delta E 6.7, gray floor 4.5, median across 42 materials 7.5).
- **Material patterns are stand-ins.** We draw our own planks, bricks, herringbone pavers, pebbles, barrel clay tiles, flat shingles, grass and leafy grass at close to Studio's scale and brightness (`web/materials.js`). No model should depend on where one plank or brick lands.
- Models are shown under the lighting we believe Studio's Baseplate template uses (`web/template.js`). Those values match `swatches.rbxl` (ClockTime 14.5, GeographicLatitude 0, Brightness 3, Ambient/OutdoorAmbient 0.275, Future, Atmosphere 0.3/0.25/0.78).
