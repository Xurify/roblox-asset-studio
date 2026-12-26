import { COLORS, drum, mix, rgb, shade } from "./maker.js";
import { IDENTITY, add, lerp, mul, pose } from "../cframe.js";

const BLOOMS = ["#e9a7b4", "#f3d36b", "#f2efe6", "#c98bc4", "#e2734f"].map(rgb);

// A crown of leaves: many small tumbled blocks over a core, darker below and lighter where the sun lands.
// Small blocks matter: with a few big ones the eye sees boxes, not leaves.
function crown(m, center, [rx, ry, rz], color, count, material = "LeafyGrass") {
	m.block("Leaves", [rx * 1.3, ry * 1.25, rz * 1.3], center, shade(color, 0.72), material, [m.range(-12, 12), m.range(0, 90), m.range(-12, 12)]);
	m.block("Leaves", [rx * 1.25, ry * 1.2, rz * 1.25], center, shade(color, 0.76), material, [m.range(25, 40), m.range(0, 90), m.range(25, 40)]);
	// Leaves stay leaf-sized: a bigger crown gets more of them, not bigger ones.
	const more = Math.min(2.6, Math.max(1, Math.max(rx, rz) / 2.6));
	const n = Math.round(count * 2.6 * more);
	for (let i = 0; i < n; i++) {
		// Golden-angle steps spread the clumps evenly without a visible pattern.
		const y = 1 - (2 * (i + 0.5)) / n;
		const ring = Math.sqrt(1 - y * y);
		const turn = i * 2.39996 + m.range(-0.25, 0.25);
		const at = add(center, [Math.cos(turn) * ring * rx * 0.8, y * ry * 0.76, Math.sin(turn) * ring * rz * 0.8]);
		const s = m.range(0.42, 0.62) / Math.sqrt(more) + (more - 1) * 0.03;
		const light = 0.82 + (y + 1) * 0.16;
		m.block("Leaves", [rx * s, ry * s, rz * s], at, m.vary(shade(color, light), 0.05), material, [m.range(-45, 45), m.range(0, 90), m.range(-45, 45)]);
	}
}

// A trunk of short lengths that thin out and bend as they rise. Returns the points along it.
function trunk(m, height, thick, lean, color, material, bands) {
	const steps = Math.max(3, Math.round(height / 2));
	const dir = m.range(0, Math.PI * 2);
	const line = [];
	for (let i = 0; i <= steps; i++) {
		const t = i / steps;
		const off = Math.tan((lean * Math.PI) / 180) * height * t * t;
		const wob = i ? 0.12 * thick : 0;
		line.push([Math.cos(dir) * off + m.range(-wob, wob), t * height, Math.sin(dir) * off + m.range(-wob, wob)]);
	}
	for (let i = 0; i < steps; i++) {
		const d = thick * (1 - (i / steps) * 0.45);
		const a = i ? lerp(line[i], line[i + 1], -0.08) : [0, -0.2, 0];
		m.rod("Trunk", a, lerp(line[i], line[i + 1], 1.06), d, m.vary(color, 0.05), material);
		if (bands && i) m.rod("Bark", lerp(line[i], line[i + 1], m.range(0.2, 0.4)), lerp(line[i], line[i + 1], m.range(0.45, 0.55)), d + 0.04, bands, material);
	}
	return line;
}

function roots(m, thick, color, material) {
	const n = 4 + Math.floor(m.rand() * 2);
	const start = m.range(0, 90);
	for (let i = 0; i < n; i++)
		m.within([0, 0, 0], [0, start + (i * 360) / n + m.range(-14, 14), 0], () => {
			const l = thick * m.range(0.7, 1.05);
			const h = thick * m.range(0.55, 1);
			m.wedge("Root", [thick * 0.34, h, l], [0, h / 2 - 0.12, -thick * 0.3 - l / 2 + 0.12], m.vary(color, 0.06), material);
		});
}

export const tree = {
	about: "A tree. Kinds: oak (broad, round crown), birch (slim and pale), pine (tiers), cypress (tall and narrow), blossom (pink), bare (no leaves).",
	settings: {
		height: { type: "number", min: 6, max: 45, default: 16, about: "studs to the top" },
		kind: { type: "string", options: ["oak", "birch", "pine", "cypress", "blossom", "bare"], default: "oak" },
		lean: { type: "number", min: 0, max: 20, default: 3, about: "degrees; 2 to 6 looks natural" },
		fullness: { type: "number", min: 0.5, max: 1.5, default: 1, about: "width of the crown" },
		leaf_color: { type: "color", default: "", about: "empty for the kind's own color" },
	},
	make(m, s) {
		const own = { oak: "#5f8a3c", birch: "#93a94a", pine: "#3f6b48", cypress: "#46683d", blossom: "#e6a3b2", bare: "#5f8a3c" }[s.kind];
		const leaf = rgb(s.leaf_color || own);
		const bark = s.kind === "birch" ? rgb("#d9d2c2") : s.kind === "blossom" ? rgb("#5e4238") : COLORS.wood.map((x) => x * 0.8);
		const slim = { oak: 0.085, birch: 0.05, pine: 0.055, cypress: 0.05, blossom: 0.075, bare: 0.08 }[s.kind];
		const thick = Math.max(0.6, s.height * slim);
		if (s.kind === "pine" || s.kind === "cypress") {
			const line = trunk(m, s.height * 0.82, thick, s.lean, bark, "Wood");
			roots(m, thick, bark, "Wood");
			const at = (t) => {
				const k = Math.min(line.length - 1.001, (t / 0.82) * (line.length - 1));
				return lerp(line[Math.floor(k)], line[Math.floor(k) + 1], k % 1);
			};
			if (s.kind === "cypress") {
				// A spindle of leaning facets: widest a third of the way up, drawn to a point.
				const wide = s.height * 0.115 * s.fullness;
				const shape = [[0.07, 0.45], [0.16, 0.86], [0.32, 1], [0.52, 0.86], [0.7, 0.6], [0.84, 0.36]];
				for (let i = 0; i + 1 < shape.length; i++) {
					const [[t0, r0], [t1, r1]] = [shape[i], shape[i + 1]];
					const c = at(Math.min((t0 + t1) / 2, 0.8));
					const h = (t1 - t0) * s.height;
					m.within([c[0], 0, c[2]], [0, 0, 0], () => drum(m, "Leaves", r0 * wide, r1 * wide, t0 * s.height - 0.05, h + 0.1, 9, Math.min(r0, 0.9) * wide * 0.8 + 0.1, shade(leaf, 0.86 + t0 * 0.3), "LeafyGrass", { spin: i * 17, vary: 0.06 }));
				}
				const tip = at(0.8);
				for (const turn of [0, 45]) m.within([tip[0], s.height * 0.82, tip[2]], [m.range(-2, 2), turn, 0], () => {
					const q = wide * 0.72;
					for (let k = 0; k < 4; k++) m.within([0, 0, 0], [0, k * 90, 0], () => m.corner("Leaves", [q / 2, s.height * 0.18, q / 2], [-q / 4, s.height * 0.09, q / 4], m.vary(shade(leaf, 1.12), 0.03), "LeafyGrass"));
				});
				for (let i = 0; i < s.height * 1.3; i++) {
					// Loose tufts, so it reads as a plant and not a turned post.
					const t = m.range(0.12, 0.78);
					const k = shape.findIndex(([q]) => q > t);
					const [[t0, r0], [t1, r1]] = [shape[k - 1], shape[k]];
					const rr = wide * (r0 + ((r1 - r0) * (t - t0)) / (t1 - t0));
					const c = at(Math.min(t, 0.8));
					m.within([c[0], t * s.height, c[2]], [0, m.range(0, 360), 0], () => m.block("Leaves", [wide * 0.5, wide * m.range(0.8, 1.3), wide * 0.3], [0, 0, -rr * 0.94], m.vary(shade(leaf, 0.92 + t * 0.26), 0.07), "LeafyGrass", [m.range(4, 16), m.range(-20, 20), m.range(-12, 12)]));
				}
				return;
			}
			const tiers = Math.max(4, Math.round(s.height / 3));
			for (let i = 0; i < tiers; i++) {
				const t = i / (tiers - 1);
				const y = s.height * (0.2 + t * 0.62);
				const w = s.height * 0.5 * s.fullness * (1 - t * 0.76);
				const h = s.height * (0.27 - t * 0.09);
				const c = at(Math.min(0.81, y / s.height));
				// Two pyramids a few degrees apart break up the clean square edge.
				for (const [k, turn] of [[1, 0], [0.92, 45]])
					m.within([c[0], y, c[2]], [m.range(-3, 3), i * 31 + turn + m.range(-6, 6), m.range(-3, 3)], () => {
						const tone = m.vary(shade(leaf, 0.82 + t * 0.34 + (turn ? 0.06 : 0)), 0.04);
						for (let q = 0; q < 4; q++)
							m.within([0, 0, 0], [0, q * 90, 0], () => m.corner("Needles", [(w * k) / 2, h * k, (w * k) / 2], [(-w * k) / 4, (h * k) / 2, (w * k) / 4], shade(tone, q % 2 ? 0.97 : 1.02), "LeafyGrass"));
					});
			}
			return;
		}
		const stem = s.height * (s.kind === "birch" ? 0.72 : 0.56);
		const line = trunk(m, stem, thick, s.lean, bark, "Wood", s.kind === "birch" ? rgb("#4a443e") : null);
		roots(m, thick, bark, "Wood");
		const top = line.at(-1);
		const reach = s.height * 0.26 * s.fullness;
		const limbs = s.kind === "birch" ? 3 : 5;
		const start = m.range(0, 6);
		const ends = [];
		for (let i = 0; i < limbs; i++) {
			const turn = start + (i / limbs) * Math.PI * 2 + m.range(-0.25, 0.25);
			const from = lerp(line.at(-2), top, m.range(0.1, 0.9));
			const up = s.height * m.range(0.08, 0.2);
			const end = add(from, [Math.cos(turn) * reach * 0.72, up, Math.sin(turn) * reach * 0.72]);
			m.rod("Branch", from, end, thick * 0.4, m.vary(bark, 0.06), "Wood");
			ends.push(end);
			if (s.kind === "bare")
				for (let k = 0; k < 3; k++) {
					const knot = lerp(from, end, m.range(0.55, 0.98));
					const twig = add(knot, [Math.cos(turn + m.range(-0.9, 0.9)) * reach * 0.45, s.height * m.range(0.06, 0.16), Math.sin(turn + m.range(-0.9, 0.9)) * reach * 0.45]);
					m.rod("Twig", knot, twig, thick * 0.17, m.vary(bark, 0.08), "Wood");
				}
		}
		if (s.kind === "bare") {
			for (let k = 0; k < 3; k++) m.rod("Branch", top, add(top, [m.range(-1, 1) * reach * 0.5, s.height * m.range(0.22, 0.38), m.range(-1, 1) * reach * 0.5]), thick * 0.3, m.vary(bark, 0.08), "Wood");
			return;
		}
		const slimCrown = s.kind === "birch";
		const r = slimCrown ? reach * 0.62 : reach * 0.8;
		const tall = slimCrown ? s.height * 0.25 : s.height * 0.2;
		crown(m, add(top, [0, tall * 0.85, 0]), [r * 1.15, tall * 1.1, r * 1.15], leaf, slimCrown ? 6 : 8);
		for (const e of ends) crown(m, add(e, [0, tall * 0.2, 0]), [r * m.range(0.7, 0.9), tall * m.range(0.66, 0.82), r * m.range(0.7, 0.9)], shade(leaf, m.range(0.93, 1.03)), 5);
	},
};

export const bush = {
	about: "A low rounded shrub, or a clipped hedge. Can flower.",
	settings: {
		width: { type: "number", min: 1.5, max: 30, default: 4 },
		height: { type: "number", min: 1, max: 9, default: 2.6 },
		depth: { type: "number", min: 1.2, max: 12, default: 3 },
		clipped: { type: "boolean", default: false, about: "true for a square-cut hedge" },
		flowers: { type: "number", min: 0, max: 1, default: 0 },
		flower_color: { type: "color", default: "#e9a7b4" },
		leaf_color: { type: "color", default: "#5a8040" },
	},
	make(m, s) {
		const leaf = rgb(s.leaf_color);
		if (s.clipped) {
			const n = Math.max(1, Math.round(s.width / 2.4));
			const w = s.width / n;
			for (let i = 0; i < n; i++) {
				const x = -s.width / 2 + w * (i + 0.5);
				const h = s.height * m.near(0.03);
				m.block("Hedge", [w * 1.06, h, s.depth * m.near(0.04)], [x, h / 2 - 0.05, 0], m.vary(leaf, 0.05), "LeafyGrass", [0, m.range(-2, 2), 0]);
				for (let k = 0; k < 4; k++) {
					const b = m.range(0.7, 1.2);
					m.block("Sprig", [b, b * 0.6, b], [x + m.range(-w, w) * 0.38, h - m.range(0.1, 0.24), m.range(-1, 1) * s.depth * 0.34], m.vary(shade(leaf, 1.1), 0.07), "LeafyGrass", [m.range(-16, 16), m.range(0, 90), m.range(-16, 16)]);
				}
			}
		} else {
			const n = Math.max(1, Math.round(s.width / (s.depth * 0.75)));
			for (let i = 0; i < n; i++) {
				const w = Math.min(s.width / n, s.width) * 0.62;
				const h = s.height * m.range(0.82, 1) * 0.6;
				crown(m, [(-s.width / 2 + (s.width / n) * (i + 0.5)) * 0.92, h * 0.72, m.range(-0.1, 0.1) * s.depth], [w, h, s.depth * 0.62], shade(leaf, m.range(0.93, 1.06)), 8);
			}
		}
		const bloom = rgb(s.flower_color);
		// The leaves already carry the piece's place in the world, so the blooms must not move twice.
		m.frame = IDENTITY;
		const leaves = m.parts.slice(s.clipped ? 0 : 2);
		for (let i = 0; i < Math.round(s.flowers * s.width * 7); i++) {
			// Blooms sit on a leaf block's own upper face, so none hang in the air.
			const host = m.pick(leaves);
			const f = host.size;
			const side = m.pick([[0, 1], [2, -1], [2, 1], [1, 1], [1, 1]]);
			const local = [m.range(-0.36, 0.36) * f[0], m.range(-0.3, 0.36) * f[1], m.range(-0.36, 0.36) * f[2]];
			local[side[0]] = (side[1] * f[side[0]]) / 2;
			const c = host.cf;
			const at = [0, 1, 2].map((r) => c[r] + c[3 + r * 3] * local[0] + c[4 + r * 3] * local[1] + c[5 + r * 3] * local[2]);
			const b = m.range(0.24, 0.4);
			if (at[1] > 0.5) m.block("Bloom", [b, b, b], at, m.vary(bloom, 0.09), "SmoothPlastic", [m.range(0, 60), m.range(0, 90), m.range(0, 60)]);
		}
	},
};

export const flowers = {
	about: "A loose patch of grass blades and flowers to soften a wall's foot or a path's edge.",
	settings: {
		width: { type: "number", min: 1, max: 24, default: 4 },
		depth: { type: "number", min: 0.6, max: 24, default: 2 },
		blooms: { type: "number", min: 0, max: 1, default: 0.5, about: "0 for grass only" },
		color: { type: "color", default: "", about: "empty for mixed meadow colors" },
	},
	make(m, s) {
		const n = Math.min(70, Math.round(s.width * s.depth * 1.6) + 3);
		for (let i = 0; i < n; i++) {
			const at = [m.range(-0.5, 0.5) * s.width, 0, m.range(-0.5, 0.5) * s.depth];
			const h = m.range(0.5, 1.25);
			for (let k = 0; k < 2; k++) {
				const tall = h * m.range(0.7, 1);
				m.within(at, [0, m.range(0, 360), 0], () => m.wedge("Blade", [0.09, tall, 0.3], [k * 0.08, tall / 2 - 0.1, 0], m.vary(rgb("#6f9443"), 0.12), "Grass", [m.range(-12, 12), 0, m.range(-14, 14)], { castShadow: false }));
			}
			if (m.rand() > s.blooms) continue;
			const c = s.color ? rgb(s.color) : m.pick(BLOOMS);
			const top = h + m.range(0.1, 0.5);
			m.rod("Stem", [at[0], -0.1, at[2]], [at[0] + 0.05, top, at[2]], 0.08, rgb("#5d7f3a"), "Grass");
			m.within([at[0] + 0.05, top, at[2]], [m.range(-20, 20), m.range(0, 90), m.range(-20, 20)], () => {
				m.block("Petals", [0.42, 0.1, 0.42], [0, 0, 0], m.vary(c, 0.07), "SmoothPlastic");
				m.block("Petals", [0.4, 0.08, 0.4], [0, 0.03, 0], m.vary(shade(c, 1.06), 0.05), "SmoothPlastic", [0, 45, 0]);
				m.block("Eye", [0.15, 0.12, 0.15], [0, 0.07, 0], rgb("#d9a441"), "SmoothPlastic");
			});
		}
	},
};

export const pot_plant = {
	about: "A clay pot, or a wooden trough, with something growing in it.",
	settings: {
		size: { type: "number", min: 0.8, max: 5, default: 1.6, about: "pot width in studs" },
		plant: { type: "string", options: ["shrub", "flowers", "tall_grass", "topiary"], default: "flowers" },
		trough: { type: "number", min: 0, max: 14, default: 0, about: "length of a wooden trough instead of a round pot; 0 for a pot" },
		pot_color: { type: "color", default: "#b5674a" },
		flower_color: { type: "color", default: "#e2734f" },
	},
	make(m, s) {
		const c = rgb(s.pot_color);
		const w = s.size;
		let top, spread;
		if (s.trough) {
			const h = w * 0.75;
			const wood = s.pot_color === "#b5674a" ? COLORS.wood : c;
			for (const z of [-1, 1]) for (const k of [0, 1]) m.block("Board", [s.trough, h / 2 - 0.03, 0.18], [0, 0.12 + h * (0.25 + k * 0.5), z * (w / 2 - 0.09)], m.vary(wood, 0.08), "Wood");
			for (const x of [-1, 1]) {
				m.block("End", [0.18, h - 0.05, w - 0.38], [x * (s.trough / 2 - 0.12), 0.12 + h / 2, 0], m.vary(wood, 0.08), "Wood");
				m.block("Foot", [0.4, 0.2, w * 0.9], [x * s.trough * 0.34, 0.07, 0], shade(wood, 0.7), "Wood");
			}
			m.block("Soil", [s.trough - 0.3, 0.3, w - 0.36], [0, h - 0.12, 0], COLORS.soil, "Ground");
			top = h;
			spread = [s.trough * 0.44, w * 0.26];
		} else {
			const h = w * 0.85;
			// Many thin rings, so the sides taper like thrown clay.
			for (let i = 0; i < 9; i++) m.cylinder("Pot", w * (0.66 + i * 0.035), h * 0.104, [0, h * (0.045 + i * 0.1), 0], m.vary(shade(c, 0.94 + i * 0.008), 0.008), "Plaster");
			m.cylinder("Rim", w * 1.04, h * 0.17, [0, h * 0.93, 0], m.vary(shade(c, 1.07), 0.03), "Plaster");
			m.cylinder("Soil", w * 0.88, 0.12, [0, h * 1.015, 0], COLORS.soil, "Ground");
			top = h;
			spread = [w * 0.3, w * 0.3];
		}
		const leaf = rgb("#5a8040");
		if (s.plant === "topiary") {
			m.rod("Stem", [0, top * 0.8, 0], [0, top + w * 1.3, 0], w * 0.13, COLORS.wood, "Wood");
			crown(m, [0, top + w * 1.55, 0], [w * 0.72, w * 0.68, w * 0.72], leaf, 9);
			return;
		}
		const n = Math.max(1, Math.round(s.trough / (w * 0.9)));
		for (let i = 0; i < n; i++) {
			const x = n === 1 ? 0 : -spread[0] + (2 * spread[0] * i) / (n - 1);
			if (s.plant === "shrub") crown(m, [x, top + w * 0.36, 0], [w * 0.66, w * 0.6, w * 0.66], m.vary(leaf, 0.05), 7);
			else if (s.plant === "tall_grass")
				for (let k = 0; k < 9; k++) m.within([x, top, 0], [0, k * 40 + m.range(-10, 10), 0], () => m.wedge("Blade", [0.1, w * m.range(1, 1.7), w * 0.24], [0, w * 0.6, -w * 0.14], m.vary(rgb("#8a9c55"), 0.1), "Grass", [-m.range(8, 24), 0, 0]));
			else {
				crown(m, [x, top + w * 0.16, 0], [w * 0.62, w * 0.34, w * 0.6], shade(leaf, 0.95), 5);
				const color = rgb(s.flower_color);
				for (let k = 0; k < 6; k++) {
					const a = (k / 6) * 6.283 + m.range(-0.3, 0.3);
					const r = k ? w * m.range(0.22, 0.38) : 0;
					const y = top + w * m.range(0.5, 0.66);
					m.rod("Stem", [x + Math.cos(a) * r * 0.6, top, Math.sin(a) * r * 0.6], [x + Math.cos(a) * r, y, Math.sin(a) * r], 0.08, rgb("#5d7f3a"), "Grass");
					const b = w * m.range(0.21, 0.28);
					const tint = m.vary(mix(color, [255, 240, 220], m.rand() * 0.25), 0.05);
					m.within([x + Math.cos(a) * r, y, Math.sin(a) * r], [Math.sin(a) * 24, m.range(0, 90), -Math.cos(a) * 24], () => {
						m.block("Petals", [b, b * 0.3, b], [0, 0, 0], tint, "SmoothPlastic");
						m.block("Petals", [b * 0.96, b * 0.28, b * 0.96], [0, b * 0.05, 0], shade(tint, 1.05), "SmoothPlastic", [0, 45, 0]);
						m.block("Eye", [b * 0.36, b * 0.3, b * 0.36], [0, b * 0.14, 0], rgb("#d9a441"), "SmoothPlastic");
					});
				}
			}
		}
	},
};

export const rock = {
	about: "A weathered boulder, or a small group of them, sunk a little into the ground.",
	settings: {
		size: { type: "number", min: 0.6, max: 22, default: 4, about: "width of the biggest one" },
		roughness: { type: "number", min: 0, max: 1, default: 0.5 },
		moss: { type: "number", min: 0, max: 1, default: 0.2 },
		count: { type: "number", min: 1, max: 6, default: 3 },
		color: { type: "color", default: "#8d8a84" },
	},
	make(m, s) {
		const c = rgb(s.color);
		for (let i = 0; i < s.count; i++) {
			const w = i ? s.size * m.range(0.24, 0.52) : s.size;
			const a = i * 2.2 + m.range(-0.4, 0.4);
			const r = i ? s.size * 0.5 + w * 0.32 : 0;
			const tone = m.vary(c, 0.05);
			m.within([Math.cos(a) * r, 0, Math.sin(a) * r], [0, m.range(0, 360), 0], () => {
				const h = w * m.range(0.44, 0.54);
				// Blocks turned through each other: each one lends a few facets to the boulder.
				const turns = 5;
				const tip = 10 + s.roughness * 18;
				for (let q = 0; q < turns; q++) {
					const k = m.near(0.05 + s.roughness * 0.09);
					m.block("Rock", [w * 0.86 * k, h * m.range(0.95, 1.15), w * 0.56 * k], [m.range(-0.04, 0.04) * w, h * 0.24, m.range(-0.04, 0.04) * w], m.vary(shade(tone, m.range(0.94, 1.05)), 0.03), "Slate", [m.range(-tip, tip), (q * 180) / turns + m.range(-10, 10), m.range(-tip, tip)]);
				}
				const top = m.block("Rock", [w * 0.52, h * 0.5, w * 0.48], [0, h * 0.55, 0], m.vary(shade(tone, 1.06), 0.03), "Slate", [m.range(-7, 7), m.range(0, 90), m.range(-7, 7)]);
				for (let k = 0; k < Math.round(s.moss * 9); k++) {
					const local = [m.range(-0.42, 0.42) * top.size[0], top.size[1] / 2 + 0.01 + k * 0.004, m.range(-0.42, 0.42) * top.size[2]];
					const at = [0, 1, 2].map((q) => top.cf[q] + top.cf[3 + q * 3] * local[0] + top.cf[4 + q * 3] * local[1] + top.cf[5 + q * 3] * local[2]);
					const b = w * m.range(0.13, 0.24);
					m.parts.push({ class: "Part", name: "Moss", size: [b, 0.18, b * 0.8].map((v) => +v.toFixed(3)), cf: mul([...at, ...top.cf.slice(3)], pose([0, 0, 0], [0, m.range(0, 90), 0])), color: m.vary(COLORS.moss, 0.12).map(Math.round), material: "LeafyGrass" });
				}
				// A little moss on the shoulders too.
				for (let k = 0; k < Math.round(s.moss * 6); k++) m.within([0, h * 0.66, 0], [0, m.range(0, 360), 0], () => m.block("Moss", [w * m.range(0.14, 0.26), 0.24, w * 0.15], [0, h * 0.03, -w * 0.41], m.vary(COLORS.moss, 0.12), "LeafyGrass", [-44, 0, m.range(-20, 20)]));
			});
		}
	},
};
