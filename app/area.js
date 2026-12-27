// One area of an opened place, being redesigned. The area is given its own space, so the AI works as it does on any
// model: 0, 0, 0 is the middle of the area on the ground, and -Z faces the person's camera, in quarter turns.
import { mul, pose, sub } from "./cframe.js";
import { boundsOf, partsOf, toScene, walk } from "./spec.js";
import { boxAll, boxOf, nameThings, survey, thingsOf } from "../web/things.js";

const NEAR = 45; // studs around the area that the AI is told about
const tidy = (n) => Math.round(n * 10) / 10;
const quarter = (cf) => cf.map((v, i) => (i < 3 ? v : Math.abs(v) < 1e-9 ? 0 : v));

export class AreaError extends Error {}

// The same model somewhere else.
export function moved(model, frame) {
	const out = structuredClone(model);
	for (const [n] of walk(out)) if (n.cf) n.cf = mul(frame, n.cf);
	if (out.pivot) out.pivot = mul(frame, [...out.pivot, 1, 0, 0, 0, 1, 0, 0, 0, 1]).slice(0, 3);
	return out;
}

const inverse = (f) => {
	const r = [f[3], f[6], f[9], f[4], f[7], f[10], f[5], f[8], f[11]];
	return [0, 1, 2].map((k) => -(r[k * 3] * f[0] + r[k * 3 + 1] * f[1] + r[k * 3 + 2] * f[2])).concat(r);
};

const numbers = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);

// input: { parts: [index], box: [x0, z0, x1, z1], ground, heights?: [[x, z, y]], view?: { pos, look, fov }, all?: true }
export function openArea(place, input) {
	const s = (place.survey ||= survey(place.scene));
	if (!numbers(input.box, 4) || !Number.isFinite(input.ground)) throw new AreaError("Mark an area first.");
	const [x0, z0, x1, z1] = input.box;
	const [wide, deep] = [x1 - x0, z1 - z0];
	if (!(wide >= 2 && deep >= 2)) throw new AreaError("That area is too small. Mark one at least 2 studs wide.");
	if (wide > 160 || deep > 160) throw new AreaError("That area is too big. Keep it within 160 by 160 studs, and do the rest after.");
	const ids = [...new Set(Array.isArray(input.parts) ? input.parts : [])].filter((i) => Number.isInteger(i) && s.parts[i]);
	const view = input.view && numbers(input.view.pos, 3) && numbers(input.view.look, 3) ? { name: "the person's own view", pos: input.view.pos, look: input.view.look, fov: Math.min(90, Math.max(20, Number(input.view.fov) || 50)) } : null;

	const middle = [(x0 + x1) / 2, input.ground, (z0 + z1) / 2];
	const to = view ? sub(view.pos, middle) : [0, 0, -1];
	// The quarter turn whose -Z points closest to the camera.
	const turn = [0, 90, 180, -90].reduce((best, t) => {
		const a = (t * Math.PI) / 180;
		const score = -Math.sin(a) * to[0] - Math.cos(a) * to[2];
		return score > best.score + 1e-6 ? { t, score } : best;
	}, { t: 0, score: -Infinity }).t;
	const frame = quarter(pose(middle, [0, turn, 0]));
	const back = inverse(frame);
	const swapped = Math.abs(turn) === 90;
	const size = swapped ? [deep, wide] : [wide, deep];
	const things = thingsOf(s, ids).map((t) => ({ ...t, stays: t.live && !input.all }));
	const heights = (Array.isArray(input.heights) ? input.heights : []).filter((h) => numbers(h, 3)).slice(0, 200);
	const tall = Math.max(8, ...things.map((t) => t.box.max[1] - input.ground));
	return { place, s, ids, things, box: input.box, middle, frame, back, size, view, heights, tall, all: Boolean(input.all) };
}

// What a recipe takes out of the place: every thing but those that must stay and those it keeps.
export function goneThings(area, doc) {
	const keep = new Set(doc?.keep || []);
	return area.things.filter((t) => !t.stays && !keep.has(t.name));
}

// Hidden parts that go too: the ones inside a thing that goes, and loose walls nobody can see. A hidden part you
// can walk through is usually a trigger some script listens to, so it stays.
function goneHidden(area, things) {
	const { s, box: [x0, z0, x1, z1] } = area;
	const nodes = new Set(things.filter((t) => t.node >= 0).map((t) => t.node));
	return s.hidden.filter((h) => {
		const home = s.homeOf(h);
		if (home >= 0) return nodes.has(home);
		const b = boxOf(h);
		return h.solid && !h.l && b.min[0] >= x0 && b.max[0] <= x1 && b.min[2] >= z0 && b.max[2] <= z1 && b.max[1] > area.middle[1] + 0.3;
	});
}

// { parts: indices in the scene, numbers: places in the saved file, coded: things only a script made }
export function goneOf(area, doc) {
	const things = goneThings(area, doc);
	const numbersGone = [];
	const added = [];
	const coded = [];
	for (const t of things) {
		const own = t.parts.map((i) => area.s.parts[i]);
		if (own.every((p) => p.a)) added.push(...own.map((p) => p.a));
		else if (own.every((p) => p.i !== undefined)) numbersGone.push(...own.map((p) => p.i), ...(t.node >= 0 && area.s.tree[t.node].i !== undefined ? [area.s.tree[t.node].i] : []));
		else coded.push(t);
	}
	for (const h of goneHidden(area, things)) if (h.i !== undefined) numbersGone.push(h.i);
	return { parts: things.flatMap((t) => t.parts), numbers: [...new Set(numbersGone)], added, coded };
}

const lists = (scene, k) => (Array.isArray(scene[k]) ? scene[k] : Object.values(scene[k] || {}));

const inside = (p, b, slack = 0.05) => p.every((v, k) => v >= b.min[k] - slack && v <= b.max[k] + slack);

// Lights hang inside parts, and the scene lists them apart: one goes when it sits in a part that went.
export function lightsGone(area, parts) {
	const boxes = parts.map((i) => area.s.boxes[i]);
	const whole = boxAll(boxes);
	return lists(area.place.scene, "lights").flatMap((l, i) => (whole && inside(l.cf.slice(0, 3), whole, 1) && boxes.some((b) => inside(l.cf.slice(0, 3), b)) ? [i] : []));
}

// The place with the area swapped. `within` studs around it are enough for a picture; leave it out for all of it.
export function compose(area, gone, model, within) {
	const { scene } = area.place;
	const out = new Set(gone);
	const dark = new Set(lightsGone(area, gone));
	const [x0, z0, x1, z1] = area.box;
	const close = (b) => !within || (b.min[0] < x1 + within && b.max[0] > x0 - within && b.min[2] < z1 + within && b.max[2] > z0 - within);
	const number = new Map();
	const own = new Set(area.ids); // marked, so a camera looks for a way past walls and not past the subject
	const parts = [];
	area.s.parts.forEach((p, i) => {
		if (out.has(i) || !close(area.s.boxes[i])) return;
		number.set(i, parts.length);
		parts.push(own.has(i) ? { ...p, own: true } : p);
	});
	const added = model ? toScene(moved(model, area.frame)) : { parts: [], lights: [], texts: [] };
	const from = parts.length;
	return {
		...scene,
		parts: [...parts, ...added.parts.map((p) => ({ ...p, own: true }))],
		lights: [...lists(scene, "lights").filter((l, i) => !dark.has(i)), ...added.lights],
		texts: [...lists(scene, "texts").filter((t) => number.has(t.part)).map((t) => ({ ...t, part: number.get(t.part) })), ...added.texts.map((t) => ({ ...t, part: t.part + from }))],
		stats: { ...scene.stats, parts: parts.length + added.parts.length },
	};
}

// Only what is new, for a page that already shows the place.
export function layerOf(area, model, gone) {
	const { parts, lights, texts } = toScene(moved(model, area.frame));
	return { parts, lights, texts, hide: gone, dark: lightsGone(area, gone) };
}

// ---- where to look from

export function viewsOf(area, height = area.tall) {
	const reach = Math.hypot(...area.size, height);
	const look = [area.middle[0], area.middle[1] + Math.min(height, 30) * 0.35, area.middle[2]];
	const fov = 50;
	const far = reach * 0.95 + 8;
	// In the area's own directions, so "front" means the same here and in the pictures of the model alone. The renderer
	// takes the first direction with a clear view, or stops short of what is in the way (Viewer.stand).
	const from = (name, ...ways) => ({
		name,
		look,
		fov,
		reach: reach * 0.7 + 20,
		far,
		ways: ways.map((v) => {
			const d = sub(mul(area.frame, [...v, 1, 0, 0, 0, 1, 0, 0, 0, 1]).slice(0, 3), area.middle);
			const l = Math.hypot(...d);
			return d.map((c) => c / l);
		}),
	});
	return [
		...(area.view ? [area.view] : []),
		from("in place, from the front", [-0.8, 0.62, -0.9], [0.8, 0.62, -0.9], [-0.1, 0.5, -1], [-0.3, 0.2, -1]),
		from("in place, from the back", [0.8, 0.62, 0.9], [-0.8, 0.62, 0.9], [0.1, 0.5, 1], [0.3, 0.2, 1]),
		from("in place, from above (front at the bottom)", [0, 1, -0.02], [0, 1, -0.5]),
	];
}

// ---- what the AI is told

function spanOf(area, box) {
	const corners = [];
	for (const x of [box.min[0], box.max[0]]) for (const z of [box.min[2], box.max[2]]) corners.push(mul(area.back, [x, box.min[1], z, 1, 0, 0, 0, 1, 0, 0, 0, 1]));
	const r = (k) => `${tidy(Math.min(...corners.map((c) => c[k])))} to ${tidy(Math.max(...corners.map((c) => c[k])))}`;
	return `x ${r(0)}, y ${tidy(box.min[1] - area.middle[1])} to ${tidy(box.max[1] - area.middle[1])}, z ${r(2)}`;
}

function groundLine(area) {
	const at = area.heights.map(([x, z, y]) => mul(area.back, [x, y, z, 1, 0, 0, 0, 1, 0, 0, 0, 1]).slice(0, 3));
	const ys = at.map((p) => p[1]);
	if (!at.length || Math.max(...ys) - Math.min(...ys) < 0.35) return "The ground is already there and flat, with its top at y 0.";
	return `The ground is already there and not flat. Its top, as x, z: y: ${at.map((p) => `${tidy(p[0])}, ${tidy(p[2])}: ${tidy(p[1])}`).join("; ")}. Stand each piece on the ground under it.`;
}

export function describeArea(area) {
	const [w, d] = area.size;
	const [stay, go] = [area.things.filter((t) => t.stays), area.things.filter((t) => !t.stays)];
	const line = (t) => `- ${t.name}: ${t.parts.length === 1 ? "1 part" : `${t.parts.length} parts`}, ${spanOf(area, t.box)}`;
	const own = new Set(area.ids);
	const reach = { min: [area.box[0] - NEAR, 0, area.box[1] - NEAR], max: [area.box[2] + NEAR, 0, area.box[3] + NEAR] };
	const close = area.s.boxes.flatMap((b, i) => (!own.has(i) && b.min[0] < reach.max[0] && b.max[0] > reach.min[0] && b.min[2] < reach.max[2] && b.max[2] > reach.min[2] ? [i] : []));
	const away = (b) => Math.hypot(Math.max(area.box[0] - b.max[0], b.min[0] - area.box[2], 0), Math.max(area.box[1] - b.max[2], b.min[2] - area.box[3], 0));
	const level = (b) => b.max[1] > area.middle[1] - 6 && b.min[1] < area.middle[1] + area.tall + 10;
	const round = thingsOf(area.s, close.filter((i) => level(area.s.boxes[i])))
		.map((t) => ({ ...t, away: Math.min(...t.parts.map((i) => away(area.s.boxes[i]))) }))
		.sort((a, b) => a.away - b.away)
		.slice(0, 24);
	const list = (title, rows) => (rows.length ? `${title}\n${rows.join("\n")}` : "");
	return [
		"You are redesigning one area inside a finished game. What you build replaces what stands there now, and everything around it stays. It must look as if it had always been part of this place.",
		`Your space is this area alone: x ${tidy(-w / 2)} to ${tidy(w / 2)}, z ${tidy(-d / 2)} to ${tidy(d / 2)}. 0, 0, 0 is its middle, on the ground. -Z is the side the person looks from. No part may reach past those edges; leave a little air at them.`,
		`${groundLine(area)} Don't build a base plate or a lawn under your work. Lay paving or a new floor only where the design needs it, thin and just above y 0.`,
		`What stood here was up to ${tidy(area.tall)} studs tall. Stay near that, unless the request asks for something else.`,
		list("Standing here now. All of it will be gone, unless you name it in keep_original:", go.slice(0, 60).map(line)),
		list("These stay, because the game's scripts use them. Build around them, and don't block the way to them:", stay.slice(0, 30).map(line)),
		list("Around the area, nearest first. These stay. Line up with paths, doors and walls that meet the edge:", round.map((t) => line({ ...t, name: t.label }))),
	]
		.filter(Boolean)
		.join("\n\n");
}

export const KEEP_TOOL = {
	name: "keep_original",
	description:
		"Say which of the things standing in the area now should stay as they are. Everything else there is taken out. Keep what the request doesn't ask to change and what is better than you could rebuild it. Each call replaces the list; an empty list takes everything out.",
	input_schema: { type: "object", properties: { names: { type: "array", items: { type: "string" } } }, required: ["names"] },
};

export function keepOriginal(area, doc, input) {
	const names = Array.isArray(input?.names) ? input.names.filter((n) => typeof n === "string") : null;
	if (!names) return { ok: false, text: "names must be a list" };
	const known = area.things.map((t) => t.name);
	const wrong = names.filter((n) => !known.includes(n));
	if (wrong.length) return { ok: false, text: `nothing here is called ${wrong.join(", ")}. Here now: ${known.join(", ") || "nothing"}` };
	doc.keep = [...new Set(names)];
	return { ok: true, text: `${doc.keep.length ? `${doc.keep.join(", ")} stay` : "nothing is kept"}; ${goneThings(area, doc).length} things go` };
}

// ---- faults only a place has

export function areaFaults(area, doc, model) {
	const out = [];
	const [w, d] = area.size;
	const kept = area.things.filter((t) => t.stays || (doc.keep || []).includes(t.name));
	for (const piece of model.children) {
		const b = boundsOf(partsOf(piece));
		const over = [["left (-X)", -w / 2 - b.min[0]], ["right (+X)", b.max[0] - w / 2], ["front (-Z)", -d / 2 - b.min[2]], ["back (+Z)", b.max[2] - d / 2]].filter(([, n]) => n > 0.25);
		if (over.length) out.push(`${piece.name}: reaches out of the area by ${over.map(([side, n]) => `${tidy(n)} at the ${side}`).join(" and ")}`);
		// Middles close together: standing next to a thing is fine, standing in it is not.
		const world = boxAll(partsOf(moved({ class: "Model", name: "", children: [piece] }, area.frame)).map((p) => boxOf({ cf: p.cf, s: p.size })));
		for (const t of kept) {
			// Skirting and trim lie flat against a wall, and what stands at that wall covers them.
			if (Math.min(...t.box.max.map((v, k) => v - t.box.min[k])) < 1.5) continue;
			const shared = [0, 1, 2].map((k) => Math.min(world.max[k], t.box.max[k]) - Math.max(world.min[k], t.box.min[k]));
			const small = [0, 1, 2].map((k) => Math.min(world.max[k] - world.min[k], t.box.max[k] - t.box.min[k]));
			if (shared.every((v, k) => v > Math.max(0.4, small[k] * 0.35))) out.push(`${piece.name}: stands in ${t.name}, which stays`);
		}
	}
	return out;
}

// The highest ground in the area, in its own space: what reaches down to it stands. A rug or a floorboard's worth is let go.
export const footing = (area) => Math.max(0, ...area.heights.map((h) => h[2] - area.middle[1])) + 0.2;

// ---- after the build

export function noteFor(area, doc) {
	const { coded } = goneOf(area, doc);
	const all = [...(area.place.coded || []), ...coded];
	return { coded: [...new Set(all.map((t) => t.path))], named: nameThings(all) };
}
