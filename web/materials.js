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
	const at = (x, y) => g[((y % cells) + cells) % cells * cells + (((x % cells) + cells) % cells)];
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

// fn(u, v) -> [shade 0..1 (multiplies colour), height 0..1 (bump)]
const PATTERNS = {
	flat: () => () => [1, 0.5],
	plastic: () => {
		const n = fbm(3, 8, 3);
		return (u, v) => [0.97 + n(u, v) * 0.03, n(u, v)];
	},
	// Grain runs along u. Stretched noise, because even stripes read as corduroy.
	wood: (seed = 11) => {
		const broad = streaks(seed, 2, 12);
		const fine = streaks(seed + 5, 4, 72);
		const pores = streaks(seed + 9, 10, 128);
		return (u, v) => {
			const g = broad(u, v) * 0.5 + fine(u, v) * 0.5;
			const pore = pores(u, v) > 0.8 ? 0.07 : 0;
			return [0.8 + g * 0.24 - pore, g - pore * 3];
		};
	},
	planks: () => {
		const broad = streaks(17, 2, 24);
		const fine = streaks(23, 4, 96);
		return (u, v) => {
			const rows = 4;
			const row = Math.floor(v * rows);
			const y = v * rows - row;
			const x = (u + row * 0.37) % 1;
			const seam = Math.min(y, 1 - y) < 0.025 || Math.min(x, 1 - x) < 0.006;
			const tone = [0.9, 0.82, 0.94, 0.86][row];
			const g = broad(x, v) * 0.6 + fine(x, v) * 0.4;
			return seam ? [0.6, 0] : [tone + (g - 0.5) * 0.18, 0.6 + g * 0.3];
		};
	},
	brick: () => {
		const n = fbm(31, 8, 3);
		return (u, v) => {
			const rows = 8;
			const row = Math.floor(v * rows);
			const x = (u * 4 + (row % 2) * 0.5) % 1;
			const y = v * rows - row;
			const mortar = y < 0.12 || x < 0.06;
			const tone = 0.85 + ((row * 31 + Math.floor(u * 4 + (row % 2) * 0.5) * 17) % 10) / 60;
			return mortar ? [0.68, 0.1] : [tone - n(u, v) * 0.1, 0.7 + n(u, v) * 0.3];
		};
	},
	concrete: () => {
		const n = fbm(41, 6, 5);
		const speck = noiseField(43, 128);
		return (u, v) => {
			const s = 0.86 + n(u, v) * 0.14 - (speck(u, v) > 0.92 ? 0.08 : 0);
			return [s, n(u, v)];
		};
	},
	grass: () => {
		const n = fbm(51, 4, 5);
		const blades = noiseField(53, 96);
		return (u, v) => {
			const s = 0.78 + n(u, v) * 0.22 + (blades(u, v) - 0.5) * 0.14;
			return [s, blades(u, v)];
		};
	},
	sand: () => {
		const n = fbm(61, 4, 3);
		const grain = noiseField(63, 160);
		return (u, v) => [0.9 + n(u, v) * 0.08 + (grain(u, v) - 0.5) * 0.06, grain(u, v)];
	},
	metal: () => {
		const n = fbm(71, 2, 2);
		const brush = noiseField(73, 200);
		return (u, v) => [0.9 + n(u, v) * 0.06 + (brush(u * 0.05, v) - 0.5) * 0.06, 0.5];
	},
	diamond: () => {
		return (u, v) => {
			const x = (u * 8) % 1,
				y = (v * 8) % 1;
			const a = Math.abs(x - 0.5) + Math.abs(y - 0.5);
			const ridge = Math.abs(a - 0.3) < 0.06 ? 1 : 0;
			return [0.85 + ridge * 0.15, ridge];
		};
	},
	slate: () => {
		const n = fbm(81, 3, 5);
		return (u, v) => {
			const layer = Math.sin((v * 6 + n(u, v) * 2) * Math.PI) * 0.5 + 0.5;
			return [0.75 + layer * 0.2, layer];
		};
	},
	marble: () => {
		const n = fbm(91, 2, 5);
		return (u, v) => {
			const vein = Math.abs(Math.sin((u * 3 + n(u, v) * 5) * Math.PI));
			return [0.82 + Math.pow(vein, 0.3) * 0.18, 0.5];
		};
	},
	granite: () => {
		const a = noiseField(101, 64),
			b = noiseField(103, 128);
		return (u, v) => {
			const s = a(u, v) > 0.7 ? 0.7 : b(u, v) > 0.8 ? 1 : 0.88;
			return [s, a(u, v)];
		};
	},
	cobble: () => {
		const n = fbm(111, 4, 3);
		const cells = 5;
		const r = rng(113);
		const pts = [];
		for (let i = 0; i < cells * cells; i++) pts.push([((i % cells) + r()) / cells, (Math.floor(i / cells) + r()) / cells]);
		return (u, v) => {
			let best = 9,
				second = 9;
			for (const [px, py] of pts)
				for (const ox of [-1, 0, 1])
					for (const oy of [-1, 0, 1]) {
						const d = Math.hypot(u - px - ox, v - py - oy);
						if (d < best) {
							second = best;
							best = d;
						} else if (d < second) second = d;
					}
			const edge = second - best;
			return edge < 0.02 ? [0.6, 0] : [0.82 + n(u, v) * 0.18, Math.min(1, edge * 6)];
		};
	},
	fabric: () => {
		return (u, v) => {
			const w = Math.sin(u * Math.PI * 2 * 48) * Math.sin(v * Math.PI * 2 * 48);
			return [0.9 + w * 0.06, 0.5 + w * 0.5];
		};
	},
	ice: () => {
		const n = fbm(121, 3, 4);
		return (u, v) => [0.95 + n(u, v) * 0.05, n(u, v)];
	},
	rock: () => {
		const n = fbm(131, 3, 6);
		return (u, v) => [0.72 + n(u, v) * 0.28, n(u, v)];
	},
	tiles: () => {
		const n = fbm(141, 8, 2);
		return (u, v) => {
			const x = (u * 4) % 1,
				y = (v * 4) % 1;
			const grout = x < 0.04 || y < 0.04;
			return grout ? [0.7, 0] : [0.94 + n(u, v) * 0.06, 0.8];
		};
	},
	roof: () => {
		const n = fbm(151, 6, 3);
		return (u, v) => {
			const rows = 6,
				row = Math.floor(v * rows);
			const y = v * rows - row;
			const x = (u * 6 + (row % 2) * 0.5) % 1;
			const shade = 0.72 + y * 0.25 + n(u, v) * 0.08;
			return [x < 0.04 ? 0.6 : shade, y];
		};
	},
	carpet: () => {
		const a = noiseField(161, 200);
		return (u, v) => [0.88 + (a(u, v) - 0.5) * 0.16, a(u, v)];
	},
	corroded: () => {
		const n = fbm(171, 4, 5);
		return (u, v) => [0.7 + n(u, v) * 0.3, n(u, v)];
	},
	lava: () => {
		const n = fbm(181, 4, 4);
		return (u, v) => {
			const crack = Math.abs(n(u, v) - 0.5) < 0.04;
			return [crack ? 1.6 : 0.4 + n(u, v) * 0.2, crack ? 0 : 0.8];
		};
	},
};

// Roblox material -> pattern, roughness, metalness, tile size in studs.
export const MATERIALS = {
	Plastic: { p: "plastic", r: 0.62, m: 0, tile: 8 },
	SmoothPlastic: { p: "flat", r: 0.4, m: 0, tile: 8 },
	Neon: { p: "flat", r: 1, m: 0, neon: true },
	Wood: { p: "wood", r: 0.72, m: 0, tile: 6 },
	WoodPlanks: { p: "planks", r: 0.72, m: 0, tile: 8 },
	Marble: { p: "marble", r: 0.3, m: 0, tile: 10 },
	Basalt: { p: "rock", r: 0.85, m: 0, tile: 10 },
	Slate: { p: "slate", r: 0.8, m: 0, tile: 10 },
	CrackedLava: { p: "lava", r: 0.8, m: 0, tile: 12 },
	Concrete: { p: "concrete", r: 0.9, m: 0, tile: 10 },
	Limestone: { p: "concrete", r: 0.85, m: 0, tile: 12 },
	Granite: { p: "granite", r: 0.6, m: 0, tile: 8 },
	Pavement: { p: "concrete", r: 0.9, m: 0, tile: 12 },
	Brick: { p: "brick", r: 0.85, m: 0, tile: 8 },
	Pebble: { p: "cobble", r: 0.8, m: 0, tile: 4 },
	Cobblestone: { p: "cobble", r: 0.85, m: 0, tile: 8 },
	Rock: { p: "rock", r: 0.9, m: 0, tile: 12 },
	Sandstone: { p: "slate", r: 0.85, m: 0, tile: 12 },
	CorrodedMetal: { p: "corroded", r: 0.75, m: 0.6, tile: 8 },
	DiamondPlate: { p: "diamond", r: 0.35, m: 0.85, tile: 4 },
	Foil: { p: "metal", r: 0.2, m: 1, tile: 4 },
	Metal: { p: "metal", r: 0.35, m: 0.85, tile: 8 },
	Grass: { p: "grass", r: 0.95, m: 0, tile: 8 },
	LeafyGrass: { p: "grass", r: 0.95, m: 0, tile: 8 },
	Sand: { p: "sand", r: 0.95, m: 0, tile: 8 },
	Fabric: { p: "fabric", r: 0.95, m: 0, tile: 4 },
	Snow: { p: "sand", r: 0.8, m: 0, tile: 12 },
	Mud: { p: "rock", r: 0.95, m: 0, tile: 10 },
	Ground: { p: "rock", r: 0.95, m: 0, tile: 10 },
	Asphalt: { p: "concrete", r: 0.95, m: 0, tile: 10 },
	Salt: { p: "sand", r: 0.8, m: 0, tile: 8 },
	Ice: { p: "ice", r: 0.12, m: 0, tile: 12 },
	Glacier: { p: "ice", r: 0.15, m: 0, tile: 12 },
	Glass: { p: "flat", r: 0.05, m: 0, glass: true },
	ForceField: { p: "flat", r: 1, m: 0, force: true },
	Air: { p: "flat", r: 1, m: 0, hidden: true },
	Water: { p: "ice", r: 0.05, m: 0, water: true, tile: 16 },
	Cardboard: { p: "concrete", r: 0.95, m: 0, tile: 6 },
	Carpet: { p: "carpet", r: 1, m: 0, tile: 4 },
	CeramicTiles: { p: "tiles", r: 0.25, m: 0, tile: 8 },
	ClayRoofTiles: { p: "roof", r: 0.8, m: 0, tile: 8 },
	RoofShingles: { p: "roof", r: 0.9, m: 0, tile: 6 },
	Leather: { p: "concrete", r: 0.65, m: 0, tile: 4 },
	Plaster: { p: "concrete", r: 0.92, m: 0, tile: 12 },
	Rubber: { p: "flat", r: 0.9, m: 0, tile: 8 },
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
	const key = def.p;
	if (cache.has(key)) return cache.get(key);
	const fn = (PATTERNS[def.p] || PATTERNS.flat)();
	const shade = new Uint8Array(SIZE * SIZE * 4);
	const bump = new Uint8Array(SIZE * SIZE * 4);
	for (let y = 0; y < SIZE; y++)
		for (let x = 0; x < SIZE; x++) {
			const [s, h] = fn(x / SIZE, y / SIZE);
			const i = (y * SIZE + x) * 4;
			const sv = Math.max(0, Math.min(255, Math.round(Math.min(s, 1) * 255)));
			shade[i] = shade[i + 1] = shade[i + 2] = sv;
			shade[i + 3] = 255;
			const hv = Math.max(0, Math.min(255, Math.round(h * 255)));
			bump[i] = bump[i + 1] = bump[i + 2] = hv;
			bump[i + 3] = 255;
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
	const out = { map: def.p === "flat" ? null : make(shade, true), bump: def.p === "flat" ? null : make(bump, false), def };
	cache.set(key, out);
	return out;
}
