// The build loop: the AI calls tools, sees pictures of what it made, and corrects it.
// The client is swappable: live.js talks to Claude, recorded.js replays a transcript. The loop can't tell them apart.
import { KEEP_TOOL, areaFaults, compose, describeArea, footing, goneOf, keepOriginal, viewsOf } from "./area.js";
import { describeLook, strays } from "./look.js";
import { SYSTEM } from "./prompt.js";
import { TOOLS, applyTool, buildModel, emptyDoc, faults } from "./recipe.js";
import { boundsOf, partsOf, toScene } from "./spec.js";

const MAX_TURNS = 30;
const VIEWS = ["left", "right", "back", "front"];

export class BuildError extends Error {}

const image = (data) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } });
const picture = (p) => image(p.jpeg.toString("base64"));
const text = (t) => ({ type: "text", text: t });

// The biggest copy of each object designed here, seen close up: from across the model its mistakes don't show.
function closeUps(doc, model) {
	const best = new Map();
	for (const [i, piece] of doc.pieces.entries()) {
		if (piece.tool !== "place_object") continue;
		const { min, max } = boundsOf(partsOf(model.children[i]));
		const size = Math.hypot(...max.map((v, k) => v - min[k]));
		if (size > (best.get(piece.settings.object)?.size || 0)) best.set(piece.settings.object, { size, min, max });
	}
	const whole = boundsOf(partsOf(model));
	const all = Math.hypot(...whole.max.map((v, k) => v - whole.min[k]));
	return [...best]
		.filter(([, b]) => b.size < all * 0.6)
		.slice(0, 3)
		.map(([name, { size, min, max }]) => {
			const look = min.map((v, k) => (v + max[k]) / 2);
			return { name: `${name}, close up`, look, pos: [look[0] - size * 0.95, look[1] + size * 0.6, look[2] - size * 1.35], fov: 40, reach: size * 2 };
		});
}

// The game the model is for: its pictures, its numbers, and what was already made for it.
export function lookBlocks(look) {
	return [
		text(describeLook(look)),
		...look.pictures.flatMap((p, i) => [text(`The game, picture ${i + 1}:`), image(p)]),
		...look.set.slice(-3).flatMap((m) => [text(`Already made for this game, on a plain backdrop: ${m.name}. The new model belongs to the same set.`), image(m.jpeg)]),
	];
}

async function look(doc, takePictures, views) {
	const shots = await takePictures(toScene(buildModel(doc)), views, { width: 900, height: 680 });
	return shots.flatMap((p) => [{ type: "text", text: `Seen from the ${p.name}:` }, picture(p)]);
}

// The area in its place: as it is now, and with nothing in it.
async function areaBlocks(area, takePictures, again) {
	const { bin } = area.place;
	const size = { width: 900, height: 680, bin };
	const views = viewsOf(area);
	const now = await takePictures(compose(area, [], null, 160), again ? views.slice(0, 1) : views, size);
	const empty = again ? [] : await takePictures(compose(area, goneOf(area, {}).parts, null, 160), views.slice(-3), size);
	return [
		text(describeArea(area)),
		...now.flatMap((p) => [text(`The area as it was, ${p.name}:`), picture(p)]),
		...empty.flatMap((p) => [text(`The same with everything taken out, ${p.name}:`), picture(p)]),
	];
}

async function inPlace(area, doc, model, takePictures) {
	const { max } = boundsOf(partsOf(model));
	const views = viewsOf(area, Math.max(8, max[1]));
	const shots = await takePictures(compose(area, goneOf(area, doc).parts, model, 160), views, { width: 900, height: 680, bin: area.place.bin });
	return shots.flatMap((p) => [text(`Your work, ${p.name}:`), picture(p)]);
}

// What the AI gets to judge its work by: pictures, measured faults, and what strays from the game.
export async function review({ doc, takePictures, look: game, area }) {
	const model = buildModel(doc);
	const found = [...(area ? areaFaults(area, doc, model) : []), ...faults(doc, model, area && footing(area))];
	const off = game ? strays(game, model) : [];
	const near = closeUps(doc, model);
	return [
		...(area ? await inPlace(area, doc, model, takePictures) : []),
		...(doc.pieces.length ? await look(doc, takePictures, area ? ["left", "back", ...near] : [...VIEWS, ...near]) : []),
		...(!area && game?.measured?.light.lighting ? [text("In the game's own light:"), ...(await takePictures({ ...toScene(model), ...game.measured.light }, ["left"], { width: 900, height: 680 })).map(picture)] : []),
		text(`${partsOf(model).length} parts. ${found.length ? `Faults:\n- ${found.slice(0, 20).join("\n- ")}` : "No faults measured."}${game ? `\nAgainst the game: ${off.length ? `\n- ${off.join("\n- ")}\nKeep one of these only if it is a deliberate small accent.` : "colors and materials fit."}\nCompare with the game's pictures: would it belong there, in shape, chunkiness, detail and color?` : ""}${area ? "\nIn place: does it sit on the ground, meet what is around it, leave ways to walk through, and hold up against its neighbors in detail and scale?" : ""}`),
	];
}

// Builds a new model, or changes `doc`. `emit` gets { type: "status", text } and { type: "model", doc }.
// `look` is the game to match (look.js); `library` holds objects designed for earlier models.
// `area` is the part of an opened place the model replaces (area.js).
export async function runBuild({ instruction, doc: start, client, takePictures, emit = () => {}, rounds = 2, signal, look: game, library = {}, area }) {
	const doc = start ? structuredClone(start) : emptyDoc();
	const first = game ? lookBlocks(game) : [];
	const tools = area ? [...TOOLS, KEEP_TOOL] : TOOLS;
	if (area) {
		emit({ type: "status", text: "Looking at the area" });
		first.push(...(await areaBlocks(area, takePictures, Boolean(start))));
	}
	const saved = Object.entries(library).slice(-40);
	if (saved.length) first.push(text(`Objects you designed before, ready for place_object:\n${saved.map(([name, d]) => `- ${name}: ${d.about || "no description"} (colors: ${Object.keys(d.colors).join(", ") || "fixed"})`).join("\n")}`));
	if (start) {
		emit({ type: "status", text: "Looking at the model" });
		first.push({ type: "text", text: `The model so far:\n${JSON.stringify(start)}` }, ...(area ? await inPlace(area, doc, buildModel(doc), takePictures) : await look(doc, takePictures, VIEWS.slice(0, 2))));
	}
	first.push({ type: "text", text: start ? `Change it: ${instruction}` : area ? `Redesign the area: ${instruction}` : `Build: ${instruction}` });
	if (area) emit({ type: "status", text: "Thinking the design through" });
	const messages = [{ role: "user", content: first }];
	const usage = { input: 0, output: 0 };
	let looked = 0;
	let stale = false; // changed since the last pictures
	let said = "";
	for (let turn = 0; ; turn++) {
		if (signal?.aborted) throw new BuildError("Stopped");
		if (turn >= MAX_TURNS) break;
		const reply = await client.next({ system: SYSTEM, tools, messages, signal, onTool: (name) => emit({ type: "status", text: DOING[name] || `Adding ${name.replaceAll("_", " ")}` }) });
		for (const k of ["input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"]) usage.input += reply.usage?.[k] || 0;
		usage.output += reply.usage?.output_tokens || 0;
		if (reply.stop_reason === "refusal") throw new BuildError("The AI declined this description. Try wording it another way.");
		// The history is only ever added to: Claude's thinking blocks are valid only in the exact conversation they came from.
		messages.push({ role: "assistant", content: reply.content });
		const calls = reply.content.filter((b) => b.type === "tool_use");
		const words = reply.content.filter((b) => b.type === "text").map((b) => b.text).join(" ").trim();
		if (words) said = words;
		if (calls.length) {
			// Only a finished tool_use turn is safe to run; a cut-off one can hold half a call.
			const whole = reply.stop_reason === "tool_use";
			const results = calls.map((c) => {
				const r = whole ? (area && c.name === KEEP_TOOL.name ? keepOriginal(area, doc, c.input) : applyTool(doc, c.name, c.input, library)) : { ok: false, text: "The reply was cut off, so nothing ran. Send fewer calls at once." };
				return { type: "tool_result", tool_use_id: c.id, content: r.text, ...(!r.ok && { is_error: true }) };
			});
			messages.push({ role: "user", content: results });
			if (whole) {
				stale = true;
				emit({ type: "model", doc: structuredClone(doc) });
			}
			continue;
		}
		if (reply.stop_reason === "max_tokens") throw new BuildError("The answer grew too long. Try a smaller model.");
		if (!stale || looked >= rounds) break;
		looked++;
		stale = false;
		emit({ type: "status", text: "Checking it from all sides" });
		const seen = await review({ doc, takePictures, look: game, area });
		seen.at(-1).text += `\nThis is look ${looked} of ${rounds}. Fix what is wrong, or finish.`;
		messages.push({ role: "user", content: seen });
	}
	// In an area, taking things out is a design too, as long as it was meant.
	if (!doc.pieces.length && !doc.keep) throw new BuildError(said || "Nothing was built. Try describing one thing, such as a market stall.");
	return { doc, said, looked, usage, messages };
}

const DOING = {
	keep_original: "Choosing what stays",
	name_model: "Planning",
	change: "Adjusting",
	remove: "Taking something out",
	part: "Adding a detail",
	design_object: "Designing an object",
	place_object: "Placing an object",
	room: "Raising the walls",
	wall: "Raising a wall",
	roof: "Laying the roof",
	ground: "Laying the ground",
	post_frame: "Setting the posts",
	flowers: "Planting flowers",
	tree: "Planting a tree",
	bush: "Planting a bush",
	stairs: "Cutting the steps",
	stall_table: "Setting out the counter",
	window_row: "Fitting the windows",
};
