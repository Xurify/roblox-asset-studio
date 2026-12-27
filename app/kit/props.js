import { COLORS, aged, drum, mix, mossOn, rad, rgb, shade } from "./maker.js";
import { ring } from "./building.js";

export const ground = {
	about: "The piece of land everything stands on; its top is y = 0. Start most models with one.",
	settings: {
		width: { type: "number", min: 4, max: 160, default: 26 },
		depth: { type: "number", min: 4, max: 160, default: 22 },
		surface: { type: "string", options: ["grass", "dirt", "sand", "paving", "rock"], default: "grass" },
		color: { type: "color", default: "", about: "empty for the surface's own color" },
		soil: { type: "number", min: 0.6, max: 8, default: 1.6, about: "how deep the cut edge shows" },
	},
	make(m, s) {
		const kind = { grass: ["#7a9650", "Grass"], dirt: ["#8a6b4d", "Ground"], sand: ["#d9c397", "Sand"], paving: ["#a7a197", "Slate"], rock: ["#8b8780", "Slate"] }[s.surface];
		const c = rgb(s.color || kind[0]);
		const [w, d] = [s.width, s.depth];
		const base = s.surface === "rock" ? shade(COLORS.stone, 0.8) : COLORS.soil;
		m.block("Ground", [w, 0.7, d], [0, -0.35, 0], c, kind[1]);
		m.block("Soil", [w - 1, s.soil, d - 1], [0, -0.6 - s.soil / 2, 0], base, s.surface === "rock" ? "Slate" : "Ground");
		// Lumps along the rim, a hair below the top, so the edge isn't a ruler line.
		for (const [turn, len, off] of [[0, w, d], [180, w, d], [90, d, w], [-90, d, w]]) {
			const n = Math.max(2, Math.round(len / 5.4));
			for (let i = 0; i < n; i++)
				m.within([0, 0, 0], [0, turn, 0], () => {
					const x = -len / 2 + (len * (i + 0.5)) / n;
					const l = (len / n) * m.range(0.74, 1.12);
					const out = m.range(0.24, 0.85);
					m.block("Rim", [Math.min(l, len / n - 0.05), 0.66 * m.range(0.86, 1.08), 1 + out], [x, -0.4 - m.rand() * 0.06, -off / 2 - out / 2 + 0.5], m.vary(c, 0.045), kind[1], [0, m.range(-3, 3), 0]);
					if (m.chance(0.58))
						m.block("Soil", [l * 0.78, s.soil * m.range(0.5, 0.85), 1], [x + m.range(-0.35, 0.35), -0.65 - s.soil * 0.36, -off / 2 + 0.75 - m.range(0, 0.35)], m.vary(base, 0.08), "Ground", [0, m.range(-6, 6), 0]);
				});
		}
		if (s.surface === "paving") {
			for (let x = -w / 2 + 1.5; x < w / 2 - 0.6; x += 3)
				for (let z = -d / 2 + 1.5; z < d / 2 - 0.6; z += 3) m.block("Slab", [2.88, 0.12, 2.88], [x, 0.0 + m.range(-0.02, 0.02), z], m.vary(c, 0.045), "Slate");
			return;
		}
		// Broad overlapping turf patches in subtle warm/olive shades break up flat green lawns (Block avoids cylinder cap stripes).
		const n = Math.max(2, Math.round((w * d) / 72));
		const meadowWarm = [174, 178, 98];
		const meadowEarth = [132, 134, 86];
		for (let i = 0; i < n; i++) {
			const p = m.range(2.4, 5.6);
			const [x, z] = [m.range(-0.5, 0.5) * Math.max(0.5, w - p * 1.25), m.range(-0.5, 0.5) * Math.max(0.5, d - p * 1.25)];
			let tone = shade(c, m.range(0.93, 1.05));
			if (s.surface === "grass") {
				const roll = m.rand();
				if (roll < 0.36) tone = mix(c, meadowWarm, m.range(0.08, 0.18));
				else if (roll < 0.68) tone = mix(c, meadowEarth, m.range(0.08, 0.16));
				else tone = shade(c, m.range(0.9, 0.97));
			}
			m.block("Patch", [p, 0.08, p * m.range(0.65, 0.95)], [x, -0.04 + 0.008 + i * 0.0012, z], m.vary(tone, 0.025), kind[1], [0, m.range(0, 90), 0], { castShadow: false });
		}
		if (s.surface !== "grass") return;
		// A few subtle grass-tuft clumps along the back lawn and outer corners (never clutter, kept clear of floors and front paths).
		const tufts = Math.min(11, Math.max(3, Math.round((w * d) / 100)));
		for (let i = 0; i < tufts; i++) {
			let x = 0;
			let z = 0;
			for (let tries = 0; tries < 8; tries++) {
				const edge = i % 2 === 0 ? "back" : i % 4 === 1 ? "corner" : "side";
				if (edge === "back") {
					x = m.range(-0.42, 0.42) * w;
					z = m.range(0.34, 0.45) * d;
				} else if (edge === "corner") {
					x = m.pick([-1, 1]) * m.range(0.35, 0.45) * w;
					z = m.pick([-1, 1]) * m.range(0.35, 0.45) * d;
				} else {
					x = m.pick([-1, 1]) * m.range(0.38, 0.46) * w;
					z = m.range(-0.26, 0.34) * d;
				}
				if (!(z < 0 && Math.abs(x) < w * 0.24)) break;
			}
			const baseBlade = m.vary(mix(c, meadowWarm, m.range(0.08, 0.28)), 0.07);
			const h = m.range(0.56, 0.96);
			const blades = m.chance(0.55) ? 3 : 2;
			for (let k = 0; k < blades; k++) {
				const tall = h * m.range(0.72, 1.06);
				const turn = (k * 360) / blades + m.range(-28, 28);
				m.within([x, 0, z], [0, turn, 0], () =>
					m.wedge("Tuft", [0.13, tall, 0.36], [0, tall * 0.44 - 0.08, -0.09], m.vary(baseBlade, 0.07), "Grass", [-m.range(16, 30), 0, m.range(-10, 10)], { castShadow: false })
				);
			}
		}
	},
};

export const path = {
	about: "A path along Z: uneven flagstones, a boardwalk, or worn earth.",
	settings: {
		length: { type: "number", min: 2, max: 90, default: 12 },
		width: { type: "number", min: 1.5, max: 16, default: 4 },
		kind: { type: "string", options: ["flagstones", "planks", "earth"], default: "flagstones" },
		curve: { type: "number", min: -12, max: 12, default: 0, about: "studs the middle bows sideways" },
		color: { type: "color", default: "" },
	},
	make(m, s) {
		const bow = (z) => s.curve * (1 - ((2 * z) / s.length) ** 2);
		const c = rgb(s.color || { flagstones: "#a09a8f", planks: "#8a6a4c", earth: "#9a7c5a" }[s.kind]);
		if (s.kind === "planks") {
			const n = Math.round(s.length / 0.95);
			for (const x of [-0.36, 0.36]) for (let i = 0; i < Math.ceil(s.length / 4); i++) {
				const z = -s.length / 2 + 2 + i * 4;
				if (z < s.length / 2) m.block("Joist", [0.4, 0.3, Math.min(4, s.length)], [bow(z) + x * s.width, 0.05, Math.min(z, s.length / 2 - 2)], shade(c, 0.6), "Wood");
			}
			for (let i = 0; i < n; i++) {
				const z = -s.length / 2 + ((i + 0.5) * s.length) / n;
				m.block("Plank", [s.width * m.near(0.03), 0.18, s.length / n - 0.06], [bow(z) + m.range(-0.08, 0.08), 0.26 + m.range(0, 0.02), z], aged(m, c, 0.4), "Wood", [0, m.range(-1, 1), 0]);
			}
			return;
		}
		if (s.kind === "earth") {
			const n = Math.max(2, Math.round(s.length / 2));
			for (let i = 0; i < n; i++) {
				const z = -s.length / 2 + ((i + 0.5) * s.length) / n;
				m.block("Earth", [s.width * m.near(0.14), 0.16, 2.9], [bow(z), -0.05 + i * 0.002, z], m.vary(c, 0.035), "Ground", [0, m.range(-14, 14), 0]);
			}
			for (let i = 0; i < s.length * 1.2; i++) {
				const z = m.range(-0.5, 0.5) * s.length;
				const p = m.range(0.18, 0.42);
				m.block("Pebble", [p, p * 0.6, p * 0.8], [bow(z) + m.pick([-1, 1]) * s.width * m.range(0.3, 0.55), 0.04, z], m.vary(COLORS.stone, 0.12), "Slate", [m.range(-20, 20), m.range(0, 90), 0]);
			}
			return;
		}
		const rows = Math.max(1, Math.round(s.length / 1.9));
		const across = Math.max(1, Math.round(s.width / 2));
		for (let r = 0; r < rows; r++) {
			const z = -s.length / 2 + ((r + 0.5) * s.length) / rows;
			for (let k = 0; k < across + (r % 2 && across > 1 ? 1 : 0); k++) {
				const cols = across + (r % 2 && across > 1 ? 1 : 0);
				const w = s.width / cols;
				m.block("Flagstone", [w * m.range(0.84, 0.93), 0.3, (s.length / rows) * m.range(0.82, 0.92)], [bow(z) + -s.width / 2 + w * (k + 0.5) + m.range(-0.07, 0.07), 0.0 + m.range(-0.03, 0.03), z + m.range(-0.08, 0.08)], m.vary(c, 0.07), "Slate", [m.range(-1, 1), m.range(-6, 6), m.range(-1, 1)]);
			}
		}
	},
};

function lantern(m, y, size, glow, iron, lit) {
	// A four-sided lantern of iron and frosted panes; the light sits in the glass itself.
	const h = size * 1.25;
	m.block("Tray", [size * 1.16, 0.14, size * 1.16], [0, y - 0.02, 0], iron, "Metal");
	const glass = m.block("Glass", [size * 0.84, h, size * 0.84], [0, y + h / 2, 0], lit ? mix(glow, [230, 160, 80], 0.25) : COLORS.glass, lit ? "Neon" : "Glass", undefined, lit ? {} : { transparency: 0.4 });
	if (lit) m.light(glass, glow, { range: 12 + size * 9, brightness: 1.6 });
	for (const x of [-1, 1]) for (const z of [-1, 1]) m.block("Bar", [0.12, h + 0.08, 0.12], [x * size * 0.45, y + h / 2, z * size * 0.45], iron, "Metal");
	for (let q = 0; q < 4; q++) m.within([0, 0, 0], [0, q * 90, 0], () => m.block("Bar", [0.07, h, 0.06], [0, y + h / 2, -size * 0.43], iron, "Metal"));
	const w = size * 1.4;
	for (let q = 0; q < 4; q++) m.within([0, y + h, 0], [0, q * 90, 0], () => m.corner("Hood", [w / 2, size * 0.55, w / 2], [-w / 4, size * 0.275, w / 4], shade(iron, 1.08 - q * 0.03), "Metal"));
	m.block("Cap", [size * 0.24, 0.22, size * 0.24], [0, y + h + size * 0.54, 0], iron, "Metal");
	return y + h + size * 0.6;
}

export const lamp = {
	about: "A lamp that gives light. post: a standing lantern. wood_post: a timber post with a hanging lantern. wall: bracket to fix on a wall, which it meets at z = 0, reaching toward -Z. hanging: a shade on a cord, hung from y = 0 downward. bollard: knee high.",
	settings: {
		style: { type: "string", options: ["post", "wood_post", "wall", "hanging", "bollard"], default: "post" },
		height: { type: "number", min: 1, max: 24, default: 10, about: "to the lantern; for hanging, the cord's length" },
		light_color: { type: "color", default: "#ffd9a0" },
		color: { type: "color", default: "#34373a", about: "metal, or the shade" },
		lit: { type: "boolean", default: true },
	},
	make(m, s) {
		const iron = rgb(s.color);
		const glow = rgb(s.light_color);
		const h = s.height;
		if (s.style === "post") {
			const f = Math.max(0.5, h * 0.05);
			m.block("Plinth", [f * 3.2, 0.5, f * 3.2], [0, 0.2, 0], m.vary(COLORS.stone, 0.04), "Slate");
			m.block("Foot", [f * 2, h * 0.09, f * 2], [0, 0.4 + h * 0.045, 0], shade(iron, 0.95), "Metal");
			m.block("Foot", [f * 1.5, h * 0.09, f * 1.5], [0, 0.4 + h * 0.13, 0], iron, "Metal", [0, 45, 0]);
			m.rod("Pole", [0, 0.4, 0], [0, h, 0], f * 0.62, iron, "Metal");
			for (const y of [0.24, 0.9]) m.cylinder("Collar", f * 1.05, 0.18, [0, h * y, 0], shade(iron, 1.15), "Metal");
			lantern(m, h, Math.max(1, h * 0.11), glow, iron, s.lit);
		} else if (s.style === "wood_post") {
			const wood = COLORS.wood;
			m.block("Foot", [1.3, 0.6, 1.3], [0, 0.22, 0], m.vary(COLORS.stone, 0.06), "Slate", [0, 8, 0]);
			m.block("Post", [0.6, h + 1.6, 0.6], [0, h / 2 + 0.8, 0], aged(m, wood, 0.3), "Wood", [0, 0, 0.6]);
			m.block("Arm", [0.4, 0.42, 2.8], [-0.02, h + 1.1, -0.8], aged(m, wood, 0.3), "Wood");
			m.beam("Brace", [0, h - 0.3, -0.2], [0, h + 0.95, -1.35], 0.26, 0.3, aged(m, wood, 0.35), "Wood");
			const size = 0.95;
			m.within([0, 0, -1.75], [0, 0, 0], () => {
				const top = lantern(m, h - 1.15, size, glow, iron, s.lit);
				m.rod("Hook", [0, top - 0.1, 0], [0, h + 1, 0], 0.09, iron, "Metal");
			});
			m.block("Post cap", [0.86, 0.2, 0.86], [-0.03, h + 1.66, 0], aged(m, shade(wood, 0.8), 0.3), "Wood");
		} else if (s.style === "wall") {
			m.block("Plate", [0.5, 1.1, 0.14], [0, 0.75, -0.06], iron, "Metal");
			m.block("Arm", [0.16, 0.16, 1.3], [0, 1.1, -0.72], iron, "Metal");
			m.beam("Brace", [0, 0.42, -0.1], [0, 1.05, -0.85], 0.1, 0.12, iron, "Metal");
			m.within([0, 0, -1.2], [0, 0, 0], () => {
				const top = lantern(m, -0.75, 0.75, glow, iron, s.lit);
				m.rod("Hook", [0, top - 0.1, 0], [0, 1.15, 0], 0.08, iron, "Metal");
			});
		} else if (s.style === "hanging") {
			m.block("Rose", [0.5, 0.14, 0.5], [0, -0.05, 0], iron, "Metal");
			m.rod("Cord", [0, 0, 0], [0, -h, 0], 0.08, shade(iron, 0.8), "Fabric");
			drum(m, "Shade", 1.05, 0.3, -h - 0.7, 0.8, 12, 0.12, iron, "Metal", { vary: 0.02 });
			m.cylinder("Shade cap", 0.7, 0.18, [0, -h + 0.14, 0], shade(iron, 1.1), "Metal");
			const glass = m.cylinder("Diffuser", 1.62, 0.2, [0, -h - 0.62, 0], s.lit ? mix(glow, [230, 160, 80], 0.2) : COLORS.glass, s.lit ? "Neon" : "Glass");
			if (s.lit) m.light(glass, glow, { range: 18, brightness: 1.5 });
		} else {
			m.block("Foot", [1.2, 0.3, 1.2], [0, 0.1, 0], m.vary(COLORS.stone, 0.05), "Slate");
			m.block("Post", [0.8, 2.1, 0.8], [0, 1.2, 0], iron, "Metal");
			const glass = m.block("Glass", [0.72, 0.46, 0.72], [0, 2.46, 0], s.lit ? mix(glow, [230, 160, 80], 0.25) : COLORS.glass, s.lit ? "Neon" : "Glass");
			if (s.lit) m.light(glass, glow, { range: 12, brightness: 1.1 });
			m.block("Cap", [1, 0.2, 1], [0, 2.76, 0], shade(iron, 1.1), "Metal");
		}
	},
};

export const bench = {
	about: "A bench facing -Z, seat at sitting height (1.9 studs).",
	settings: {
		length: { type: "number", min: 2.5, max: 20, default: 7 },
		style: { type: "string", options: ["park", "plank", "stone"], default: "park", about: "park: iron ends and a back. plank: a simple board seat. stone: slab on blocks" },
		color: { type: "color", default: "#9a6d47" },
		age: { type: "number", min: 0, max: 1, default: 0.25 },
		moss: { type: "number", min: 0, max: 1, default: 0 },
	},
	make(m, s) {
		const c = rgb(s.color);
		const l = s.length;
		if (s.style === "stone") {
			for (const x of [-1, 1]) m.block("Block", [1, 1.6, 1.7], [x * l * 0.34, 0.75, 0], m.vary(COLORS.stone, 0.06), "Slate", [0, m.range(-3, 3), 0]);
			m.block("Slab", [l, 0.42, 2.1], [0, 1.74, 0], m.vary(shade(COLORS.stone, 1.1), 0.04), "Slate", [0, m.range(-0.6, 0.6), 0]);
			for (const z of [-1, 1]) m.block("Chamfer", [l - 0.2, 0.16, 1.9], [0, 1.49 - z * 0.001, 0], m.vary(shade(COLORS.stone, 0.95), 0.02), "Slate");
		} else if (s.style === "plank") {
			for (const x of [-1, 1]) {
				m.block("Leg", [0.42, 1.7, 1.5], [x * l * 0.36, 0.83, 0], aged(m, shade(c, 0.82), s.age), "Wood", [0, 0, x * 5]);
				m.beam("Brace", [x * (l * 0.36 - 0.15), 0.7, 0], [x * l * 0.14, 1.62, 0], 0.26, 0.3, aged(m, shade(c, 0.8), s.age), "Wood");
			}
			for (const z of [-1, 1]) m.block("Seat", [l * m.near(0.01), 0.28, 0.92], [m.range(-0.05, 0.05), 1.78, z * 0.48], aged(m, c, s.age), "Wood");
		} else {
			const iron = COLORS.iron;
			const n = l > 9 ? 3 : 2;
			for (let i = 0; i < n; i++) {
				const x = -l / 2 + 0.5 + ((l - 1) * i) / (n - 1);
				m.beam("Leg", [x, -0.02, -0.85], [x, 1.75, -0.7], 0.22, 0.26, iron, "Metal");
				m.beam("Leg", [x, -0.02, 1.15], [x, 1.8, 0.75], 0.22, 0.26, iron, "Metal");
				m.block("Bearer", [0.22, 0.2, 1.9], [x, 1.66, 0], iron, "Metal");
				m.beam("Upright", [x, 1.6, 0.86], [x, 4, 1.42], 0.22, 0.24, iron, "Metal");
				if (i === 0 || i === n - 1) {
					m.block("Arm", [0.42, 0.18, 1.9], [x, 2.76, 0.12], aged(m, c, s.age), "Wood");
					m.block("Arm post", [0.2, 1, 0.2], [x, 2.2, -0.66], iron, "Metal");
				}
			}
			for (let k = 0; k < 4; k++) m.block("Slat", [l * m.near(0.006), 0.2, 0.42], [m.range(-0.04, 0.04), 1.85, -0.76 + k * 0.5], aged(m, c, s.age), "Wood");
			for (let k = 0; k < 3; k++) {
				const y = 2.4 + k * 0.62;
				m.block("Slat", [l * m.near(0.006), 0.46, 0.18], [m.range(-0.04, 0.04), y, 0.86 + (y - 1.6) * 0.233 - 0.14], aged(m, c, s.age), "Wood", [13, 0, 0]);
			}
		}
		const spots = [];
		for (let i = 0; i < Math.round(s.moss * l * 0.7); i++) spots.push([m.pick([-1, 1]) * l * m.range(0.25, 0.46), s.style === "stone" ? 1.94 : 1.92, m.range(0, 0.6)]);
		mossOn(m, spots, 0.45);
	},
};

export const fence = {
	about: "A straight run of fence along X.",
	settings: {
		length: { type: "number", min: 3, max: 90, default: 16 },
		height: { type: "number", min: 1.4, max: 12, default: 3.4 },
		style: { type: "string", options: ["picket", "rail", "stone", "rope"], default: "picket" },
		color: { type: "color", default: "", about: "empty for the style's own color" },
		gate: { type: "number", min: 0, max: 12, default: 0, about: "width of an open gap in the middle" },
		age: { type: "number", min: 0, max: 1, default: 0.3 },
		moss: { type: "number", min: 0, max: 1, default: 0 },
	},
	make(m, s) {
		const c = rgb(s.color || { picket: "#e8e0cf", rail: "#80603f", stone: "#918c84", rope: "#80603f" }[s.style]);
		const h = s.height;
		const runs = s.gate ? [[-s.length / 2, -s.gate / 2], [s.gate / 2, s.length / 2]] : [[-s.length / 2, s.length / 2]];
		for (const [a, b] of runs) {
			const len = b - a;
			if (len < 1) continue;
			if (s.style === "stone") {
				const rows = Math.max(2, Math.round(h / 0.9));
				for (let r = 0; r < rows; r++) {
					let x = a - (r % 2) * 0.3;
					while (x < b - 0.3) {
						const w = Math.min(m.range(1.1, 2.2), b - x);
						m.block("Stone", [w - 0.05, (h / rows) * 1.05, 1.5 - r * 0.1 + m.range(-0.12, 0.12)], [x + w / 2, (h / rows) * (r + 0.5) - 0.05, m.range(-0.04, 0.04)], m.vary(c, 0.09), "Slate", [0, m.range(-2, 2), m.range(-1.4, 1.4)]);
						x += w;
					}
				}
				const n = Math.max(1, Math.round(len / 2.4));
				for (let i = 0; i < n; i++) m.block("Cope", [len / n - 0.05, 0.36, 1.7], [a + (len * (i + 0.5)) / n, h + 0.12, 0], m.vary(shade(c, 1.08), 0.05), "Slate", [0, m.range(-1.5, 1.5), m.range(-1, 1)]);
				mossOn(m, Array.from({ length: Math.round(s.moss * len * 0.7) }, () => [m.range(a + 0.5, b - 0.5), h + 0.29, m.range(-0.4, 0.4)]), 0.8);
				continue;
			}
			const n = Math.max(1, Math.round(len / (s.style === "rope" ? 5 : 6)));
			const post = s.style === "picket" ? 0.5 : 0.62;
			const tops = [];
			for (let i = 0; i <= n; i++) {
				const x = a + (len * i) / n;
				const lean = m.range(-1.6, 1.6) * s.age;
				m.block("Post", [post, h + 0.5, post], [x, h / 2 + 0.1, 0], aged(m, shade(c, 0.93), s.age), "Wood", [lean, m.range(-3, 3), lean]);
				m.block("Post cap", [post + 0.22, 0.18, post + 0.22], [x, h + 0.42, 0], aged(m, shade(c, 0.86), s.age), "Wood", [lean, 0, lean]);
				tops.push(x);
			}
			for (let i = 0; i < n; i++) {
				const [p, q] = [tops[i], tops[i + 1]];
				if (s.style === "rope") {
					for (const y of [0.88, 0.5]) {
						const sag = [];
						for (let k = 0; k <= 5; k++) sag.push([p + ((q - p) * k) / 5, h * y - 0.42 * Math.sin((Math.PI * k) / 5), 0]);
						for (let k = 0; k < 5; k++) m.rod("Rope", sag[k], sag[k + 1], 0.2, m.vary(rgb("#c2a878"), 0.05), "Fabric");
					}
					continue;
				}
				for (const y of s.style === "picket" ? [0.28, 0.74] : [0.24, 0.54, 0.84]) {
					const tip = m.range(-0.12, 0.12) * s.age;
					m.beam("Rail", [p, h * y + tip, s.style === "picket" ? 0.18 : 0], [q, h * y - tip, s.style === "picket" ? 0.18 : 0], 0.24, s.style === "picket" ? 0.36 : 0.46, aged(m, shade(c, 0.95), s.age), "Wood");
				}
				if (s.style !== "picket") continue;
				const k = Math.max(1, Math.round((q - p) / 0.82));
				for (let j = 0; j < k; j++) {
					const x = p + ((q - p) * (j + 0.5)) / k;
					const tall = h * m.near(0.02);
					const tone = aged(m, c, s.age);
					const slip = m.range(-1.2, 1.2) * s.age;
					m.block("Picket", [0.5, tall - 0.2, 0.16], [x, 0.18 + (tall - 0.2) / 2, 0.0], tone, "Wood", [0, 0, slip]);
					// Two wedges make the point.
					for (const d of [-1, 1]) m.wedge("Picket tip", [0.15, 0.3, 0.25], [x + d * 0.125 - rad(slip) * tall * 0.5, 0.12 + tall, 0], tone, "Wood", [0, d * -90, 0]);
				}
			}
			mossOn(m, Array.from({ length: Math.round(s.moss * n * 1.4) }, () => [m.pick(tops), h + 0.5, 0]), 0.4);
		}
	},
};

export const railing = {
	about: "A handrail with balusters along X, or a full ring when radius is set: balconies, bridges, tower tops.",
	settings: {
		length: { type: "number", min: 2, max: 80, default: 10 },
		height: { type: "number", min: 1.5, max: 8, default: 3.2 },
		style: { type: "string", options: ["wood", "iron"], default: "wood" },
		color: { type: "color", default: "" },
		radius: { type: "number", min: 0, max: 40, default: 0, about: "0 for a straight run" },
	},
	make(m, s) {
		const iron = s.style === "iron";
		const c = rgb(s.color || (iron ? "#34373a" : "#7d5a3e"));
		if (s.radius) return void ring(m, s.radius, s.height, Math.max(8, Math.round(s.radius * 3)), c);
		const h = s.height;
		const mat = iron ? "Metal" : "Wood";
		const tone = (k = 1) => (iron ? shade(c, k) : aged(m, shade(c, k), 0.2));
		const n = Math.max(1, Math.round(s.length / 6));
		for (let i = 0; i <= n; i++) {
			const x = -s.length / 2 + (s.length * i) / n;
			m.block("Newel", [0.5, h + 0.25, 0.5], [x, h / 2 + 0.1, 0], tone(0.92), mat);
			m.block("Newel cap", [0.72, 0.2, 0.72], [x, h + 0.3, 0], tone(1.06), mat);
		}
		m.block("Handrail", [s.length + 0.02, 0.26, 0.44], [0, h - 0.02, 0], tone(1.05), mat);
		m.block("Foot rail", [s.length, 0.22, 0.32], [0, 0.42, 0], tone(0.96), mat);
		const k = Math.round(s.length / (iron ? 0.6 : 0.8));
		for (let i = 0; i < k; i++) m.block("Baluster", iron ? [0.13, h - 0.5, 0.13] : [0.26, h - 0.5, 0.26], [-s.length / 2 + (s.length * (i + 0.5)) / k, h / 2 + 0.2, 0], tone(), mat, iron ? [0, 45, 0] : undefined);
	},
};

export const stairs = {
	about: "Steps climbing toward +Z from the ground at the front. The top step ends level with the rise.",
	settings: {
		rise: { type: "number", min: 0.5, max: 40, default: 4 },
		width: { type: "number", min: 2, max: 40, default: 5 },
		material: { type: "string", options: ["wood", "stone"], default: "stone" },
		color: { type: "color", default: "" },
		rail: { type: "string", options: ["none", "one", "both"], default: "none" },
		moss: { type: "number", min: 0, max: 1, default: 0 },
	},
	make(m, s) {
		const n = Math.max(1, Math.round(s.rise / 0.72));
		const h = s.rise / n;
		const go = 1.25;
		const wood = s.material === "wood";
		const c = rgb(s.color || (wood ? "#85623f" : "#97928a"));
		for (let i = 0; i < n; i++) {
			const y = h * (i + 1);
			const z = go * (i + 0.5);
			if (wood) {
				m.block("Tread", [s.width, 0.24, go + 0.22], [0, y - 0.12, z - 0.08], aged(m, c, 0.25), "Wood");
				m.block("Riser", [s.width - 0.5, h, 0.14], [0, y - h / 2 - 0.1, z - go / 2 + 0.12], aged(m, shade(c, 0.8), 0.25), "Wood");
			} else {
				const parts = s.width > 6 ? 3 : 2;
				let x = -s.width / 2;
				for (let k = 0; k < parts; k++) {
					const w = k === parts - 1 ? s.width / 2 - x : (s.width / parts) * m.near(0.2);
					m.block("Step", [w - 0.04 - (i % 2) * 0.024, y + 0.1, go + 0.12], [x + w / 2, (y - 0.1) / 2 + k * 0.012, z - 0.05 + k * 0.02], m.vary(c, 0.055), "Slate");
					x += w;
				}
			}
		}
		if (wood) for (const x of [-1, 1]) m.beam("Stringer", [x * (s.width / 2 - 0.12), -0.02, -0.1], [x * (s.width / 2 - 0.12), s.rise - 0.36, go * n - 0.1], 0.3, 0.8, aged(m, shade(c, 0.76), 0.25), "Wood");
		const sides = { none: [], one: [1], both: [-1, 1] }[s.rail];
		for (const x of sides) {
			const at = x * (s.width / 2 - 0.25);
			for (const i of n > 5 ? [0, Math.floor(n / 2), n - 1] : [0, n - 1]) m.block("Post", [0.36, 3.2, 0.36], [at, h * (i + 1) + 1.5, go * (i + 0.5)], wood ? aged(m, shade(c, 0.85), 0.25) : COLORS.iron, wood ? "Wood" : "Metal");
			if (n > 1) m.beam("Handrail", [at, h + 3.1, go * 0.5 - 0.3], [at, s.rise + 3.1, go * (n - 0.5) + 0.3], 0.44, 0.26, wood ? aged(m, c, 0.2) : COLORS.iron, wood ? "Wood" : "Metal");
		}
		mossOn(m, Array.from({ length: Math.round(s.moss * n * 2) }, () => {
			const i = Math.floor(m.rand() * n);
			return [m.pick([-1, 1]) * s.width * m.range(0.3, 0.46), h * (i + 1) - 0.02, go * (i + 0.6)];
		}), 0.55);
	},
};

export const sign = {
	about: "A sign with words on it, facing -Z. post: a board on a post. hanging: a small board on a wall bracket, seen from the sides. board: fixed flat on a wall, back at z = 0. stop: a round metal flag on a pole, for bus stops.",
	settings: {
		text: { type: "string", default: "Welcome", about: "short; up to 24 letters" },
		style: { type: "string", options: ["post", "hanging", "board", "stop"], default: "post" },
		width: { type: "number", min: 1, max: 20, default: 4 },
		height: { type: "number", min: 1, max: 20, default: 6, about: "of the post; ignored for board and hanging" },
		color: { type: "color", default: "#7d5a3e" },
		text_color: { type: "color", default: "#f4ead6" },
	},
	make(m, s) {
		const c = rgb(s.color);
		const words = (face) => ({ text: { value: s.text.slice(0, 24), face, color: rgb(s.text_color) } });
		const w = s.width;
		const h = Math.max(0.8, w * 0.34);
		const board = (at, extra) => {
			m.block("Board", [w, h, 0.22], at, m.vary(c, 0.03), "Wood", undefined, extra);
			for (const y of [-1, 1]) m.block("Edge", [w + 0.3, 0.16, 0.34], [at[0], at[1] + (y * h) / 2, at[2]], m.vary(shade(c, 0.76), 0.04), "Wood");
			for (const x of [-1, 1]) m.block("Edge", [0.16, h + 0.02, 0.33], [at[0] + (x * w) / 2, at[1], at[2]], m.vary(shade(c, 0.78), 0.04), "Wood");
		};
		if (s.style === "board") return board([0, h / 2 + 0.08, -0.16], words("Front"));
		if (s.style === "hanging") {
			m.block("Plate", [0.3, 1, 0.12], [0, h + 0.6, -0.06], COLORS.iron, "Metal");
			m.block("Bracket", [0.14, 0.14, w + 0.6], [0, h + 0.75, -w / 2 - 0.3], COLORS.iron, "Metal");
			m.beam("Bracket", [0, h + 0.3, -0.1], [0, h + 0.7, -0.9], 0.1, 0.12, COLORS.iron, "Metal");
			for (const z of [0.25, 0.75]) m.rod("Chain", [0, h, -0.3 - w * z], [0, h + 0.75, -0.3 - w * z], 0.08, COLORS.iron, "Metal");
			m.within([0, 0, -w / 2 - 0.3], [0, 90, 0], () => board([0, h / 2, 0], words("Front")));
			return;
		}
		if (s.style === "stop") {
			const iron = rgb("#3b4144");
			m.block("Foot", [1.3, 0.3, 1.3], [0, 0.1, 0], m.vary(COLORS.stone, 0.04), "Slate");
			m.rod("Pole", [0, 0.1, 0], [0, s.height + 0.3, 0], 0.26, iron, "Metal");
			m.cylinder("Pole cap", 0.36, 0.16, [0, s.height + 0.34, 0], shade(iron, 1.2), "Metal");
			const d = Math.min(w, 3);
			const y = s.height - d / 2;
			m.cylinder("Disc", d, 0.16, [0, y, -0.2], rgb("#f4ead6"), "Metal", "z");
			m.cylinder("Disc", d * 0.86, 0.2, [0, y, -0.2], c, "Metal", "z");
			m.block("Name plate", [d * 1.14, d * 0.3, 0.24], [0, y, -0.21], rgb("#f4ead6"), "SmoothPlastic", undefined, { text: { value: s.text.slice(0, 24), face: "Front", color: shade(c, 0.6) } });
			m.block("Timetable", [1.1, 1.5, 0.12], [0, s.height * 0.47, -0.17], rgb("#f1ebdd"), "SmoothPlastic");
			m.block("Timetable frame", [1.26, 1.66, 0.1], [0, s.height * 0.47, -0.12], iron, "Metal");
			for (let i = 0; i < 5; i++) m.block("Line", [i ? 0.8 * m.range(0.7, 1) : 0.6, i ? 0.05 : 0.14, 0.05], [i ? -0.05 : -0.12, s.height * 0.47 + 0.52 - i * 0.24, -0.22], i ? rgb("#8d8a82") : c, "SmoothPlastic");
			return;
		}
		m.block("Post", [0.5, s.height + 0.4, 0.5], [0, s.height / 2 + 0.1, 0.14], aged(m, COLORS.wood, 0.3), "Wood");
		m.block("Post cap", [0.74, 0.18, 0.74], [0, s.height + 0.36, 0.14], aged(m, COLORS.darkWood, 0.3), "Wood");
		board([0, s.height - h / 2 - 0.2, -0.18], words("Front"));
		m.block("Foot", [1.1, 0.4, 1.1], [0, 0.12, 0.14], m.vary(COLORS.stone, 0.06), "Slate", [0, 9, 0]);
	},
};

const GOODS = {
	apples: ["#b8402f", "#c9583a", "#a93a30"],
	oranges: ["#e08a33", "#dd7c2c", "#e79b45"],
	greens: ["#6f9a45", "#5c8a3e", "#86aa55"],
	bread: ["#c58c4c", "#b87b3f", "#d09b5b"],
	pumpkins: ["#d0762c", "#c7682a", "#dc8638"],
	lemons: ["#e6c94d", "#dfbd3f", "#ecd368"],
	plums: ["#6b4670", "#5c3d66", "#7a4f7c"],
};

function heap(m, kind, w, d, y) {
	const colors = GOODS[kind].map(rgb);
	const size = { bread: 0.6, pumpkins: 0.95, greens: 0.72 }[kind] || 0.52;
	const nx = Math.max(1, Math.floor(w / (size * (kind === "bread" ? 1.6 : 0.96))));
	const nz = Math.max(1, Math.floor(d / (size * 0.96)));
	const one = (x, h, z) => {
		const c = m.vary(m.pick(colors), 0.05);
		if (kind === "bread") {
			m.block("Loaf", [size * 1.42, size * 0.6, size * 0.78], [x, h - 0.07, z], c, "Sand", [0, m.range(-7, 7), 0]);
			m.block("Crust", [size * 1.2, size * 0.3, size * 0.56], [x, h + 0.13, z], shade(c, 1.14), "Sand", [0, m.range(-7, 7), 0]);
		}
		else if (kind === "greens") {
			m.ball("Leaves", size * m.near(0.08), [x, h, z], c, "Grass");
			m.ball("Leaves", size * 0.72, [x + m.range(-0.08, 0.08), h + 0.08, z + m.range(-0.08, 0.08)], shade(c, 1.12), "Grass");
		} else {
			m.ball("Fruit", size * m.near(0.07), [x, h, z], c, "SmoothPlastic");
			if (kind === "pumpkins") m.block("Stalk", [0.12, 0.24, 0.12], [x, h + size * 0.52, z], rgb("#6b7040"), "Wood", [0, 0, 12]);
		}
	};
	for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) one(((i + 0.5) / nx - 0.5) * w + m.range(-0.04, 0.04), y + m.range(-0.04, 0.05), ((k + 0.5) / nz - 0.5) * d + m.range(-0.04, 0.04));
	if (kind !== "pumpkins" && kind !== "bread") for (let i = 0; i < nx - 1; i++) for (let k = 0; k < nz - 1; k++) if (m.chance(0.72)) one(((i + 1) / nx - 0.5) * w, y + size * 0.44, ((k + 1) / nz - 0.5) * d);
}

const goodsSetting = (def) => ({ type: "string", options: ["empty", ...Object.keys(GOODS)], default: def });

export const crate = {
	about: "A slatted wooden crate, open and heaped with goods, or closed.",
	settings: {
		size: { type: "number", min: 1, max: 10, default: 2.6 },
		goods: { ...goodsSetting("empty"), about: "empty gives a closed crate" },
		tilt: { type: "number", min: 0, max: 30, default: 0, about: "degrees the open top tips toward -Z, for display" },
		color: { type: "color", default: "#a07a50" },
		age: { type: "number", min: 0, max: 1, default: 0.25 },
	},
	make(m, s) {
		const c = rgb(s.color);
		const w = s.size;
		const open = s.goods !== "empty";
		const d = open ? w * 0.74 : w;
		const h = open ? w * 0.46 : w * 0.92;
		const rows = open ? 2 : 4;
		m.within([0, s.tilt ? Math.sin(rad(s.tilt)) * d * 0.5 : 0, 0], [-s.tilt, 0, 0], () => {
			m.block("Bottom", [w - 0.1, 0.14, d - 0.1], [0, 0.1, 0], aged(m, shade(c, 0.7), s.age), "Wood");
			for (let r = 0; r < rows; r++) {
				const y = (h * (r + 0.5)) / rows;
				const tall = h / rows - 0.07;
				for (const z of [-1, 1]) m.block("Slat", [w, tall, 0.14], [0, y + 0.02, z * (d / 2 - 0.07)], aged(m, c, s.age), "Wood");
				for (const x of [-1, 1]) m.block("Slat", [0.13, tall, d - 0.3], [x * (w / 2 - 0.09), y + 0.02, 0], aged(m, c, s.age), "Wood");
			}
			for (const x of [-1, 1]) for (const z of [-1, 1]) m.block("Corner", [0.3, h + 0.02, 0.12], [x * (w / 2 - 0.17), h / 2 + 0.01, z * (d / 2 + 0.03)], aged(m, shade(c, 0.86), s.age), "Wood");
			if (open) {
				m.block("Straw", [w - 0.3, 0.2, d - 0.3], [0, h * 0.52, 0], rgb("#cdb377"), "Grass");
				return heap(m, s.goods, w - 0.42, d - 0.42, h * 0.52 + 0.3);
			}
			m.block("Inside", [w - 0.34, h - 0.2, d - 0.34], [0, h / 2, 0], shade(c, 0.42), "Wood");
			for (let i = 0; i < 4; i++) m.block("Lid", [w * 0.98, 0.14, d / 4 - 0.05], [0, h + 0.07, -d / 2 + (d * (i + 0.5)) / 4], aged(m, c, s.age), "Wood", [0, m.range(-0.5, 0.5), 0]);
			for (const x of [-1, 1]) m.block("Batten", [0.32, 0.14, d * 0.96], [x * w * 0.32, h + 0.2, 0], aged(m, shade(c, 0.88), s.age), "Wood");
			for (const z of [-1, 1]) m.beam("Brace", [-w / 2 + 0.35, 0.25, z * (d / 2 + 0.02)], [w / 2 - 0.35, h - 0.25, z * (d / 2 + 0.02)], 0.08, 0.3, aged(m, shade(c, 0.9), s.age), "Wood");
		});
		// A tipped crate leans on a block at the back.
		if (s.tilt) m.block("Chock", [w * 0.7, Math.sin(rad(s.tilt)) * d * 0.98, 0.4], [0, Math.sin(rad(s.tilt)) * d * 0.49, d * 0.36], aged(m, shade(c, 0.75), s.age), "Wood");
	},
};

export const barrel = {
	about: "A wooden barrel with iron hoops, standing.",
	settings: {
		height: { type: "number", min: 1, max: 9, default: 3.2 },
		color: { type: "color", default: "#8c6340" },
		goods: goodsSetting("empty"),
		age: { type: "number", min: 0, max: 1, default: 0.25 },
	},
	make(m, s) {
		const h = s.height;
		const r = h * 0.36;
		const c = rgb(s.color);
		const n = 12;
		// Two rings of staves lean in from a wide middle.
		for (const up of [0, 1])
			for (let i = 0; i < n; i++)
				m.within([0, h / 2, 0], [0, (i * 360) / n, 0], () =>
					m.block("Stave", [2 * r * Math.tan(Math.PI / n) + 0.01 + up * 0.012, h * 0.51, 0.2], [0, (up ? 1 : -1) * h * 0.245 + (i % 2) * 0.012, -r * 0.93 + 0.1 + (i % 2) * 0.012], aged(m, c, s.age), "Wood", [up ? 8 : -8, 0, 0]));
		m.cylinder("Inside", r * 1.62, h * 0.9, [0, h * 0.47, 0], shade(c, 0.45), "Wood");
		for (const [y, k] of [[0.09, 1.86], [0.3, 2.03], [0.7, 2.03], [0.91, 1.86]]) m.cylinder("Hoop", r * k, h * 0.055, [0, h * y, 0], COLORS.iron, "Metal");
		if (s.goods === "empty") for (let i = 0; i < 3; i++) m.block("Lid", [r * [1.05, 1.5, 1.05][i], 0.12, r * 0.44], [0, h * 0.945, (i - 1) * r * 0.46], aged(m, shade(c, 0.95), s.age), "Wood");
		else heap(m, s.goods, r * 1.1, r * 1.1, h * 0.98);
	},
};

export const awning = {
	about: "A striped cloth canopy that slopes toward -Z, with a scalloped front. Its back edge is at z = 0, y = 0; fix it to a wall or a post_frame.",
	settings: {
		width: { type: "number", min: 2, max: 40, default: 10 },
		depth: { type: "number", min: 1, max: 20, default: 5 },
		drop: { type: "number", min: 0.3, max: 8, default: 1.8, about: "how much lower the front edge is" },
		color: { type: "color", default: "#b5533f" },
		second_color: { type: "color", default: "#f1e8d6" },
		struts: { type: "boolean", default: true, about: "arms back to the wall" },
	},
	make(m, s) {
		const n = Math.max(3, Math.round(s.width / 1.25)) | 1;
		const w = s.width / n;
		const long = Math.hypot(s.depth, s.drop);
		const tilt = (Math.atan2(s.drop, s.depth) * 180) / Math.PI;
		for (let i = 0; i < n; i++) {
			const c = rgb(i % 2 ? s.second_color : s.color);
			const x = -s.width / 2 + w * (i + 0.5);
			// Cloth sags: a steeper strip at the back, a flatter one at the front.
			m.within([x, 0, 0], [-tilt - 3, 0, 0], () => m.block("Cloth", [w + 0.01, 0.12, long * 0.53], [0, (i % 2) * 0.012, -long * 0.25], m.vary(c, 0.02), "Fabric"));
			m.within([x, -s.drop, -s.depth], [-tilt + 3, 0, 0], () => m.block("Cloth", [w + 0.03, 0.12, long * 0.53], [0, (i % 2) * 0.012, long * 0.25], m.vary(c, 0.02), "Fabric"));
			m.block("Valance", [w - 0.02, 0.5, 0.1], [x, -s.drop - 0.24, -s.depth], m.vary(shade(c, 0.96), 0.02), "Fabric");
			m.cylinder("Scallop", w - 0.03, 0.09, [x, -s.drop - 0.49, -s.depth], m.vary(shade(c, 0.96), 0.02), "Fabric", "z");
		}
		m.block("Rail", [s.width + 0.2, 0.26, 0.26], [0, -0.1, 0.02], aged(m, COLORS.wood, 0.2), "Wood");
		m.block("Rail", [s.width + 0.1, 0.2, 0.2], [0, -s.drop - 0.12, -s.depth + 0.14], aged(m, COLORS.wood, 0.2), "Wood");
		if (s.struts) for (const x of [-1, 1]) m.beam("Strut", [x * (s.width / 2 - 0.25), -s.drop - 0.12, -s.depth + 0.15], [x * (s.width / 2 - 0.25), -s.drop - 0.12, 0.1], 0.14, 0.16, COLORS.iron, "Metal");
	},
};

export const stall_table = {
	about: "A market counter with a plank front, facing -Z, with goods laid out in tilted trays.",
	settings: {
		width: { type: "number", min: 3, max: 30, default: 9 },
		depth: { type: "number", min: 2, max: 10, default: 3.4 },
		height: { type: "number", min: 1.6, max: 5, default: 3 },
		goods: { type: "list", options: Object.keys(GOODS), default: ["apples", "greens", "oranges"], about: "one tray each, left to right" },
		color: { type: "color", default: "#8f6845" },
		cloth: { type: "color", default: "", about: "a cloth over the front; empty for bare boards" },
		age: { type: "number", min: 0, max: 1, default: 0.25 },
	},
	make(m, s) {
		const c = rgb(s.color);
		const [w, d, h] = [s.width, s.depth, s.height];
		for (let i = 0; i < 4; i++) m.block("Top", [w + 0.4, 0.26, (d + 0.3) / 4 - 0.03], [m.range(-0.04, 0.04), h - 0.13, -(d + 0.3) / 2 + ((d + 0.3) * (i + 0.5)) / 4], aged(m, c, s.age), "Wood");
		for (const x of [-1, 1]) for (const z of [-1, 1]) m.block("Leg", [0.42, h - 0.2, 0.42], [x * (w / 2 - 0.25), h / 2 - 0.1, z * (d / 2 - 0.25)], aged(m, shade(c, 0.78), s.age), "Wood");
		const n = Math.max(3, Math.round(w / 0.95));
		for (let i = 0; i < n; i++) m.block("Front", [w / n - 0.04, h - 0.62, 0.16], [-w / 2 + (w * (i + 0.5)) / n, h / 2 - 0.02, -d / 2 + 0.05], aged(m, shade(c, 0.92), s.age), "Wood");
		m.block("Shelf", [w - 0.5, 0.18, d - 0.6], [0, 0.8, 0.1], aged(m, shade(c, 0.8), s.age), "Wood");
		if (s.cloth) {
			const k = rgb(s.cloth);
			m.block("Cloth", [w * 0.62, 0.08, d + 0.42], [0, h + 0.02, 0], k, "Fabric");
			m.block("Cloth", [w * 0.62, h * 0.36, 0.09], [0, h - h * 0.17, -d / 2 - 0.2], shade(k, 0.96), "Fabric");
		}
		const count = s.goods.length;
		const each = (w - 0.4) / Math.max(1, count);
		s.goods.forEach((g, i) => {
			const x = -w / 2 + 0.2 + each * (i + 0.5);
			m.within([x, h + 0.36, -0.08], [-13, 0, 0], () => {
				const [tw, td] = [each - 0.2, d * 0.78];
				m.block("Tray", [tw, 0.12, td], [0, 0, 0], aged(m, shade(c, 0.85), s.age), "Wood");
				for (const z of [-1, 1]) m.block("Tray side", [tw + 0.06, 0.42, 0.12], [0, 0.17, z * (td / 2)], aged(m, c, s.age), "Wood");
				for (const q of [-1, 1]) m.block("Tray side", [0.14, 0.37, td - 0.1], [q * (tw / 2), 0.14, 0], aged(m, c, s.age), "Wood");
				heap(m, g, tw - 0.24, td - 0.24, 0.3);
			});
			m.block("Prop", [each * 0.5, 0.66, 0.3], [x, h + 0.3, d * 0.27], aged(m, shade(c, 0.7), s.age), "Wood");
			m.block("Price", [0.62, 0.46, 0.12], [x + each * 0.24, h + 0.26, -d / 2 - 0.12], rgb("#2f3a36"), "Slate", [-8, m.range(-6, 6), 0]);
			m.block("Price line", [0.36, 0.06, 0.05], [x + each * 0.24, h + 0.3, -d / 2 - 0.185], rgb("#e9e4d6"), "SmoothPlastic", [-8, 0, 4]);
		});
	},
};

export const pond = {
	about: "A small still pond ringed with stones; its water lies just below y = 0.",
	settings: {
		width: { type: "number", min: 4, max: 40, default: 11 },
		depth: { type: "number", min: 4, max: 40, default: 8 },
		lilies: { type: "number", min: 0, max: 12, default: 4 },
		color: { type: "color", default: "#4f8585" },
	},
	make(m, s) {
		const [a, b] = [s.width / 2, s.depth / 2];
		// Three turned slabs round off the corners. They sit just above the ground, so no hole is needed.
		for (const [k, turn, y] of [[1, 0, 0], [0.9, 24, 0.004], [0.9, -24, 0.008]]) m.block("Water", [a * 1.62 * k, 0.12, b * 1.62 * k], [0, 0.03 + y, 0], rgb(s.color), "SmoothPlastic", [0, turn * (b / a), 0], { reflectance: 0.22, castShadow: false });
		const n = Math.round((a + b) * 2.1);
		for (let i = 0; i < n; i++) {
			const t = (i / n) * 6.283;
			const w = m.range(1, 1.8);
			m.block("Stone", [w, m.range(0.5, 0.95), m.range(0.8, 1.3)], [Math.cos(t) * a, 0.14, Math.sin(t) * b], m.vary(COLORS.stone, 0.09), "Slate", [m.range(-8, 8), (-t * 180) / Math.PI + 90 + m.range(-14, 14), m.range(-8, 8)]);
		}
		for (let i = 0; i < s.lilies; i++) {
			const t = i * 2.4 + m.range(-0.3, 0.3);
			const r = m.range(0.25, 0.68);
			const [x, z] = [Math.cos(t) * a * r, Math.sin(t) * b * r];
			m.cylinder("Lily pad", m.range(0.9, 1.4), 0.07, [x, 0.12 + i * 0.002, z], m.vary(rgb("#5f8f4a"), 0.08), "Grass");
			if (i % 2 === 0) for (const turn of [0, 45]) m.block("Lily", [0.42, 0.24, 0.42], [x, 0.24, z], m.vary(rgb("#f0dfe2"), 0.03), "SmoothPlastic", [0, turn, 0]);
		}
	},
};
