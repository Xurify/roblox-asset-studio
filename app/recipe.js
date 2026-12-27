// A model is kept as its recipe: the list of generator calls that made it. The recipe is small enough to send
// back to the AI for the next change, and it always builds the same parts.
//   { name, pieces: [{ id, tool, settings, at: [x, y, z], turn }], designs?: { name: design } }
// `designs` holds the objects the AI made up for this model (see object.js); place_object pieces point at them.
import { pose } from "./cframe.js";
import { KIT, build, clean, propertiesOf } from "./kit/index.js";
import { rgb } from "./kit/maker.js";
import { flicker, floating } from "./inspect.js";
import { buildObject, readDesign } from "./object.js";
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

const OBJECT = {
	object: { type: "string", about: "name of a designed object" },
	scale: { type: "number", min: 0.1, max: 10, default: 1 },
};

export const settingsOf = (tool) => ({ part: PART, place_object: OBJECT })[tool] || KIT[tool]?.settings;

export const emptyDoc = (name = "Model") => ({ name, pieces: [] });

const cleanPart = (given) => clean(PART, Object.fromEntries(Object.entries(given).filter(([k]) => !["name", "at", "turn", "chain", "ring", "mirror"].includes(k))));

function makePart(s, cf, name, color = rgb(s.color)) {
	const cls = { Wedge: "WedgePart", CornerWedge: "CornerWedgePart" }[s.shape] || "Part";
	const part = { class: cls, name, size: [s.size_x, s.size_y, s.size_z], cf, color, material: s.material, transparency: s.transparency };
	if (cls === "Part") part.shape = s.shape;
	if (s.light) {
		part.castShadow = false;
		part.children = [{ class: "PointLight", name: "Light", color: rgb(s.light_color), range: s.light, brightness: 1.4, shadows: false }];
	}
	return part;
}

function onePart(piece) {
	const { settings: s, notes } = clean(PART, piece.settings);
	return { model: makePart(s, pose(piece.at, [s.tip, piece.turn, s.roll]), piece.id), notes };
}

function placedObject(piece, designs = {}) {
	const { colors, ...given } = piece.settings;
	const { settings, notes } = clean(OBJECT, given);
	const design = Object.hasOwn(designs, settings.object ?? "") && designs[settings.object];
	if (!design) throw new Refused(`no object called ${settings.object}; design it first. Designed: ${Object.keys(designs).join(", ") || "none"}`);
	const paint = {};
	for (const [slot, hex] of Object.entries(colors || {})) {
		if (Object.hasOwn(design.colors, slot) && /^#[0-9a-f]{6}$/i.test(hex)) paint[slot] = hex;
		else notes.push(`colors: ${slot} ignored; its colors are ${Object.keys(design.colors).join(", ") || "fixed"}`);
	}
	return { model: buildObject(design, { scale: settings.scale, colors: paint }, piece, cleanPart, makePart), notes };
}

export function buildPiece(piece, designs) {
	if (piece.tool === "part") return onePart(piece);
	if (piece.tool === "place_object") return placedObject(piece, designs);
	return build(piece.tool, piece.settings, { seed: piece.id, name: piece.id, at: piece.at, turn: piece.turn });
}

export function buildModel(doc) {
	const children = doc.pieces.map((p) => buildPiece(p, doc.designs).model);
	const model = { class: "Model", name: doc.name, children };
	const { min, max } = boundsOf(partsOf(model));
	model.pivot = [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2];
	return model;
}

const tidy = (n) => Math.round(n * 10) / 10;

// What a person would point at on the finished model, in words the AI can act on.
export function faults(doc, model = buildModel(doc), ground = undefined) {
	const out = [];
	const owner = new Map();
	for (const c of model.children) for (const p of partsOf(c)) owner.set(p, c.name);
	const base = ground ?? boundsOf(partsOf(model)).min[1];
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
	{ name: "part", description: "One plain loose part, for a single small detail. `at` is its middle. For anything made of several parts use design_object.", input_schema: { type: "object", properties: { ...PLACE, ...propertiesOf(PART) }, required: ["id", "at"] } },
	{
		name: "design_object",
		description:
			"Design your own object from parts, for anything no generator makes: a cart, a boat, a statue, a machine. Nothing appears until place_object. Write it around its own foot: y 0 is the ground, the front faces -Z, x 0 is the middle. Sending the same name again replaces the design everywhere it is placed.",
		input_schema: {
			type: "object",
			properties: {
				name: { type: "string", description: "short unique name, such as rowboat" },
				about: { type: "string", description: "one line on what it is, for reuse later" },
				colors: { type: "object", description: 'named colors, such as {"hull": "#3f5f7a", "trim": "#e8dcc0"}. Parts use the names, so a placed copy can be repainted', additionalProperties: { type: "string" } },
				parts: {
					type: "array",
					items: {
						type: "object",
						properties: {
							name: { type: "string" },
							at: { ...PLACE.at, description: "middle of the part" },
							turn: { type: "number", description: "degrees about Y" },
							...propertiesOf(PART),
							color: { type: "string", description: "a name from colors, or #rrggbb" },
							chain: {
								type: "object",
								description: "Copies in a row. Each starts from the one before: moved by `move`, then turned by turn, tip and roll, then resized by scale. Small angles bend it into a tail, horn, neck, arch or spiral.",
								properties: { count: { type: "number", description: "in all, up to 60" }, move: PLACE.at, turn: { type: "number" }, tip: { type: "number" }, roll: { type: "number" }, scale: { type: "number", description: "0.5 to 1.5; default 1" } },
								required: ["count", "move"],
							},
							ring: {
								type: "object",
								description: "Copies turned around an axis: wheel spokes, petals, posts, staves. Applied after chain.",
								properties: { count: { type: "number" }, axis: { type: "string", enum: ["x", "y", "z"], description: "default y" }, around: { ...PLACE.at, description: "a point on the axis; default [0, 0, 0]" }, arc: { type: "number", description: "degrees covered; default 360" } },
								required: ["count"],
							},
							mirror: { type: "string", enum: ["x", "z", "xz"], description: "also a mirror image across x = 0, z = 0 or both. Applied last" },
						},
						required: ["at"],
					},
				},
			},
			required: ["name", "parts"],
		},
	},
	{
		name: "place_object",
		description: "Put a designed object in the model. Place it as often as you like, at other sizes and colors.",
		input_schema: { type: "object", properties: { ...PLACE, ...propertiesOf(OBJECT), colors: { type: "object", description: "repaint some of its named colors", additionalProperties: { type: "string" } } }, required: ["id", "at", "object"] },
	},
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

const spanOf = (parts) => {
	const { min, max } = boundsOf(parts);
	return ["x", "y", "z"].map((k, i) => `${k} ${tidy(min[i])} to ${tidy(max[i])}`).join(", ");
};

function describe(piece, designs) {
	const { model, notes } = buildPiece(piece, designs);
	const parts = partsOf(model);
	return [`${piece.id}: ${parts.length} parts, ${spanOf(parts)}`, ...notes].join("\n");
}

const tooMany = (doc) => doc.pieces.length && partsOf(buildModel(doc)).length > MAX_PARTS;
const TOO_MANY = `that would pass ${MAX_PARTS} parts; make it smaller or remove something`;

function designObject(doc, input) {
	const name = typeof input.name === "string" ? input.name.trim() : "";
	if (!/^[\w -]{1,40}$/.test(name) || name === "__proto__") throw new Refused("name must be 1 to 40 letters, digits, spaces, _ or -");
	const { design, notes } = readDesign(input, cleanPart, Refused);
	const designs = { ...doc.designs, [name]: design };
	const parts = partsOf(buildPiece({ id: name, tool: "place_object", settings: { object: name }, at: [0, 0, 0], turn: 0 }, designs).model);
	const foot = boundsOf(parts).min[1];
	if (Math.abs(foot) > 0.3) notes.push(`its lowest point is y ${tidy(foot)}, not 0`);
	if (tooMany({ ...doc, designs })) throw new Refused(TOO_MANY);
	doc.designs = designs;
	const placed = doc.pieces.filter((p) => p.settings.object === name).length;
	return [`${name}: ${parts.length} parts, ${spanOf(parts)}. ${placed ? `Updated where it is placed (${placed})` : "Not placed yet"}`, ...notes.slice(0, 12)].join("\n");
}

// Runs one tool call on the recipe, in place. Returns { ok, text }; a refused call leaves the recipe as it was.
// `library` holds objects designed for earlier models; one that gets placed is copied in, so a recipe stands alone.
export function applyTool(doc, tool, input, library = {}) {
	try {
		if (!input || typeof input !== "object") throw new Refused("the settings didn't arrive whole; send the call again");
		if (tool === "name_model") {
			if (typeof input.name !== "string" || !input.name.trim()) throw new Refused("name must be some words");
			doc.name = input.name.trim().slice(0, 60);
			return { ok: true, text: `named ${doc.name}` };
		}
		if (tool === "design_object") return { ok: true, text: designObject(doc, input) };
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
			const text = describe(next, doc.designs);
			doc.pieces[i] = next;
			if (tooMany(doc)) {
				doc.pieces[i] = was;
				throw new Refused(TOO_MANY);
			}
			return { ok: true, text };
		}
		if (!settingsOf(tool)) throw new Refused(`no tool called ${tool}`);
		const { id, at, turn = 0, ...settings } = input;
		if (typeof id !== "string" || !/^[\w -]{1,40}$/.test(id)) throw new Refused("id must be 1 to 40 letters, digits, spaces, _ or -");
		if (doc.pieces.some((p) => p.id === id)) throw new Refused(`${id} is taken; use change, or pick another id`);
		const piece = { id, tool, settings, at: place(at), turn: Number.isFinite(turn) ? turn : 0 };
		const known = doc.designs;
		const saved = tool === "place_object" && !Object.hasOwn(known || {}, settings.object ?? "") && Object.hasOwn(library, settings.object ?? "");
		const designs = saved ? { ...known, [settings.object]: library[settings.object] } : known;
		const text = describe(piece, designs);
		if (tooMany({ ...doc, designs, pieces: [...doc.pieces, piece] })) throw new Refused(TOO_MANY);
		if (designs) doc.designs = designs;
		doc.pieces.push(piece);
		return { ok: true, text };
	} catch (e) {
		if (e instanceof Refused) return { ok: false, text: e.message };
		throw e;
	}
}

// A recipe that came from outside (the page sends it back), checked before use.
export function readDoc(raw) {
	const doc = emptyDoc(typeof raw?.name === "string" ? raw.name.slice(0, 60) : undefined);
	for (const [name, d] of Object.entries(raw?.designs || {}).slice(0, 100)) {
		const r = applyTool(doc, "design_object", { ...d, name });
		if (!r.ok) throw new Error(`This model can't be read: ${r.text}`);
	}
	for (const p of Array.isArray(raw?.pieces) ? raw.pieces.slice(0, 500) : []) {
		const r = applyTool(doc, p?.tool, { ...(p?.settings || {}), id: p?.id, at: p?.at, turn: p?.turn });
		if (!r.ok) throw new Error(`This model can't be read: ${r.text}`);
	}
	// Names of things that stay, when the model stands in an area of a place (area.js).
	if (Array.isArray(raw?.keep)) doc.keep = raw.keep.filter((n) => typeof n === "string").slice(0, 500);
	return doc;
}
