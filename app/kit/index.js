// Every generator the app can call, the check on its settings, and the model each call makes.
import { Maker, hashOf } from "./maker.js";
import * as plants from "./plants.js";
import * as building from "./building.js";
import * as props from "./props.js";
import { pose } from "../cframe.js";

const pickKit = (module, names) => Object.fromEntries(names.map((n) => [n, module[n]]));

export const KIT = {
	...pickKit(props, ["ground", "path"]),
	...pickKit(building, ["room", "wall", "plank_wall", "window_row", "roof", "chimney", "post_frame", "tower", "lantern_room"]),
	...pickKit(plants, ["tree", "bush", "flowers", "pot_plant", "rock"]),
	...pickKit(props, ["pond", "lamp", "bench", "fence", "railing", "stairs", "sign", "crate", "barrel", "awning", "stall_table"]),
};

const HEX = /^#[0-9a-f]{6}$/i;
const OPENING = {
	kind: { type: "string", options: ["window", "door", "gap"], default: "window" },
	x: { type: "number", min: -40, max: 40, default: 0 },
	y: { type: "number", min: 0, max: 40, default: 2.6 },
	width: { type: "number", min: 1, max: 20 },
	height: { type: "number", min: 1, max: 20 },
	arch: { type: "boolean", default: false },
	lit: { type: "boolean", default: false, about: "warm light behind the glass" },
	glazed: { type: "boolean", default: false, about: "a small lit pane in a door" },
	shutters: { type: "color", default: "" },
	flower_box: { type: "boolean", default: false },
	color: { type: "color", default: "" },
};

// Fills in what is missing and pulls numbers into range. Notes say what changed, in words the AI can act on.
export function clean(settings, given = {}, where = "") {
	const out = {};
	const notes = [];
	for (const k of Object.keys(given)) if (!settings[k]) notes.push(`${where}${k} isn't a setting; ignored`);
	for (const [k, d] of Object.entries(settings)) {
		let v = given[k];
		if (v === undefined || v === null) {
			if (d.default !== undefined) out[k] = d.default;
			continue;
		}
		const bad = () => {
			notes.push(`${where}${k}: ${JSON.stringify(v)} isn't allowed; used ${JSON.stringify(d.default)}`);
			v = d.default;
		};
		if (d.type === "number") {
			if (typeof v !== "number" || !Number.isFinite(v)) bad();
			else if (v < d.min || v > d.max) {
				const kept = Math.min(d.max, Math.max(d.min, v));
				notes.push(`${where}${k}: ${v} is outside ${d.min} to ${d.max}; used ${kept}`);
				v = kept;
			}
			if (/^(count|windows|bands|lilies)$/.test(k)) v = Math.round(v);
		} else if (d.type === "boolean") {
			if (typeof v !== "boolean") bad();
		} else if (d.type === "color") {
			if (typeof v !== "string" || (v !== "" && !HEX.test(v)) || (v === "" && d.default !== "")) bad();
		} else if (d.type === "list") {
			if (!Array.isArray(v)) bad();
			else {
				const kept = v.filter((x) => d.options.includes(x)).slice(0, 8);
				if (kept.length < v.length) notes.push(`${where}${k}: kept ${JSON.stringify(kept)}; choose from ${d.options.join(", ")}`);
				v = kept;
			}
		} else if (d.type === "openings") {
			if (!Array.isArray(v)) bad();
			else
				v = v.slice(0, 16).map((o, i) => {
					const r = clean(OPENING, o && typeof o === "object" ? o : {}, `${k}[${i}].`);
					notes.push(...r.notes);
					return r.settings;
				});
		} else if (typeof v !== "string" || (d.options && !d.options.includes(v))) bad();
		if (v !== undefined) out[k] = v;
	}
	return { settings: out, notes };
}

function schemaOf(d) {
	const about = [d.about, d.min !== undefined && `${d.min} to ${d.max}`, d.default !== undefined && d.default !== "" && typeof d.default !== "object" && `default ${d.default}`].filter(Boolean).join("; ");
	const base = about ? { description: about } : {};
	if (d.type === "number") return { type: "number", ...base };
	if (d.type === "boolean") return { type: "boolean", ...base };
	if (d.type === "color") return { type: "string", description: ["#rrggbb", about].filter(Boolean).join("; ") };
	if (d.type === "list") return { type: "array", items: { type: "string", enum: d.options }, ...base };
	if (d.type === "openings") return { type: "array", ...base, items: { type: "object", properties: propertiesOf(OPENING), required: ["kind", "x"] } };
	return { type: "string", ...(d.options && { enum: d.options }), ...base };
}
export const propertiesOf = (settings) => Object.fromEntries(Object.entries(settings).map(([k, d]) => [k, schemaOf(d)]));

// One generator call as a Model. The same settings and seed always give the same parts.
export function build(tool, given = {}, { seed = 1, name, at = [0, 0, 0], turn = 0 } = {}) {
	const def = KIT[tool];
	if (!def) throw new Error(`no generator called ${tool}`);
	const { settings, notes } = clean(def.settings, given);
	const m = new Maker(hashOf(`${tool}:${seed}`));
	m.frame = pose(at, [0, turn, 0]);
	const said = def.make(m, settings) || [];
	return { model: { class: "Model", name: name || tool, children: m.parts }, notes: [...notes, ...said] };
}
