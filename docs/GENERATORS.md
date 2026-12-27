# How to add a generator

A generator makes one kind of thing, such as a roof or a tree, from a few settings. There are 27 of them.

![Every generator in a few settings](pictures/kit/sheet.jpg)

With the app running, `/kit` draws this sheet live.

## Steps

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
