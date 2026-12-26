// The build loop: the AI calls tools, sees pictures of what it made, and corrects it.
// The client is swappable: live.js talks to Claude, recorded.js replays a transcript. The loop can't tell them apart.
import { SYSTEM } from "./prompt.js";
import { TOOLS, applyTool, buildModel, emptyDoc, faults } from "./recipe.js";
import { partsOf, toScene } from "./spec.js";

const MAX_TURNS = 30;
const VIEWS = ["left", "right", "back", "front"];

export class BuildError extends Error {}

const picture = (p) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: p.jpeg.toString("base64") } });

async function look(doc, takePictures, views) {
	const shots = await takePictures(toScene(buildModel(doc)), views, { width: 900, height: 680 });
	return shots.flatMap((p) => [{ type: "text", text: `Seen from the ${p.name}:` }, picture(p)]);
}

// Builds a new model, or changes `doc`. `emit` gets { type: "status", text } and { type: "model", doc }.
export async function runBuild({ instruction, doc: start, client, takePictures, emit = () => {}, rounds = 2, signal }) {
	const doc = start ? structuredClone(start) : emptyDoc();
	const first = [];
	if (start) {
		emit({ type: "status", text: "Looking at the model" });
		first.push({ type: "text", text: `The model so far:\n${JSON.stringify(start)}` }, ...(await look(doc, takePictures, VIEWS.slice(0, 2))));
	}
	first.push({ type: "text", text: start ? `Change it: ${instruction}` : `Build: ${instruction}` });
	const messages = [{ role: "user", content: first }];
	const usage = { input: 0, output: 0 };
	let looked = 0;
	let stale = false; // changed since the last pictures
	let said = "";
	for (let turn = 0; ; turn++) {
		if (signal?.aborted) throw new BuildError("Stopped");
		if (turn >= MAX_TURNS) break;
		const reply = await client.next({ system: SYSTEM, tools: TOOLS, messages, signal, onTool: (name) => emit({ type: "status", text: DOING[name] || `Adding ${name.replaceAll("_", " ")}` }) });
		usage.input += reply.usage?.input_tokens || 0;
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
				const r = whole ? applyTool(doc, c.name, c.input) : { ok: false, text: "The reply was cut off, so nothing ran. Send fewer calls at once." };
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
		const model = buildModel(doc);
		const found = faults(doc, model);
		messages.push({
			role: "user",
			content: [
				...(await look(doc, takePictures, VIEWS)),
				{ type: "text", text: `${partsOf(model).length} parts. ${found.length ? `Faults:\n- ${found.slice(0, 20).join("\n- ")}` : "No faults measured."}\nThis is look ${looked} of ${rounds}. Fix what is wrong, or finish.` },
			],
		});
	}
	if (!doc.pieces.length) throw new BuildError(said || "Nothing was built. Try describing one thing, such as a market stall.");
	return { doc, said, looked, usage, messages };
}

const DOING = {
	name_model: "Planning",
	change: "Adjusting",
	remove: "Taking something out",
	part: "Adding a detail",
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
