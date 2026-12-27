// Procedural stand-ins for Roblox's material textures. Each material gets a tiling detail map
// (multiplied with the part's colour), a bump map and PBR numbers close to how it reads in Studio.
// No Roblox texture files are used, so this runs anywhere.
import * as THREE from "three";

const SIZE = 256;

function rng(seed) {
	let s = seed >>> 0 || 1;
	return () => {
		s ^= s << 13;
		s ^= s >>> 17;
		s ^= s << 5;
		return ((s >>> 0) % 100000) / 100000;
	};
}

// Value noise that tiles over the canvas.
function noiseField(seed, cells) {
	const r = rng(seed);
	const g = [];
	for (let i = 0; i < cells * cells; i++) g.push(r());
	const at = (x, y) => g[(((y % cells) + cells) % cells) * cells + (((x % cells) + cells) % cells)];
	return (u, v) => {
		const x = u * cells,
			y = v * cells;
		const xi = Math.floor(x),
			yi = Math.floor(y);
		const fx = x - xi,
			fy = y - yi;
		const sx = fx * fx * (3 - 2 * fx),
			sy = fy * fy * (3 - 2 * fy);
		const a = at(xi, yi),
			b = at(xi + 1, yi),
			c = at(xi, yi + 1),
			d = at(xi + 1, yi + 1);
		return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
	};
}

function fbm(seed, base = 4, octaves = 4) {
	const layers = [];
	for (let i = 0; i < octaves; i++) layers.push(noiseField(seed + i * 101, base << i));
	return (u, v) => {
		let sum = 0,
			amp = 0.5,
			norm = 0;
		for (const l of layers) {
			sum += l(u, v) * amp;
			norm += amp;
			amp *= 0.5;
		}
		return sum / norm;
	};
}

// Tiling noise stretched along u: `along` cells one way, `across` the other.
function streaks(seed, along, across) {
	const r = rng(seed);
	const g = Array.from({ length: along * across }, r);
	const smooth = (t) => t * t * (3 - 2 * t);
	const at = (x, y) => g[(((y % across) + across) % across) * along + (((x % along) + along) % along)];
	return (u, v) => {
		const x = u * along,
			y = v * across;
		const xi = Math.floor(x),
			yi = Math.floor(y);
		const sx = smooth(x - xi),
			sy = smooth(y - yi);
		const top = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * sx;
		const low = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * sx;
		return top + (low - top) * sy;
	};
}

// Tiling Worley (Voronoi) distance field returning [nearest, secondNearest, cellHash].
function voronoi(seed, cells) {
	const r = rng(seed);
	const pts = [];
	const hashes = [];
	for (let i = 0; i < cells * cells; i++) {
		pts.push([((i % cells) + 0.15 + r() * 0.7) / cells, (Math.floor(i / cells) + 0.15 + r() * 0.7) / cells]);
		hashes.push(r());
	}
	return (u, v) => {
		const uu = ((u % 1) + 1) % 1;
		const vv = ((v % 1) + 1) % 1;
		const cx = Math.floor(uu * cells);
		const cy = Math.floor(vv * cells);
		let best = 9,
			second = 9,
			id = 0;
		for (let oy = -1; oy <= 1; oy++)
			for (let ox = -1; ox <= 1; ox++) {
				const nx = (((cx + ox) % cells) + cells) % cells;
				const ny = (((cy + oy) % cells) + cells) % cells;
				const idx = ny * cells + nx;
				const [px, py] = pts[idx];
				let dx = uu - px;
				let dy = vv - py;
				if (dx > 0.5) dx -= 1;
				else if (dx < -0.5) dx += 1;
				if (dy > 0.5) dy -= 1;
				else if (dy < -0.5) dy += 1;
				const d = Math.hypot(dx, dy);
				if (d < best) {
					second = best;
					best = d;
					id = idx;
				} else if (d < second) second = d;
			}
		return [best * cells, second * cells, hashes[id]];
	};
}

function hash2(x, y) {
	const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
	return n - Math.floor(n);
}

// Domain-warped ridged fBM: reads like natural fractured rock/slate/ice without geometric cells.
function ridged(seed, base = 4, octaves = 4) {
	const warpX = fbm(seed + 17, base, 3);
	const warpY = fbm(seed + 37, base, 3);
	const layers = [];
	for (let i = 0; i < octaves; i++) layers.push(noiseField(seed + i * 101, base << i));
	return (u, v) => {
		const wu = u + (warpX(u, v) - 0.5) * 0.14;
		const wv = v + (warpY(u, v) - 0.5) * 0.14;
		let sum = 0,
			amp = 0.5,
			norm = 0;
		for (const l of layers) {
			const r = 1 - Math.abs(l(wu, wv) * 2 - 1);
			sum += r * r * amp;
			norm += amp;
			amp *= 0.5;
		}
		return sum / norm;
	};
}

// fn(u, v) -> [shade, height] or [r, g, b, height] (0..1).
// Average shade values are calibrated to Studio's swatch photos relative to SmoothPlastic.
const PATTERNS = {
	flat: () => () => [1, 0.5],
	plastic: () => {
		const n = fbm(3, 8, 3);
		return (u, v) => [0.97 + n(u, v) * 0.03, n(u, v)];
	},
	// Grain runs along u. Stretched noise avoids looking like corduroy.
	wood: (seed = 11) => {
		const broad = streaks(seed, 2, 14);
		const fine = streaks(seed + 5, 6, 80);
		const pores = streaks(seed + 9, 12, 140);
		return (u, v) => {
			const g = broad(u, v) * 0.55 + fine(u, v) * 0.45;
			const pore = pores(u, v) > 0.78 ? 0.1 : 0;
			return [0.78 + g * 0.24 - pore, g - pore * 2];
		};
	},
	planks: () => {
		const broad = streaks(17, 2, 24);
		const fine = streaks(23, 5, 96);
		return (u, v) => {
			const rows = 6;
			const row = Math.floor(v * rows);
			const y = v * rows - row;
			const x = (u + row * 0.37) % 1;
			const seam = Math.min(y, 1 - y) < 0.032 || Math.min(x, 1 - x) < 0.008;
			const tone = 0.8 + hash2(row, 3) * 0.18;
			const g = broad(x, v) * 0.6 + fine(x, v) * 0.4;
			return seam ? [0.66, 0.08] : [tone + (g - 0.5) * 0.2, 0.6 + g * 0.35];
		};
	},
	// Running-bond bricks: crisp smaller bricks matching Studio scale (about 16 rows per 4 studs).
	brick: () => {
		const n = fbm(31, 12, 3);
		const speck = noiseField(37, 128);
		return (u, v) => {
			const rows = 16;
			const cols = 6;
			const row = Math.floor(v * rows);
			const cx = u * cols + (row % 2) * 0.5;
			const col = Math.floor(cx);
			const x = cx - col;
			const y = v * rows - row;
			const mortar = y < 0.15 || x < 0.06;
			const brickVar = hash2(col % cols, row);
			const tex = n(u, v) * 0.16 + (speck(u, v) - 0.5) * 0.08;
			if (mortar) return [0.95 - speck(u, v) * 0.08, 0.12];
			const bevel = Math.min(1, Math.min(y - 0.15, 1 - y) * 6, Math.min(x - 0.06, 1 - x) * 10);
			return [0.76 + brickVar * 0.18 - tex * 0.4, 0.55 + bevel * 0.35 + n(u, v) * 0.1];
		};
	},
	concrete: () => {
		const n = fbm(41, 6, 5);
		const fine = fbm(47, 24, 3);
		const speck = noiseField(43, 128);
		return (u, v) => {
			const pit = speck(u, v) > 0.9 ? 0.1 : 0;
			const s = 0.8 + n(u, v) * 0.16 + (fine(u, v) - 0.5) * 0.08 - pit;
			return [s, n(u, v) * 0.6 + fine(u, v) * 0.4 - pit * 2];
		};
	},
	plaster: () => {
		const n = fbm(49, 10, 4);
		const fine = noiseField(50, 128);
		return (u, v) => {
			const s = 0.86 + n(u, v) * 0.1 + (fine(u, v) - 0.5) * 0.06;
			return [s, n(u, v) * 0.5 + fine(u, v) * 0.5];
		};
	},
	// Interlocking herringbone pavers (matches Studio Pavement).
	pavement: () => {
		const n = fbm(191, 8, 3);
		const fine = noiseField(193, 128);
		return (u, v) => {
			const scale = 4;
			const x = u * scale;
			const y = v * scale;
			const gx = Math.floor(x);
			const gy = Math.floor(y);
			const fx = x - gx;
			const fy = y - gy;
			// Checkerboard of horizontal vs vertical paired pavers
			const horiz = (gx + gy) % 2 === 0;
			const lu = horiz ? fx : fy;
			const lv = horiz ? fy : fx;
			const sub = Math.floor(lv * 2);
			const slv = lv * 2 - sub;
			const gap = Math.min(lu, 1 - lu) < 0.038 || Math.min(slv, 1 - slv) < 0.075;
			const varTone = hash2(gx * 2 + (horiz ? 0 : sub), gy * 2 + (horiz ? sub : 0));
			if (gap) return [0.46, 0.08];
			const s = 0.72 + varTone * 0.18 + (n(u, v) - 0.5) * 0.14 + (fine(u, v) - 0.5) * 0.08;
			return [s, 0.65 + n(u, v) * 0.25 + fine(u, v) * 0.1];
		};
	},
	// Fine dense grass blades with subtle turf mottling.
	grass: () => {
		const patch = fbm(51, 4, 4);
		const clump = fbm(55, 12, 3);
		const blade = noiseField(53, 128);
		const tip = noiseField(57, 256);
		return (u, v) => {
			const s = 0.64 + patch(u, v) * 0.22 + (clump(u, v) - 0.5) * 0.18 + (blade(u, v) - 0.5) * 0.2 + (tip(u, v) - 0.5) * 0.14;
			return [s, blade(u, v) * 0.65 + tip(u, v) * 0.35];
		};
	},
	// LeafyGrass: organic mottled clusters of darker and lighter leaves.
	leafy: () => {
		const macro = fbm(211, 4, 4);
		const med = voronoi(213, 10);
		const fine = voronoi(217, 20);
		const speck = noiseField(219, 128);
		return (u, v) => {
			const [d1, , h1] = med(u, v);
			const [d2, , h2] = fine(u, v);
			const leaf1 = Math.max(0, 1 - d1 * 1.45);
			const leaf2 = Math.max(0, 1 - d2 * 1.55);
			const gap = Math.max(leaf1, leaf2);
			const shade = 0.42 + gap * 0.38 + (macro(u, v) - 0.5) * 0.26 + (h1 - 0.5) * 0.16 + (h2 - 0.5) * 0.12 + (speck(u, v) - 0.5) * 0.12;
			return [Math.max(0.18, shade), gap * 0.7 + speck(u, v) * 0.3];
		};
	},
	sand: () => {
		const n = fbm(61, 4, 3);
		const grain = noiseField(63, 160);
		return (u, v) => {
			const ripple = Math.sin((v * 5 + n(u, v) * 1.8) * Math.PI * 2) * 0.5 + 0.5;
			return [0.84 + ripple * 0.1 + (grain(u, v) - 0.5) * 0.05, ripple * 0.75 + grain(u, v) * 0.25];
		};
	},
	snow: () => {
		const n = fbm(65, 4, 4);
		const grain = noiseField(67, 128);
		return (u, v) => [0.86 + n(u, v) * 0.12 + (grain(u, v) - 0.5) * 0.04, n(u, v) * 0.8 + grain(u, v) * 0.2];
	},
	metal: () => {
		const n = fbm(71, 2, 2);
		const brush = noiseField(73, 200);
		return (u, v) => [0.88 + n(u, v) * 0.08 + (brush(u * 0.05, v) - 0.5) * 0.06, 0.5 + (brush(u * 0.05, v) - 0.5) * 0.15];
	},
	salt: () => {
		const n = fbm(68, 6, 3);
		const grit = noiseField(69, 192);
		return (u, v) => [0.85 + n(u, v) * 0.1 + (grit(u, v) - 0.5) * 0.1, grit(u, v) * 0.7 + n(u, v) * 0.3];
	},
	foil: () => {
		const r = ridged(75, 4, 4);
		const n = fbm(77, 8, 3);
		return (u, v) => {
			const f = r(u, v) * 0.7 + n(u, v) * 0.3;
			return [0.8 + f * 0.2, f];
		};
	},
	diamond: () => {
		return (u, v) => {
			const x = (u * 10) % 1,
				y = (v * 10) % 1;
			const a = Math.abs(x - 0.5) + Math.abs(y - 0.5);
			const ridge = Math.abs(a - 0.28) < 0.09 ? 1 : 0;
			return [0.76 + ridge * 0.22, ridge];
		};
	},
	slate: () => {
		const n = fbm(81, 4, 5);
		const r = ridged(83, 3, 4);
		return (u, v) => {
			const layer = Math.sin((v * 5 + n(u, v) * 2.5) * Math.PI) * 0.5 + 0.5;
			const crag = r(u, v);
			const s = 0.64 + layer * 0.16 + crag * 0.18;
			return [s, layer * 0.4 + crag * 0.6];
		};
	},
	marble: () => {
		const n = fbm(91, 2, 5);
		return (u, v) => {
			const vein = Math.abs(Math.sin((u * 3 + n(u, v) * 5) * Math.PI));
			return [0.78 + Math.pow(vein, 0.35) * 0.2, 0.48 + vein * 0.06];
		};
	},
	granite: () => {
		const macro = fbm(99, 6, 3);
		const a = noiseField(101, 64),
			b = noiseField(103, 128),
			c = noiseField(105, 192);
		return (u, v) => {
			const m = a(u, v) * 0.45 + b(u, v) * 0.35 + c(u, v) * 0.2;
			const speck = m > 0.62 ? 0.92 : m < 0.38 ? 0.38 : 0.62;
			return [speck * (0.78 + macro(u, v) * 0.34), m];
		};
	},
	// Irregular rounded polygonal flagstones with light mortar (matches Studio Cobblestone).
	cobble: () => {
		const n = fbm(111, 6, 4);
		const v1 = voronoi(113, 6);
		return (u, v) => {
			const warpU = u + (n(u, v) - 0.5) * 0.04;
			const warpV = v + (n(u + 0.3, v + 0.5) - 0.5) * 0.04;
			const [d1, d2, h] = v1(warpU, warpV);
			const edge = d2 - d1;
			if (edge < 0.085) return [0.94 - n(u, v) * 0.08, 0.08];
			const dome = Math.min(1, (edge - 0.085) * 4.2);
			const stone = 0.68 + h * 0.22 + (n(u, v) - 0.5) * 0.16 + dome * 0.08;
			return [stone, 0.3 + dome * 0.65 + n(u, v) * 0.05];
		};
	},
	// Dense fine small pebbles (matches Studio Pebble).
	pebble: () => {
		const v1 = voronoi(117, 14);
		const n = noiseField(119, 128);
		return (u, v) => {
			const [d1, d2, h] = v1(u, v);
			const edge = d2 - d1;
			if (edge < 0.12) return [0.58 + n(u, v) * 0.1, 0.1];
			const dome = Math.min(1, (edge - 0.12) * 3.5);
			return [0.64 + h * 0.32 + (n(u, v) - 0.5) * 0.1, 0.35 + dome * 0.65];
		};
	},
	// Crisp woven cloth crosshatch (matches Studio Fabric).
	fabric: () => {
		const macro = fbm(127, 8, 2);
		const fine = noiseField(129, 128);
		return (u, v) => {
			const freq = 16;
			const warp = Math.sin(u * Math.PI * 2 * freq) * 0.5 + 0.5;
			const weft = Math.sin(v * Math.PI * 2 * freq) * 0.5 + 0.5;
			const cell = (Math.floor(u * freq * 2) + Math.floor(v * freq * 2)) % 2;
			const weave = cell ? warp * 0.8 + weft * 0.2 : weft * 0.8 + warp * 0.2;
			return [0.52 + weave * 0.42 + (macro(u, v) - 0.5) * 0.1 + (fine(u, v) - 0.5) * 0.08, weave];
		};
	},
	ice: () => {
		const n = fbm(121, 3, 4);
		return (u, v) => [0.92 + n(u, v) * 0.08, n(u, v)];
	},
	glacier: () => {
		const r = ridged(125, 3, 4);
		const n = fbm(123, 4, 3);
		return (u, v) => {
			const f = r(u, v) * 0.72 + n(u, v) * 0.28;
			return [0.74 + f * 0.26, f];
		};
	},
	rock: () => {
		const n = fbm(131, 4, 6);
		const r = ridged(133, 4, 4);
		return (u, v) => {
			const f = r(u, v);
			return [0.5 + n(u, v) * 0.28 + f * 0.22, f * 0.6 + n(u, v) * 0.4];
		};
	},
	asphalt: () => {
		const n = fbm(135, 8, 4);
		const grit = noiseField(137, 256);
		return (u, v) => {
			const s = 0.68 + n(u, v) * 0.2 + (grit(u, v) - 0.5) * 0.22;
			return [s, grit(u, v) * 0.7 + n(u, v) * 0.3];
		};
	},
	tiles: () => {
		const n = fbm(141, 8, 2);
		return (u, v) => {
			const x = (u * 8) % 1,
				y = (v * 8) % 1;
			const grout = x < 0.06 || y < 0.06;
			return grout ? [0.76, 0.08] : [0.92 + n(u, v) * 0.08, 0.82];
		};
	},
	// Flat staggered roof shingles (matches Studio RoofShingles).
	shingles: () => {
		const n = fbm(151, 8, 3);
		const fine = noiseField(153, 128);
		return (u, v) => {
			const rows = 12;
			const cols = 6;
			const row = Math.floor(v * rows);
			const y = v * rows - row;
			const cx = u * cols + (row % 2) * 0.5;
			const col = Math.floor(cx);
			const x = cx - col;
			const gap = x < 0.05 || y < 0.08;
			const tabVar = hash2(col % cols, row);
			if (gap) return [0.46, 0.05];
			const shade = 0.68 + y * 0.16 + tabVar * 0.14 + (n(u, v) - 0.5) * 0.1 + (fine(u, v) - 0.5) * 0.06;
			return [shade, 0.25 + y * 0.65 + fine(u, v) * 0.1];
		};
	},
	// Curved barrel clay roof tiles with deep vertical ribs and row overlaps (matches Studio ClayRoofTiles).
	clayroof: () => {
		const n = fbm(155, 6, 3);
		return (u, v) => {
			const rows = 4;
			const cols = 4;
			const row = Math.floor(v * rows);
			const y = v * rows - row;
			const cx = u * cols;
			const col = Math.floor(cx);
			const x = cx - col;
			// Arch curve across each barrel tile
			const arch = Math.sin(x * Math.PI);
			const trough = x < 0.06 || x > 0.94;
			const lip = y < 0.1;
			const tileVar = hash2(col, row);
			if (lip) return [0.52, 0.08];
			if (trough) return [0.58, 0.18];
			const shade = 0.58 + arch * 0.34 + y * 0.08 + (tileVar - 0.5) * 0.1 + (n(u, v) - 0.5) * 0.08;
			return [shade, arch * 0.8 + y * 0.15 + n(u, v) * 0.05];
		};
	},
	carpet: () => {
		const a = noiseField(161, 200);
		const n = fbm(163, 12, 3);
		return (u, v) => [0.8 + n(u, v) * 0.14 + (a(u, v) - 0.5) * 0.18, a(u, v)];
	},
	// Mottled rust-orange and dark oxidized metal (RGB 4-tuple so rust shows cleanly).
	corroded: () => {
		const n = fbm(171, 6, 5);
		const fine = noiseField(173, 128);
		return (u, v) => {
			const m = n(u, v);
			const rust = Math.max(0, Math.min(1, (m - 0.36) * 2.8));
			const metalR = 0.44,
				metalG = 0.46,
				metalB = 0.48;
			const rustR = 0.68,
				rustG = 0.45,
				rustB = 0.28;
			const grit = 0.85 + fine(u, v) * 0.3;
			return [
				Math.min(1, (metalR + (rustR - metalR) * rust) * grit),
				Math.min(1, (metalG + (rustG - metalG) * rust) * grit),
				Math.min(1, (metalB + (rustB - metalB) * rust) * grit),
				m * 0.65 + fine(u, v) * 0.35,
			];
		};
	},
	lava: () => {
		const r = ridged(181, 4, 4);
		const n = fbm(183, 8, 4);
		return (u, v) => {
			const ridge = r(u, v);
			const crack = ridge > 0.72;
			return [crack ? 0.92 : 0.2 + n(u, v) * 0.14, crack ? 0.08 : 0.78 + n(u, v) * 0.2];
		};
	},
};

// Roblox material -> pattern, roughness, metalness, tile size in studs, optional shade multiplier (s) & bumpScale.
export const MATERIALS = {
	Plastic: { p: "plastic", r: 0.62, m: 0, tile: 8, bump: 0.15 },
	SmoothPlastic: { p: "flat", r: 0.4, m: 0, tile: 8 },
	Neon: { p: "flat", r: 1, m: 0, neon: true },
	Wood: { p: "wood", r: 0.72, m: 0, tile: 6, s: 0.96, bump: 0.35 },
	WoodPlanks: { p: "planks", r: 0.72, m: 0, tile: 6, s: 0.94, bump: 0.6 },
	Marble: { p: "marble", r: 0.3, m: 0, tile: 10, s: 0.94, bump: 0.1 },
	Basalt: { p: "rock", r: 0.85, m: 0, tile: 8, s: 0.96, bump: 0.9 },
	Slate: { p: "slate", r: 0.8, m: 0, tile: 8, s: 1.0, bump: 0.9 },
	CrackedLava: { p: "lava", r: 0.8, m: 0, tile: 8, s: 0.76, bump: 0.85 },
	Concrete: { p: "concrete", r: 0.9, m: 0, tile: 8, s: 0.98, bump: 0.45 },
	Limestone: { p: "concrete", r: 0.85, m: 0, tile: 10, s: 1.05, bump: 0.5 },
	Granite: { p: "granite", r: 0.65, m: 0, tile: 6, s: 0.68, bump: 0.65 },
	Pavement: { p: "pavement", r: 0.88, m: 0, tile: 6, s: 0.78, bump: 0.75 },
	Brick: { p: "brick", r: 0.85, m: 0, tile: 6, s: 1.0, bump: 0.8 },
	Pebble: { p: "pebble", r: 0.8, m: 0, tile: 4, s: 1.04, bump: 0.7 },
	Cobblestone: { p: "cobble", r: 0.85, m: 0, tile: 6, s: 0.98, bump: 0.85 },
	Rock: { p: "rock", r: 0.9, m: 0, tile: 10, s: 0.9, bump: 0.9 },
	Sandstone: { p: "slate", r: 0.85, m: 0, tile: 10, s: 0.95, bump: 0.75 },
	CorrodedMetal: { p: "corroded", r: 0.78, m: 0.4, tile: 6, s: 1.08, bump: 0.65 },
	DiamondPlate: { p: "diamond", r: 0.35, m: 0.85, tile: 3, s: 1.0, bump: 0.7 },
	Foil: { p: "foil", r: 0.16, m: 0.92, tile: 4, s: 1.08, bump: 0.7 },
	Metal: { p: "metal", r: 0.35, m: 0.85, tile: 8, s: 1.0, bump: 0.2 },
	Grass: { p: "grass", r: 0.95, m: 0, tile: 6, s: 0.92, bump: 0.65 },
	LeafyGrass: { p: "leafy", r: 0.95, m: 0, tile: 6, s: 0.78, bump: 0.85 },
	Sand: { p: "sand", r: 0.95, m: 0, tile: 8, s: 1.0, bump: 0.65 },
	Fabric: { p: "fabric", r: 0.95, m: 0, tile: 4, s: 0.6, bump: 0.75 },
	Snow: { p: "snow", r: 0.82, m: 0, tile: 10, s: 0.94, bump: 0.65 },
	Mud: { p: "rock", r: 0.95, m: 0, tile: 8, s: 0.76, bump: 0.85 },
	Ground: { p: "rock", r: 0.95, m: 0, tile: 8, s: 0.72, bump: 0.85 },
	Asphalt: { p: "asphalt", r: 0.95, m: 0, tile: 6, s: 0.7, bump: 0.55 },
	Salt: { p: "salt", r: 0.8, m: 0, tile: 6, s: 1.0, bump: 0.45 },
	Ice: { p: "ice", r: 0.12, m: 0, tile: 12, s: 1.02, bump: 0.25 },
	Glacier: { p: "glacier", r: 0.18, m: 0, tile: 8, s: 1.0, bump: 0.85 },
	Glass: { p: "flat", r: 0.05, m: 0, glass: true },
	ForceField: { p: "flat", r: 1, m: 0, force: true },
	Air: { p: "flat", r: 1, m: 0, hidden: true },
	Water: { p: "ice", r: 0.05, m: 0, water: true, tile: 16 },
	Cardboard: { p: "concrete", r: 0.95, m: 0, tile: 6, s: 0.84, bump: 0.35 },
	Carpet: { p: "carpet", r: 1, m: 0, tile: 4, s: 1.0, bump: 0.55 },
	CeramicTiles: { p: "tiles", r: 0.25, m: 0, tile: 4, s: 1.02, bump: 0.4 },
	ClayRoofTiles: { p: "clayroof", r: 0.8, m: 0, tile: 4, s: 0.92, bump: 0.95 },
	RoofShingles: { p: "shingles", r: 0.9, m: 0, tile: 4, s: 1.08, bump: 0.85 },
	Leather: { p: "concrete", r: 0.65, m: 0, tile: 3, s: 1.04, bump: 0.35 },
	Plaster: { p: "plaster", r: 0.92, m: 0, tile: 10, s: 0.98, bump: 0.35 },
	Rubber: { p: "flat", r: 0.85, m: 0, tile: 8, s: 0.84 },
};

// Roblox's default terrain colours, used when a game never calls SetMaterialColor.
export const TERRAIN_COLORS = {
	Grass: [0.416, 0.498, 0.247],
	LeafyGrass: [0.451, 0.518, 0.29],
	Sand: [0.561, 0.494, 0.373],
	Rock: [0.4, 0.424, 0.435],
	Slate: [0.247, 0.498, 0.42],
	Water: [0.047, 0.329, 0.361],
	Snow: [0.765, 0.78, 0.855],
	Ground: [0.4, 0.361, 0.231],
	Mud: [0.227, 0.18, 0.141],
	Basalt: [0.118, 0.118, 0.145],
	Asphalt: [0.451, 0.482, 0.42],
	Concrete: [0.498, 0.4, 0.247],
	Brick: [0.541, 0.337, 0.243],
	Cobblestone: [0.518, 0.482, 0.353],
	Glacier: [0.396, 0.69, 0.918],
	Ice: [0.506, 0.761, 0.878],
	Limestone: [0.808, 0.678, 0.541],
	Pavement: [0.58, 0.58, 0.549],
	Salt: [0.776, 0.741, 0.71],
	Sandstone: [0.537, 0.353, 0.278],
	WoodPlanks: [0.545, 0.427, 0.31],
	CrackedLava: [0.91, 0.612, 0.29],
};

const cache = new Map();

export function textures(name) {
	const def = MATERIALS[name] || MATERIALS.Plastic;
	const scale = def.s ?? 1;
	const key = `${def.p}|${scale}`;
	if (cache.has(key)) return cache.get(key);
	const fn = (PATTERNS[def.p] || PATTERNS.flat)();
	const hasPattern = def.p !== "flat";
	const needsMap = hasPattern || scale !== 1;
	const shade = new Uint8Array(SIZE * SIZE * 4);
	const bump = new Uint8Array(SIZE * SIZE * 4);
	const clampByte = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
	for (let y = 0; y < SIZE; y++)
		for (let x = 0; x < SIZE; x++) {
			const out = fn(x / SIZE, y / SIZE);
			const i = (y * SIZE + x) * 4;
			if (out.length === 4) {
				shade[i] = clampByte(out[0] * scale);
				shade[i + 1] = clampByte(out[1] * scale);
				shade[i + 2] = clampByte(out[2] * scale);
				bump[i] = bump[i + 1] = bump[i + 2] = clampByte(out[3]);
			} else {
				const sv = clampByte(out[0] * scale);
				shade[i] = shade[i + 1] = shade[i + 2] = sv;
				bump[i] = bump[i + 1] = bump[i + 2] = clampByte(out[1]);
			}
			shade[i + 3] = bump[i + 3] = 255;
		}
	const make = (data, srgb) => {
		const t = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
		t.wrapS = t.wrapT = THREE.RepeatWrapping;
		t.magFilter = THREE.LinearFilter;
		t.minFilter = THREE.LinearMipmapLinearFilter;
		t.generateMipmaps = true;
		t.anisotropy = 8;
		if (srgb) t.colorSpace = THREE.SRGBColorSpace;
		t.needsUpdate = true;
		return t;
	};
	const out = { map: needsMap ? make(shade, true) : null, bump: hasPattern ? make(bump, false) : null, def };
	cache.set(key, out);
	return out;
}
