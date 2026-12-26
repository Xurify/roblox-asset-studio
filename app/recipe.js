// A model is kept as its recipe: the list of generator calls that made it. The recipe is small enough to send
// back to the AI for the next change, and it always builds the same parts.
//   { name, pieces: [{ id, tool, settings, at: [x, y, z], turn }] }
import { pose } from "./cframe.js";
import { KIT, build, clean, propertiesOf } from "./kit/index.js";
import { rgb } from "./kit/maker.js";
import { flicker, floating } from "./inspect.js";
import { boundsOf, partsOf } from "./spec.js";
import { MATERIALS } from "../web/material-names.js";

export const MAX_PARTS = 6000;

const PART = {
	size_x: { type: "number", min: 0.05, max: 200, default: 1 },
	size_y: { type: "number", min: 0.05, max: 200, default: 1 },
	size_z: { type: "number", min: 0.05, max: 200, default: 1 },
	shape: { type: "string", options: ["Block", "Ball", "Cylinder", "Wedge", "CornerWedge"], default: "Block", about: "Cylinder lies along X. Wedge rises toward +Z. CornerWedge peaks at +X, -Z" },
	color: { type: "color", default: "#8a6242" },
	material: { type: "string", options: MATERIALS, default: "Wood" },
	tip: { type: "number", min: -180, max: 180, default: 0, about: "degrees about X" },
	roll: { type: "number", min: -180, max: 180, default: 0, about: "degrees about Z" },
	transparency: { type: "number", min: 0, max: 0.95, default: 0 },
	light: { type: "number", min: 0, max: 60, default: 0, about: "reach of a light inside it; 0 for none" },
	light_color: { type: "color", default: "#ffd9a0" },
};

export const settingsOf = (tool) => (tool === "part" ? PART : KIT[tool]?.settings);

export const emptyDoc = (name = "Model") => ({ name, pieces: [] });

function onePart(piece) {
	const { settings: s, notes } = clean(PART, piece.settings);
	const cls = { Wedge: "WedgePart", CornerWedge: "CornerWedgePart" }[s.shape] || "Part";
	const size = [s.size_x, s.size_y, s.size_z];
	const part = { class: cls, name: piece.id, size, cf: pose(piece.at, [s.tip, piece.turn, s.roll]), color: rgb(s.color), material: s.material, transparency: s.transparency };
	if (cls === "Part") part.shape = s.shape;
	if (s.light) {
		part.castShadow = false;
		part.children = [{ class: "PointLight", name: "Light", color: rgb(s.light_color), range: s.light, brightness: 1.4, shadows: false }];
	}
	return { model: part, notes };
}

export function buildPiece(piece) {
	if (piece.tool === "part") return onePart(piece);
	return build(piece.tool, piece.settings, { seed: piece.id, name: piece.id, at: piece.at, turn: piece.turn });
}

export function buildModel(doc) {
	const children = doc.pieces.map((p) => buildPiece(p).model);
	const model = { class: "Model", name: doc.name, children };
	const { min, max } = boundsOf(partsOf(model));
	model.pivot = [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2];
	return model;
}

const tidy = (n) => Math.round(n * 10) / 10;

// What a person would point at on the finished model, in words the AI can act on.
export function faults(doc, model = buildModel(doc)) {
	const out = [];
	const owner = new Map();
	for (const c of model.children) for (const p of partsOf(c)) owner.set(p, c.name);
	const base = boundsOf(partsOf(model)).min[1];
	const loose = new Map();
	for (const group of floating(model, base)) for (const p of group) loose.set(owner.get(p), [...(loose.get(owner.get(p)) || []), p]);
	for (const [id, parts] of loose) {
		const b = boundsOf(parts);
		const all = partsOf(model.children.find((c) => c.name === id)).length;
		out.push(`${id}: ${parts.length === all ? "touches nothing that reaches the ground" : `${parts.length} of its ${all} parts float`} (lowest point y ${tidy(b.min[1])}, near x ${tidy((b.min[0] + b.max[0]) / 2)}, z ${tidy((b.min[2] + b.max[2]) / 2)})`);
	}
	const shimmer = new Map();
	for (const [a, b] of flicker(model)) {
		const [p, q] = [owner.get(a), owner.get(b)];
		if (p !== q) shimmer.set([p, q].sort().join(" and "), [a, b]);
	}
	for (const pair of shimmer.keys()) out.push(`${pair}: faces share a plane and will flicker; move one by 0.05`);
	return out;
}

// ---- the AI's tools -----------------------------------------------------------------------------------------

const PLACE = {
	id: { type: "string", description: "short unique name, such as front_fence" },
	at: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3, description: "[x, y, z] in studs" },
	turn: { type: "number", description: "degrees about Y; 0 faces -Z, 90 faces -X, 180 faces +Z, -90 faces +X" },
};

export const TOOLS = [
	{ name: "name_model", description: "Give the model a short plain name.", input_schema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } },
	...Object.entries(KIT).map(([name, def]) => ({
		name,
		description: def.about,
		input_schema: { type: "object", properties: { ...PLACE, ...propertiesOf(def.settings) }, required: ["id", "at"] },
	})),
	{ name: "part", description: "One plain part, for a detail no generator makes. `at` is its middle.", input_schema: { type: "object", properties: { ...PLACE, ...propertiesOf(PART) }, required: ["id", "at"] } },
	{
		name: "change",
		description: "Change a piece already in the model. Give only what should differ; the rest stays.",
		input_schema: { type: "object", properties: { id: PLACE.id, at: PLACE.at, turn: PLACE.turn, settings: { type: "object", description: "settings of that piece's own tool", additionalProperties: true } }, required: ["id"] },
	},
	{ name: "remove", description: "Take pieces out of the model.", input_schema: { type: "object", properties: { ids: { type: "array", items: { type: "string" } } }, required: ["ids"] } },
];

class Refused extends Error {}

const place = (v) => {
	if (!Array.isArray(v) || v.length !== 3 || !v.every((n) => Number.isFinite(n) && Math.abs(n) <= 1000)) throw new Refused("at must be [x, y, z], each within 1000 studs");
	return v;
};

function describe(piece) {
	const { model, notes } = buildPiece(piece);
	const parts = partsOf(model);
	const { min, max } = boundsOf(parts);
	const span = ["x", "y", "z"].map((k, i) => `${k} ${tidy(min[i])} to ${tidy(max[i])}`).join(", ");
	return [`${piece.id}: ${parts.length} parts, ${span}`, ...notes].join("\n");
}

// Runs one tool call on the recipe, in place. Returns { ok, text }; a refused call leaves the recipe as it was.
export function applyTool(doc, tool, input) {
	try {
		if (!input || typeof input !== "object") throw new Refused("the settings didn't arrive whole; send the call again");
		if (tool === "name_model") {
			if (typeof input.name !== "string" || !input.name.trim()) throw new Refused("name must be some words");
			doc.name = input.name.trim().slice(0, 60);
			return { ok: true, text: `named ${doc.name}` };
		}
		if (tool === "remove") {
			const ids = Array.isArray(input.ids) ? input.ids : [];
			const missing = ids.filter((id) => !doc.pieces.some((p) => p.id === id));
			doc.pieces = doc.pieces.filter((p) => !ids.includes(p.id));
			return { ok: !missing.length, text: missing.length ? `no piece called ${missing.join(", ")}` : `removed ${ids.join(", ")}` };
		}
		if (tool === "change") {
			const i = doc.pieces.findIndex((p) => p.id === input.id);
			if (i < 0) throw new Refused(`no piece called ${input.id}. Pieces: ${doc.pieces.map((p) => p.id).join(", ")}`);
			const was = doc.pieces[i];
			const next = { ...was, settings: { ...was.settings, ...(input.settings || {}) } };
			if (input.at !== undefined) next.at = place(input.at);
			if (Number.isFinite(input.turn)) next.turn = input.turn;
			const text = describe(next);
			doc.pieces[i] = next;
			return { ok: true, text };
		}
		if (!settingsOf(tool)) throw new Refused(`no tool called ${tool}`);
		const { id, at, turn = 0, ...settings } = input;
		if (typeof id !== "string" || !/^[\w -]{1,40}$/.test(id)) throw new Refused("id must be 1 to 40 letters, digits, spaces, _ or -");
		if (doc.pieces.some((p) => p.id === id)) throw new Refused(`${id} is taken; use change, or pick another id`);
		const piece = { id, tool, settings, at: place(at), turn: Number.isFinite(turn) ? turn : 0 };
		const text = describe(piece);
		doc.pieces.push(piece);
		if (partsOf(buildModel(doc)).length > MAX_PARTS) {
			doc.pieces.pop();
			throw new Refused(`that would pass ${MAX_PARTS} parts; make it smaller or remove something`);
		}
		return { ok: true, text };
	} catch (e) {
		if (e instanceof Refused) return { ok: false, text: e.message };
		throw e;
	}
}

// A recipe that came from outside (the page sends it back), checked before use.
export function readDoc(raw) {
	const doc = emptyDoc(typeof raw?.name === "string" ? raw.name.slice(0, 60) : undefined);
	for (const p of Array.isArray(raw?.pieces) ? raw.pieces.slice(0, 500) : []) {
		const r = applyTool(doc, p?.tool, { ...(p?.settings || {}), id: p?.id, at: p?.at, turn: p?.turn });
		if (!r.ok) throw new Error(`This model can't be read: ${r.text}`);
	}
	return doc;
}
