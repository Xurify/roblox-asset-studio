// The kit sheet: every generator in two or three settings, beside a 5-stud figure for scale.
import { KIT, build } from "./index.js";
import { boundsOf, partsOf, toScene } from "../spec.js";
import { faults } from "../recipe.js";

const HOUSE = { width: 14, depth: 11, height: 8.6 };
const SHEET = {
	ground: [{ width: 16, depth: 13 }, { width: 16, depth: 13, surface: "paving" }, { width: 16, depth: 13, surface: "sand" }],
	path: [{ length: 10 }, { length: 10, kind: "planks" }, { length: 10, kind: "earth", curve: 2 }],
	room: [
		{ ...HOUSE, finish: "timber_frame", front: [{ kind: "door", x: -3, arch: true }, { kind: "window", x: 3, lit: true, flower_box: true }], left: [{ kind: "window", x: 0, shutters: "#4f6f5c" }] },
		{ ...HOUSE, finish: "stone", moss: 0.5, front: [{ kind: "door", x: 2.6, color: "#7a4a3a" }, { kind: "window", x: -3, arch: true, width: 3, height: 4.2 }], left: [{ kind: "window", x: 0 }] },
		{ ...HOUSE, finish: "planks", color: "#7f9aa0", trim_color: "#e9e1d0", front: [{ kind: "door", x: -3, glazed: true, color: "#b5533f" }, { kind: "window", x: 3, width: 3.6 }] },
	],
	wall: [{ width: 12, finish: "brick", color: "#a5654c", openings: [{ kind: "window", x: 0, arch: true, width: 3.4, height: 4.6 }] }, { width: 12, openings: [{ kind: "window", x: -3 }, { kind: "window", x: 3, shutters: "#5a6f8c" }] }],
	plank_wall: [{}, { window: 0.42, moss: 0.6, weathering: 0.8 }],
	window_row: [{ lit: true }, { count: 2, arch: true, height: 5, frame: "#6b4a34" }, { count: 2, shutters: "#b5533f", flower_box: true }],
	roof: [{ width: 13, depth: 10 }, { width: 13, depth: 10, type: "hip", material: "slate" }, { width: 12, depth: 7, type: "lean_to", pitch: 15, material: "tile", moss: 0.7 }],
	chimney: [{}, { material: "stone", color: "#a39a8c", height: 8 }],
	post_frame: [{ width: 11 }, { width: 11, slope: 14, age: 0.8 }],
	tower: [{ height: 22, radius: 5, top_radius: 3.8, bands: 5 }, { height: 20, radius: 5, top_radius: 4.2, bands: 3, finish: "stone", color: "#b3aca0", band_color: "#a9a296", door_color: "#6b4a34" }],
	lantern_room: [{}, { color: "#3f5f6b", radius: 2.6, height: 4.6 }],
	tree: [{}, { kind: "pine", height: 20 }, { kind: "birch", height: 17, lean: 5 }, { kind: "blossom", height: 13 }, { kind: "cypress", height: 16 }, { kind: "bare", height: 15 }],
	bush: [{}, { flowers: 0.8, width: 6 }, { clipped: true, width: 8, depth: 2, height: 3 }],
	flowers: [{ width: 6, depth: 3 }, { width: 6, depth: 3, blooms: 1, color: "#d98fa6" }],
	pot_plant: [{ size: 2.2 }, { size: 2, plant: "topiary" }, { trough: 6, size: 1.6, plant: "shrub" }],
	rock: [{}, { size: 7, moss: 0.9, count: 4 }],
	pond: [{}, { width: 8, depth: 7, lilies: 2 }],
	lamp: [{}, { style: "wood_post", height: 8 }, { style: "bollard" }],
	bench: [{}, { style: "plank" }, { style: "stone", moss: 0.7 }],
	fence: [{ length: 12 }, { length: 12, style: "stone", moss: 0.6 }, { length: 12, style: "rope" }],
	railing: [{}, { style: "iron" }],
	stairs: [{}, { material: "wood", rail: "both" }],
	sign: [{}, { style: "stop", text: "Hill Road", width: 2.4, height: 8, color: "#b5493a" }],
	crate: [{}, { goods: "pumpkins", tilt: 14, size: 3 }, { goods: "greens", size: 2.8 }],
	barrel: [{}, { goods: "apples" }],
	awning: [{}, { color: "#4d6650", width: 7, depth: 3.6 }],
	stall_table: [{}, { goods: ["bread", "pumpkins"], width: 7, cloth: "#4f6f7c" }],
};

// A plain gray character: 5 studs tall, as Roblox's are.
function figure(x, y, z) {
	const flat = (name, size, at) => ({ class: "Part", name, size, cf: [x + at[0], y + at[1], z + at[2], 1, 0, 0, 0, 1, 0, 0, 0, 1], color: [104, 106, 110], material: "SmoothPlastic", shape: "Block" });
	return { class: "Model", name: "Figure", children: [flat("Leg", [0.94, 2, 0.94], [-0.5, 1, 0]), flat("Leg", [0.94, 2, 0.94], [0.5, 1, 0]), flat("Body", [2, 2, 1], [0, 3, 0]), flat("Arm", [0.94, 2, 0.94], [-1.5, 3, 0]), flat("Arm", [0.94, 2, 0.94], [1.5, 3, 0]), flat("Head", [1.15, 1.1, 1.1], [0, 4.55, 0])] };
}

export function sheet() {
	return Object.keys(KIT).flatMap((tool) =>
		(SHEET[tool] || [{}]).map((settings, i) => {
			const { model, notes } = build(tool, settings, { seed: `sheet${i}`, name: tool });
			const { min, max } = boundsOf(partsOf(model));
			const walkable = tool === "ground" || tool === "path";
			const who = walkable ? figure(1, tool === "ground" ? 0.05 : 0.3, 1) : figure(max[0] + 2.8, min[1], Math.max(0, (min[2] + max[2]) / 2));
			const root = { class: "Model", name: tool, children: [model, who] };
			return { tool, settings, parts: partsOf(model).length, notes, scene: toScene(root) };
		})
	);
}

export const sheetFaults = () =>
	Object.entries(SHEET).flatMap(([tool, list]) =>
		list.flatMap((settings, i) => faults({ name: tool, pieces: [{ id: `sheet${i}`, tool, settings, at: [0, 0, 0], turn: 0 }] }).map((f) => `${tool} ${JSON.stringify(settings)}: ${f}`))
	);
