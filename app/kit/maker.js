// The workbench every generator uses: places parts in a local frame and keeps color a little uneven, as if by hand.
import { IDENTITY, between, mul, point, pose, len, sub } from "../cframe.js";

export function random(seed) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export function hashOf(text) {
	let h = 2166136261;
	for (const c of String(text)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
	return h >>> 0;
}

export const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
export const shade = (c, k) => c.map((x) => Math.max(0, Math.min(255, x * k)));

export const COLORS = {
	wood: rgb("#8a6242"),
	darkWood: rgb("#5b4030"),
	grey: rgb("#8d857a"),
	stone: rgb("#8f8b84"),
	iron: rgb("#34373a"),
	moss: rgb("#749141"),
	leaf: rgb("#6c9646"),
	soil: rgb("#5d4433"),
	plaster: rgb("#e6d9c2"),
	glass: rgb("#a9c4c9"),
	glow: rgb("#ffd9a0"),
};

export class Maker {
	constructor(seed) {
		this.rand = random(seed);
		this.parts = [];
		this.frame = IDENTITY;
	}

	// Uneven by up to +-k around 1, or a number between two bounds.
	near(k) {
		return 1 + (this.rand() * 2 - 1) * k;
	}
	range(a, b) {
		return a + (b - a) * this.rand();
	}
	pick(list) {
		return list[Math.floor(this.rand() * list.length)];
	}
	chance(p) {
		return this.rand() < p;
	}
	// The same color, a touch lighter or darker and a touch warmer or cooler.
	vary(color, k = 0.07) {
		const l = this.near(k);
		const w = (this.rand() * 2 - 1) * k * 40;
		return [color[0] * l + w, color[1] * l + w * 0.2, color[2] * l - w].map((x) => Math.max(0, Math.min(255, x)));
	}

	// Runs fn with everything it places moved and turned as one.
	within(at, rot, fn) {
		const was = this.frame;
		this.frame = mul(was, pose(at, rot));
		fn();
		this.frame = was;
	}

	put(cls, name, size, cf, color, material, extra = {}) {
		// Timber lies along its own X, so the grain runs the length of a post or beam on every side.
		if (material === "Wood" && cls === "Part" && !extra.shape && !extra.text) {
			if (size[1] >= size[0] && size[1] >= size[2]) {
				cf = mul(cf, pose([0, 0, 0], [0, 0, 90]));
				size = [size[1], size[0], size[2]];
			} else if (size[2] > size[0]) {
				cf = mul(cf, pose([0, 0, 0], [0, 90, 0]));
				size = [size[2], size[1], size[0]];
			}
		}
		const part = {
			class: cls,
			name,
			size: size.map((s) => Math.max(0.05, Math.round(s * 1000) / 1000)),
			cf: mul(this.frame, cf),
			color: color.map(Math.round),
			material,
			...extra,
		};
		this.parts.push(part);
		return part;
	}
	block(name, size, at, color, material, rot, extra) {
		return this.put("Part", name, size, pose(at, rot), color, material, extra);
	}
	// The slope rises from the front (-Z) to the back (+Z).
	wedge(name, size, at, color, material, rot, extra) {
		return this.put("WedgePart", name, size, pose(at, rot), color, material, extra);
	}
	// The tall corner is at +X, -Z.
	corner(name, size, at, color, material, rot, extra) {
		return this.put("CornerWedgePart", name, size, pose(at, rot), color, material, extra);
	}
	ball(name, d, at, color, material, extra) {
		return this.put("Part", name, [d, d, d], pose(at), color, material, { shape: "Ball", ...extra });
	}
	// Standing up by default; along "x" or "z" when asked.
	cylinder(name, d, height, at, color, material, along = "y", extra) {
		const rot = { y: [0, 0, 90], x: [0, 0, 0], z: [0, 90, 0] }[along];
		return this.put("Part", name, [height, d, d], pose(at, rot), color, material, { shape: "Cylinder", ...extra });
	}
	// A squared timber from a to b: w across, h up and down.
	beam(name, a, b, w, h, color, material, extra) {
		return this.put("Part", name, [w, h, len(sub(b, a))], between(a, b), color, material, extra);
	}
	rod(name, a, b, d, color, material, extra) {
		return this.put("Part", name, [len(sub(b, a)), d, d], mul(between(a, b), pose([0, 0, 0], [0, 90, 0])), color, material, {
			shape: "Cylinder",
			...extra,
		});
	}
	// Hides the light part's own shadow, or the lamp would stand in its own dark.
	light(part, color, { range = 16, brightness = 1.2, kind = "PointLight", face, angle } = {}) {
		part.castShadow = false;
		part.children = [{ class: kind, name: "Light", color: color.map(Math.round), range, brightness, shadows: false, ...(face && { face }), ...(angle && { angle }) }];
		return part;
	}
	where(p) {
		return point(this.frame, p);
	}
}

// Wood ages by going grey and uneven, not by going dark.
export function aged(m, color, age) {
	return m.vary(mix(color, COLORS.grey, age * 0.55), 0.05 + age * 0.08);
}

// Low organic cushions of moss pressed into a surface; `spots` are [x, y, z] on the surface, normal up.
// Uses overlapping round discs and low sunken domes so patches hug the host and never read as square tiles or melons.
export function mossCluster(m, at, size = 0.8, rot = [0, 0, 0], { deep = false, tufts = 3 } = {}) {
	const base = m.vary(COLORS.moss, 0.1);
	const spread = size * 0.44;
	m.within(at, rot, () => {
		const angle = m.range(0, Math.PI * 2);
		for (let i = 0; i < tufts; i++) {
			const first = i === 0;
			const d = size * (first ? m.range(0.68, 0.96) : m.range(0.36, 0.62));
			const step = first ? 0 : spread * m.range(0.45, 1.02);
			const dir = angle + i * 2.25 + m.range(-0.45, 0.45);
			const x = Math.cos(dir) * step;
			const z = Math.sin(dir) * step;
			const tone = m.vary(shade(base, first ? 0.96 : m.range(0.86, 1.14)), 0.08);
			if (deep) {
				// Sunken spheres expose the soft upper dome cap, hugging rocks and thick thatch cleanly.
				const ball = Math.max(0.26, d * m.range(0.95, 1.15));
				m.ball("Moss", ball, [x, -ball * m.range(0.27, 0.33) + i * 0.005, z], tone, "Grass", { castShadow: false });
			} else {
				const h = Math.min(0.11, Math.max(0.06, d * 0.14));
				m.cylinder("Moss", Math.max(0.18, d), h, [x, h * 0.32 + i * 0.007, z], tone, "Grass", "y", { castShadow: false });
				if (first && d > 0.38) {
					const tuft = Math.min(0.26, d * 0.36);
					m.ball("Moss", tuft, [x + m.range(-0.1, 0.1) * d, tuft * 0.12, z + m.range(-0.1, 0.1) * d], m.vary(shade(base, 1.1), 0.07), "Grass", { castShadow: false });
				}
			}
		}
	});
}

export function mossOn(m, spots, size = 0.8, rot) {
	for (const at of spots) {
		const s = size * m.range(0.65, 1.2);
		mossCluster(m, at, s, rot || [0, 0, 0], { deep: false, tufts: m.chance(0.55) ? 3 : 2 });
	}
}

export const rad = (d) => (d * Math.PI) / 180;

// A ring of upright slabs, tilted so the rings narrow as they climb: round towers, cones and drums.
export function drum(m, name, r0, r1, y, h, sides, thick, color, material, { spin = 0, vary = 0.04, extra } = {}) {
	const tilt = (Math.atan2(r0 - r1, h) * 180) / Math.PI;
	const wide = 2 * Math.max(r0, r1) * Math.tan(Math.PI / sides) + 0.02;
	for (let i = 0; i < sides; i++)
		m.within([0, y, 0], [0, spin + (i * 360) / sides, 0], () =>
			// Every second slab sits a hair higher, or their tops would share a plane.
			m.block(name, [wide, h / Math.cos(rad(tilt)), thick], [0, h / 2 + (i % 2) * 0.012, -(r0 + r1) / 2 + thick / 2], m.vary(color, vary), material, [tilt, 0, 0], extra));
}
