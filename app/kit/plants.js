import { COLORS, drum, mix, mossCluster, rgb, shade } from "./maker.js";
import { IDENTITY, add, lerp } from "../cframe.js";

const BLOOMS = ["#e9a7b4", "#f3d36b", "#f2efe6", "#c98bc4", "#e2734f"].map(rgb);
const SUN_TINT = [245, 240, 198];

// A soft crown of tightly overlapping multi-scale sphere puffs: full and sunlit above, deeper and tucked beneath.
// Tight overlap merges adjacent spheres into billowing foliage clouds instead of separate balls or angular boulders.
function crown(m, center, [rx, ry, rz], color, count, material = "Grass") {
	const avg = (rx + ry + rz) / 3;
	const core = Math.max(0.4, Math.min(rx, ry, rz) * 1.28);
	// Shadowed inner core fills the heart of the bough without poking out sharp corners.
	m.ball("Leaves", core, [center[0], center[1] - ry * 0.08, center[2]], shade(color, 0.76), material);
	const span = Math.max(rx, rz);
	const scale = Math.min(1.65, Math.max(0.85, span / 2.6));
	const n = Math.max(7, Math.round(count * 1.4 * scale));
	const puffs = [];
	for (let i = 0; i < n; i++) {
		// Golden-angle distribution with slight upward fullness and flatter underside like real foliage boughs.
		const rawY = 1 - (2 * (i + 0.5)) / n;
		const y = rawY >= 0 ? rawY * 0.94 : rawY * 0.72;
		const ring = Math.sqrt(Math.max(0.04, 1 - rawY * rawY));
		const turn = i * 2.39996 + m.range(-0.28, 0.28);
		const push = m.range(0.42, 0.66);
		const at = add(center, [Math.cos(turn) * ring * rx * push, y * ry * push, Math.sin(turn) * ring * rz * push]);
		// Tightly overlapping varied puffs blend into soft organic foliage rather than big separate balls.
		const sizeFactor = m.range(0.5, 0.76) / Math.sqrt(scale * 0.88);
		const d = Math.max(0.28, avg * sizeFactor * (0.94 + (y + 1) * 0.06));
		const light = 0.84 + (y + 1) * 0.16;
		const tinted = y > 0.25 ? mix(shade(color, light), SUN_TINT, (y - 0.25) * 0.08) : shade(color, light);
		m.ball("Leaves", d, at, m.vary(tinted, 0.035), material);
		puffs.push({ at, d, y });
	}
	// Smaller sunlit leaf-cluster puffs tucked close to the outer canopy break up smooth sphere arcs.
	const accents = Math.max(3, Math.round(n * 0.44));
	for (let i = 0; i < accents; i++) {
		const host = puffs[Math.floor((i * puffs.length) / accents)];
		const dir = m.range(0, Math.PI * 2);
		const lift = m.range(-0.12, 0.78);
		const horiz = Math.sqrt(Math.max(0.05, 1 - lift * lift));
		const d = Math.max(0.22, host.d * m.range(0.42, 0.6));
		const dist = host.d * 0.34;
		const at = add(host.at, [Math.cos(dir) * horiz * dist, lift * dist, Math.sin(dir) * horiz * dist]);
		const light = 0.94 + Math.max(0, host.y + 0.55) * 0.15;
		const tinted = mix(shade(color, light), SUN_TINT, 0.06);
		m.ball("Leaves", d, at, m.vary(tinted, 0.045), material, { castShadow: false });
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
		// Studio renders Grass darker than SmoothPlastic and turns LeafyGrass pink muddy brown.
		// Green foliage uses Grass with lifted natural greens; blossom uses Snow so pink stays clean and soft in Studio.
		const own = { oak: "#6f9b48", birch: "#a5bd5a", pine: "#4c7d55", cypress: "#547c48", blossom: "#eb9fb4", bare: "#6f9b48" }[s.kind];
		const leaf = rgb(s.leaf_color || own);
		const leafMat = s.kind === "blossom" ? "Snow" : "Grass";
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
				// A soft tapered spindle of layered foliage puffs around a narrow core, not rectangular shingles on a post.
				const wide = s.height * 0.115 * s.fullness;
				const shape = [[0.1, 0.55], [0.22, 0.92], [0.38, 1], [0.56, 0.84], [0.72, 0.58], [0.85, 0.34], [0.95, 0.16]];
				for (let i = 0; i + 1 < shape.length; i++) {
					const [[t0, r0], [t1, r1]] = [shape[i], shape[i + 1]];
					const c = at(Math.min((t0 + t1) / 2, 0.8));
					const h = (t1 - t0) * s.height;
					m.within([c[0], 0, c[2]], [0, 0, 0], () => drum(m, "Leaves", r0 * wide * 0.82, r1 * wide * 0.82, t0 * s.height - 0.05, h + 0.12, 7, Math.min(r0, 0.85) * wide * 0.72 + 0.1, shade(leaf, 0.82 + t0 * 0.28), "Grass", { spin: i * 21, vary: 0.05 }));
				}
				const tufts = Math.max(16, Math.round(s.height * 1.9));
				for (let i = 0; i < tufts; i++) {
					const t = 0.11 + (i / (tufts - 1)) * 0.83;
					const found = shape.findIndex(([q]) => q >= t);
					const k = found < 0 ? shape.length - 1 : Math.max(1, found);
					const [[t0, r0], [t1, r1]] = [shape[k - 1], shape[k]];
					const rr = wide * (r0 + ((r1 - r0) * (t - t0)) / Math.max(0.01, t1 - t0));
					const c = at(Math.min(t, 0.8));
					const dir = i * 2.39996 + m.range(-0.3, 0.3);
					const d = Math.max(0.45, wide * (0.64 + (1 - t) * 0.34) * m.range(0.85, 1.12));
					m.ball("Leaves", d, [c[0] + Math.cos(dir) * rr * 0.68, t * s.height, c[2] + Math.sin(dir) * rr * 0.68], m.vary(shade(leaf, 0.88 + t * 0.28), 0.05), "Grass");
				}
				const tip = at(0.8);
				m.ball("Leaves", Math.max(0.45, wide * 0.58), [tip[0], s.height * 0.95, tip[2]], m.vary(shade(leaf, 1.14), 0.04), "Grass");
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
						const tone = m.vary(shade(leaf, 0.84 + t * 0.34 + (turn ? 0.06 : 0)), 0.04);
						for (let q = 0; q < 4; q++)
							m.within([0, 0, 0], [0, q * 90, 0], () => m.corner("Needles", [(w * k) / 2, h * k, (w * k) / 2], [(-w * k) / 4, (h * k) / 2, (w * k) / 4], shade(tone, q % 2 ? 0.97 : 1.02), "Grass"));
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
		const r = slimCrown ? reach * 0.64 : reach * 0.82;
		const tall = slimCrown ? s.height * 0.25 : s.height * 0.21;
		crown(m, add(top, [0, tall * 0.78, 0]), [r * 1.15, tall * 1.05, r * 1.15], leaf, slimCrown ? 7 : 9, leafMat);
		for (const e of ends) crown(m, add(e, [0, tall * 0.18, 0]), [r * m.range(0.72, 0.92), tall * m.range(0.66, 0.84), r * m.range(0.72, 0.92)], shade(leaf, m.range(0.93, 1.05)), 6, leafMat);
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
		// Lift default dark green slightly so Grass stays lush in Studio.
		const leaf = shade(rgb(s.leaf_color), s.leaf_color === "#5a8040" ? 1.15 : 1);
		if (s.clipped) {
			// A tidy clipped hedge: deeply hidden inner shadow core wrapped in staggered overlapping foliage puffs so no flat wall shows.
			const dBase = Math.min(s.depth * 1.02, Math.max(0.85, s.height * 0.64));
			const innerW = Math.max(0.4, s.width - dBase * 1.15);
			const cores = Math.max(1, Math.round(innerW / 7));
			const cw = innerW / cores;
			for (let i = 0; i < cores; i++) {
				const x = -innerW / 2 + cw * (i + 0.5);
				const h = Math.max(0.35, s.height * 0.62);
				m.block("Hedge", [cw * 0.98, h, Math.max(0.3, s.depth * 0.4)], [x, h / 2 - 0.04, 0], m.vary(shade(leaf, 0.76), 0.04), "Grass");
			}
			// Two staggered tiers of generously overlapping spheres wrap the core cleanly without looking like a flat concrete wall.
			const cols = Math.max(2, Math.round(s.width / Math.max(0.78, dBase * 0.68)));
			const tiers = s.height > dBase * 1.1 ? 2 : 1;
			for (let t = 0; t < tiers; t++) {
				const frac = tiers === 1 ? 0.5 : t / (tiers - 1);
				const yBase = tiers === 1 ? s.height * 0.5 : dBase * 0.36 + frac * Math.max(0.15, s.height - dBase * 0.78);
				for (let i = 0; i < cols; i++) {
					const shift = t % 2 ? 0.18 : -0.1;
					const x = -s.width / 2 + dBase * 0.4 + ((s.width - dBase * 0.8) * (cols === 1 ? 0.5 : i / (cols - 1))) + shift * dBase * 0.35;
					const cx = Math.max(-s.width / 2 + dBase * 0.36, Math.min(s.width / 2 - dBase * 0.36, x));
					const d = dBase * m.range(0.9, 1.12);
					const zOff = m.range(-0.16, 0.16) * s.depth;
					const tone = shade(leaf, 0.86 + frac * 0.22);
					m.ball("Hedge", d, [cx + m.range(-0.08, 0.08) * dBase, yBase + m.range(-0.07, 0.07) * dBase, zOff], m.vary(tone, 0.055), "Grass");
				}
			}
			// Irregular smaller sunlit leaf clusters break up the rhythm along the top and flanks.
			const accents = Math.max(3, Math.round(s.width * 0.65));
			for (let i = 0; i < accents; i++) {
				const side = i % 2 ? 1 : -1;
				const x = -s.width / 2 + m.range(0.04, 0.96) * s.width;
				const y = m.range(0.28, 0.92) * s.height;
				const d = dBase * m.range(0.45, 0.68);
				const tone = shade(leaf, 0.9 + (y / s.height) * 0.22);
				m.ball("Hedge", d, [x, y, side * m.range(0.16, 0.34) * s.depth], m.vary(tone, 0.06), "Grass", { castShadow: false });
			}
		} else {
			const n = Math.max(1, Math.round(s.width / (s.depth * 0.78)));
			for (let i = 0; i < n; i++) {
				const w = Math.min(s.width / n, s.width) * 0.68;
				const h = s.height * m.range(0.84, 1) * 0.58;
				crown(m, [(-s.width / 2 + (s.width / n) * (i + 0.5)) * 0.84, h * 0.68, m.range(-0.08, 0.08) * s.depth], [w, h, s.depth * 0.62], shade(leaf, m.range(0.94, 1.06)), 6, "Grass");
			}
		}
		const bloom = rgb(s.flower_color);
		// The leaves already carry the piece's place in the world, so the blooms must not move twice.
		m.frame = IDENTITY;
		const leaves = m.parts.filter((p) => p.shape === "Ball");
		const hosts = leaves.length ? leaves : m.parts;
		for (let i = 0; i < Math.round(s.flowers * s.width * 6.5); i++) {
			// Blooms nestle onto the upper surface of a foliage puff so none hang in the air.
			const host = m.pick(hosts);
			const f = host.size;
			const c = host.cf;
			let at;
			if (host.shape === "Ball") {
				const a = m.range(0, Math.PI * 2);
				const up = m.range(0.08, 0.92);
				const horiz = Math.sqrt(Math.max(0.04, 1 - up * up));
				const rad = f[0] * 0.48;
				at = [c[0] + Math.cos(a) * horiz * rad, c[1] + up * rad, c[2] + Math.sin(a) * horiz * rad];
			} else {
				const local = [m.range(-0.36, 0.36) * f[0], f[1] * 0.48, m.range(-0.36, 0.36) * f[2]];
				at = [0, 1, 2].map((r) => c[r] + c[3 + r * 3] * local[0] + c[4 + r * 3] * local[1] + c[5 + r * 3] * local[2]);
			}
			const b = m.range(0.28, 0.42);
			if (at[1] > 0.35) m.ball("Bloom", b, at, m.vary(bloom, 0.09), "SmoothPlastic", { castShadow: false });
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
		const leaf = rgb("#6c9646");
		if (s.plant === "topiary") {
			m.rod("Stem", [0, top * 0.8, 0], [0, top + w * 1.3, 0], w * 0.13, COLORS.wood, "Wood");
			crown(m, [0, top + w * 1.55, 0], [w * 0.72, w * 0.68, w * 0.72], leaf, 7, "Grass");
			return;
		}
		const n = Math.max(1, Math.round(s.trough / (w * 0.9)));
		for (let i = 0; i < n; i++) {
			const x = n === 1 ? 0 : -spread[0] + (2 * spread[0] * i) / (n - 1);
			if (s.plant === "shrub") crown(m, [x, top + w * 0.36, 0], [w * 0.66, w * 0.6, w * 0.66], m.vary(leaf, 0.05), 6, "Grass");
			else if (s.plant === "tall_grass")
				for (let k = 0; k < 9; k++) m.within([x, top, 0], [0, k * 40 + m.range(-10, 10), 0], () => m.wedge("Blade", [0.1, w * m.range(1, 1.7), w * 0.24], [0, w * 0.6, -w * 0.14], m.vary(rgb("#8a9c55"), 0.1), "Grass", [-m.range(8, 24), 0, 0]));
			else {
				crown(m, [x, top + w * 0.16, 0], [w * 0.62, w * 0.34, w * 0.6], shade(leaf, 0.95), 5, "Grass");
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

// One sculpted boulder lobe: stout overlapping beveled blocks at staggered Y angles (wide dark grounded skirt,
// tapered faceted mid-body, gentle weathered crest) so it reads as solid weathered stone with zero sharp spikes or pyramid peaks.
function boulderBody(m, at, w, h, d, baseTone, darkFoot, lightTone, roughness, rot = [0, 0, 0]) {
	const tip = 6 + roughness * 7;
	m.within(at, rot, () => {
		// Grounded lower skirt: three stout low slabs at ~60 deg intervals form a broad, heavy polygonal foot sunk in earth.
		for (let q = 0; q < 3; q++) {
			const k = m.near(0.08);
			const tone = q === 0 ? darkFoot : shade(baseTone, 0.88 + q * 0.04);
			m.block("Rock", [w * 0.86 * k, h * m.range(0.54, 0.68), d * 0.66 * k], [m.range(-0.05, 0.05) * w, h * 0.22, m.range(-0.05, 0.05) * d], m.vary(tone, 0.03), q === 0 ? "Rock" : "Slate", [m.range(-tip * 0.6, tip * 0.6), q * 58 + m.range(-12, 12), m.range(-tip * 0.6, tip * 0.6)]);
		}
		// Tapered mid-facets: angled stone mass plus a beveled shoulder wedge soften the boulder inward toward its ridge.
		for (let q = 0; q < 2; q++) {
			const k = m.near(0.07);
			const tone = q === 0 ? baseTone : shade(lightTone, 0.96);
			m.block("Rock", [w * 0.64 * k, h * m.range(0.68, 0.82), d * 0.54 * k], [m.range(-0.08, 0.08) * w, h * 0.42, m.range(-0.08, 0.08) * d], m.vary(tone, 0.03), "Slate", [m.range(-tip * 1.15, tip * 1.15), 28 + q * 72 + m.range(-14, 14), m.range(-tip * 1.15, tip * 1.15)]);
		}
		// Weathered sunlit crown slightly pitched along the boulder's grain so the top reads as natural cleaved stone, not a flat table.
		const capRot = [m.range(8, 16) * (m.chance(0.5) ? 1 : -1), m.range(0, 180), m.range(-tip * 1.1, tip * 1.1)];
		const capAt = [m.range(-0.08, 0.08) * w, h * 0.62, m.range(-0.08, 0.08) * d];
		m.block("Rock", [w * 0.44, h * 0.42, d * 0.4], capAt, m.vary(lightTone, 0.03), "Slate", capRot);
		return { capAt, capRot };
	});
}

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
		const warm = [196, 184, 158];
		const cool = [106, 118, 128];
		for (let i = 0; i < s.count; i++) {
			const main = i === 0;
			const w = main ? s.size : s.size * m.range(0.28, 0.54);
			const a = i * 2.15 + m.range(-0.38, 0.38);
			const r = main ? 0 : s.size * 0.48 + w * 0.3;
			// Slight warm/cool mineral variation between boulders keeps clusters natural rather than uniform flat gray.
			const baseTone = m.vary(mix(c, i % 2 ? warm : cool, 0.1 + m.rand() * 0.09), 0.045);
			const darkFoot = mix(shade(baseTone, 0.8), COLORS.soil, 0.16);
			const lightTone = mix(shade(baseTone, 1.12), warm, 0.12);
			const sink = Math.min(0.24, w * 0.08);
			m.within([Math.cos(a) * r, -sink, Math.sin(a) * r], [0, m.range(0, 360), 0], () => {
				const h = w * m.range(0.46, 0.56) * (1 + (s.roughness - 0.5) * 0.18);
				const d = w * m.range(0.78, 0.94);
				boulderBody(m, [0, 0, 0], w, h, d, baseTone, darkFoot, lightTone, s.roughness);
				// Main boulder gets an asymmetric lower shoulder buttress to break any single-lump symmetry.
				const shX = m.range(0.22, 0.32) * w;
				const shZ = m.range(-0.14, 0.14) * d;
				if (main) {
					const shH = h * m.range(0.6, 0.74);
					const shW = w * m.range(0.46, 0.58);
					const shD = d * m.range(0.48, 0.6);
					m.block("Rock", [shW, shH, shD], [shX, shH * 0.32, shZ], m.vary(shade(baseTone, 0.9), 0.035), "Rock", [m.range(-9, 9), m.range(24, 58), m.range(-9, 9)]);
					m.block("Rock", [shW * 0.76, shH * 0.72, shD * 0.76], [shX * 0.88, shH * 0.56, shZ], m.vary(lightTone, 0.035), "Slate", [m.range(-12, 12), m.range(60, 120), m.range(-12, 12)]);
				}
				// Small half-buried grounding stones nestled right against the main boulder's skirt.
				if (main && w >= 2) {
					for (let k = 0; k < 2; k++) {
						const pa = 75 + k * 150 + m.range(-30, 30);
						const pw = w * m.range(0.14, 0.22);
						m.within([0, sink * 0.3, 0], [0, pa, 0], () =>
							m.block("Rock", [pw, pw * 0.52, pw * 0.78], [0, pw * 0.18, -w * 0.46], m.vary(darkFoot, 0.06), "Rock", [m.range(-8, 8), m.range(-25, 25), m.range(-8, 8)])
						);
					}
				}
				// Soft pillowy moss colonies tucked onto the weathered crown and shaded shoulder crevice (zero square tiles).
				if (s.moss > 0) {
					const patches = Math.max(1, Math.round(s.moss * (main ? 2.5 : 1)));
					for (let k = 0; k < patches; k++) {
						if (k === 0) {
							mossCluster(m, [m.range(-0.1, 0.1) * w, h * 0.84, m.range(-0.1, 0.1) * d], w * m.range(0.16, 0.24), [m.range(-10, 10), m.range(0, 360), m.range(-10, 10)], { deep: true, tufts: main ? 4 : 3 });
						} else {
							const ma = 110 + k * 130 + m.range(-35, 35);
							m.within([0, h * 0.52, 0], [0, ma, 0], () => {
								mossCluster(m, [0, 0, -d * 0.3], w * m.range(0.14, 0.22), [-22, 0, m.range(-12, 12)], { deep: true, tufts: 3 });
							});
						}
					}
				}
			});
		}
	},
};
