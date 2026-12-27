// A game's look: what its world is painted with, how its shapes are built, and pictures of it.
// New models are made to match it, and measured against it.
import { partsOf } from "./spec.js";

const hex = (c) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
const bytes = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

export function lab(c) {
	const [r, g, b] = c.map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
	const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
	const [x, y, z] = [f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), f(0.2126 * r + 0.7152 * g + 0.0722 * b), f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)];
	return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export const distance = (a, b) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]));

// Several palettes as one.
export const blend = (...palettes) => palette(palettes.flat().map((c) => [bytes(c.hex), c.share]), { most: 16 });

// Weighted colors grouped by eye: the heaviest color takes in everything close to it. Returns [{ hex, share }].
export function palette(weighted, { most = 12, near = 13, least = 0.004 } = {}) {
	const sum = new Map();
	for (const [c, w] of weighted) {
		const k = c.map((v) => Math.round(v / 6) * 6).join();
		const was = sum.get(k) || { c: [0, 0, 0], w: 0 };
		sum.set(k, { c: was.c.map((v, i) => v + c[i] * w), w: was.w + w });
	}
	const all = [...sum.values()].filter((e) => e.w > 0).map((e) => ({ c: e.c.map((v) => v / e.w), w: e.w })).sort((a, b) => b.w - a.w);
	const total = all.reduce((s, e) => s + e.w, 0);
	const groups = [];
	for (const e of all) {
		const home = groups.find((g) => distance(g.c, e.c) < near);
		if (home) home.w += e.w;
		else groups.push({ ...e });
	}
	return groups.sort((a, b) => b.w - a.w).map((g) => ({ hex: hex(g.c), share: g.w / total })).filter((g) => g.share >= least).slice(0, most);
}

const areaOf = ([x, y, z]) => 2 * (x * y + y * z + x * z);
const shares = (map, total) => [...map].map(([name, w]) => ({ name, share: w / total })).filter((e) => e.share >= 0.01).sort((a, b) => b.share - a.share).slice(0, 8);

// Reads the paint, materials and build of an opened place. Lune writes an empty list as {}.
export function measure(scene) {
	const parts = Object.values(scene.parts || {}).filter((p) => p.t < 0.9 && !p.ph && Math.max(...p.s) <= 2000);
	const paint = [];
	const materials = new Map();
	let total = 0;
	let round = 0;
	let painted = 0;
	const thin = [];
	for (const p of parts) {
		// Floors and sea are huge; capped, so the things standing on them still count.
		const w = Math.min(400, areaOf(p.s));
		// A baked mesh carries its own colors, so its part color says little. The pictures show those.
		if (p.mesh === undefined) {
			paint.push([p.c.map((v) => v * 255), w]);
			painted += w;
		}
		materials.set(p.m, (materials.get(p.m) || 0) + w);
		total += w;
		if (["ball", "cylinder", "mesh"].includes(p.k)) round++;
		if (Math.max(...p.s) < 60) thin.push(Math.min(...p.s));
	}
	thin.sort((a, b) => a - b);
	const light = {};
	for (const k of ["lighting", "atmosphere", "effects"]) if (scene[k]) light[k] = scene[k];
	return {
		parts: parts.length,
		// The few plain parts of a sculpted game don't speak for the rest of it.
		paint: painted >= total * 0.4 ? palette(paint) : [],
		materials: total ? shares(materials, total) : [],
		round: parts.length ? round / parts.length : 0,
		thin: thin[thin.length >> 1] ?? 0,
		light,
	};
}

const percent = (v) => (v < 0.01 ? "under 1%" : `${Math.round(v * 100)}%`);
const list = (colors) => colors.map((c) => `${c.hex} ${percent(c.share)}`).join(", ");

// What the AI reads next to the pictures.
export function describeLook(look) {
	const m = look.measured;
	const out = [`This model is for the game ${look.name ? `"${look.name}"` : "in the pictures"}. It must look as if the same artist made it for that game.`];
	if (m?.paint.length) out.push(`Paint used on its parts, by area: ${list(m.paint)}.`);
	if (look.seen.length) out.push(`Colors in the pictures, with the game's light on them: ${list(look.seen)}.`);
	if (m?.materials.length) out.push(`Materials, by area: ${m.materials.map((e) => `${e.name} ${percent(e.share)}`).join(", ")}.`);
	if (m?.parts) out.push(`${percent(m.round)} of its parts are round or sculpted; a typical part is ${Math.round(m.thin * 100) / 100} studs at its thinnest.`);
	return out.join("\n");
}

// Where a model leaves the look, in words the AI can act on.
export function strays(look, model) {
	const known = [...(look.measured?.paint || []), ...look.seen].map((c) => c.hex);
	const materials = look.measured?.materials.map((e) => e.name) || [];
	const colors = new Map();
	const surfaces = new Map();
	let total = 0;
	for (const piece of model.children)
		for (const p of partsOf(piece)) {
			const w = areaOf(p.size);
			total += w;
			if (known.length) {
				const near = known.reduce((best, h) => Math.min(best, distance(bytes(h), p.color)), Infinity);
				if (near > 20) {
					const key = `${piece.name}|${hex(p.color.map((v) => Math.round(v / 24) * 24))}`;
					const was = colors.get(key) || { piece: piece.name, color: p.color, w: 0 };
					colors.set(key, { ...was, w: was.w + w });
				}
			}
			if (materials.length && p.material !== "Neon" && p.material !== "Glass" && !materials.includes(p.material)) {
				const was = surfaces.get(p.material) || { w: 0, pieces: new Set() };
				was.w += w;
				was.pieces.add(piece.name);
				surfaces.set(p.material, was);
			}
		}
	const out = [...surfaces].filter(([, e]) => e.w / total > 0.04).sort((a, b) => b[1].w - a[1].w).map(([m, e]) => `${m} on ${[...e.pieces].slice(0, 5).join(", ")}: the game doesn't use this material`);
	for (const e of [...colors.values()].filter((e) => e.w / total > 0.02).sort((a, b) => b.w - a.w).slice(0, 8)) {
		const nearest = known.reduce((a, b) => (distance(bytes(a), e.color) <= distance(bytes(b), e.color) ? a : b));
		out.push(`${e.piece}: ${hex(e.color)} is far from the game's colors; the nearest is ${nearest}`);
	}
	return out;
}
