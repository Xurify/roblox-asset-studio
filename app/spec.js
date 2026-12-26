// The model spec: a JSON tree that becomes both the picture and the .rbxm.
//   { class, name, children }                                   Model, Folder
//   { class, name, size, cf, color, material, ... , children }  Part, WedgePart, CornerWedgePart, TrussPart
//   { class, color, brightness, range, angle, face }            PointLight, SpotLight, SurfaceLight (inside a part)
// CFrames are absolute, as they are in Roblox. Colors are 0-255. Every part is anchored.
import { MATERIALS } from "../web/material-names.js";
import { TEMPLATE } from "../web/template.js";

export const BACKDROP = [0.93, 0.915, 0.885];

export const PART_CLASSES = ["Part", "WedgePart", "CornerWedgePart", "TrussPart"];
export const LIGHT_CLASSES = ["PointLight", "SpotLight", "SurfaceLight"];
const GROUPS = ["Model", "Folder"];
const SHAPES = ["Block", "Ball", "Cylinder"];
const FACES = ["Front", "Back", "Top", "Bottom", "Left", "Right"];

export function* walk(node, path = []) {
	yield [node, path];
	for (const c of node.children || []) yield* walk(c, [...path, node]);
}

export function partsOf(node) {
	const out = [];
	for (const [n] of walk(node)) if (PART_CLASSES.includes(n.class)) out.push(n);
	return out;
}

export function boundsOf(parts) {
	const min = [Infinity, Infinity, Infinity];
	const max = [-Infinity, -Infinity, -Infinity];
	for (const p of parts)
		for (let r = 0; r < 3; r++) {
			const half = [0, 1, 2].reduce((s, c) => s + (Math.abs(p.cf[3 + r * 3 + c]) * p.size[c]) / 2, 0);
			min[r] = Math.min(min[r], p.cf[r] - half);
			max[r] = Math.max(max[r], p.cf[r] + half);
		}
	return parts.length ? { min, max } : { min: [0, 0, 0], max: [0, 0, 0] };
}

// Returns a list of plain sentences; empty means the spec is fine to export.
export function validate(root) {
	const bad = [];
	const num = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);
	if (root.class !== "Model") bad.push("the top of a spec must be a Model");
	for (const [n, path] of walk(root)) {
		const who = [...path, n].map((x) => x.name || x.class).join("/");
		const parent = path.at(-1);
		if (GROUPS.includes(n.class)) continue;
		if (LIGHT_CLASSES.includes(n.class)) {
			if (!PART_CLASSES.includes(parent?.class)) bad.push(`${who}: a light must sit in a part`);
			if (!num(n.color, 3)) bad.push(`${who}: bad color`);
			if (!(n.range >= 0 && n.range <= 60)) bad.push(`${who}: range must be 0 to 60`);
			if (n.face && !FACES.includes(n.face)) bad.push(`${who}: unknown face ${n.face}`);
			continue;
		}
		if (!PART_CLASSES.includes(n.class)) {
			bad.push(`${who}: unknown class ${n.class}`);
			continue;
		}
		if (!num(n.size, 3) || n.size.some((s) => s < 0.05 || s > 2048)) bad.push(`${who}: size must be 0.05 to 2048`);
		if (!num(n.cf, 12)) bad.push(`${who}: bad CFrame`);
		if (!num(n.color, 3)) bad.push(`${who}: bad color`);
		if (!MATERIALS.includes(n.material)) bad.push(`${who}: unknown material ${n.material}`);
		if (n.shape && !SHAPES.includes(n.shape)) bad.push(`${who}: unknown shape ${n.shape}`);
	}
	return bad;
}

const KIND = { WedgePart: "wedge", CornerWedgePart: "cornerwedge", TrussPart: "block" };

// The same scene format lune/export.luau writes, so one renderer draws files and built models.
export function toScene(root) {
	const scene = { version: 1, parts: [], meshes: [], lights: [], terrain: [], texts: [], spawns: [], images: [], avatars: [], ...TEMPLATE, backdrop: BACKDROP };
	const unit = (c) => c.map((x) => x / 255);
	for (const [n] of walk(root)) {
		if (!PART_CLASSES.includes(n.class)) continue;
		scene.parts.push({
			k: KIND[n.class] || (n.shape || "Block").toLowerCase(),
			n: n.name,
			s: n.size,
			cf: n.cf,
			c: unit(n.color),
			m: n.material,
			t: n.transparency || 0,
			r: n.reflectance || 0,
			sh: n.castShadow !== false,
		});
		if (n.text) scene.texts.push({ k: "surface", part: scene.parts.length - 1, face: n.text.face, text: n.text.value, c: unit(n.text.color), t: 0 });
		for (const l of n.children || []) {
			if (!LIGHT_CLASSES.includes(l.class)) continue;
			scene.lights.push({
				k: l.class.replace("Light", "").toLowerCase(),
				cf: n.cf,
				c: unit(l.color),
				b: l.brightness,
				r: l.range,
				a: l.angle ?? 90,
				f: l.face || "Front",
				s: !!l.shadows,
				size: n.size,
			});
		}
	}
	scene.stats = { parts: scene.parts.length };
	return scene;
}
