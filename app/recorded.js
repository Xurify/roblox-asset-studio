// Replays a hand-written transcript as if Claude had answered, so the whole flow runs without a key.
// examples/<slug>.json: { title, prompt, turns: [[block, ...], ...], refinements: [{ prompt, turns }] }
// A block is a string (words) or [tool, input].
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./render.js";

const DIR = path.join(ROOT, "examples");

export function listExamples() {
	return fs
		.readdirSync(DIR)
		.filter((f) => f.endsWith(".json"))
		.sort()
		.map((f) => ({ slug: f.slice(0, -5), ...JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")) }));
}

export function recordedClient(turns, { pause = 0 } = {}) {
	let at = 0;
	return {
		model: "recorded",
		async next({ onTool, signal }) {
			const blocks = turns[at++];
			if (!blocks) throw new Error("the transcript ended before the build did");
			const content = [];
			for (const [i, b] of blocks.entries()) {
				if (typeof b === "string") content.push({ type: "text", text: b });
				else {
					onTool?.(b[0]);
					content.push({ type: "tool_use", id: `toolu_recorded_${at}_${i}`, name: b[0], input: structuredClone(b[1]) });
					if (pause && !signal?.aborted) await new Promise((r) => setTimeout(r, pause));
				}
			}
			return { content, stop_reason: content.some((c) => c.type === "tool_use") ? "tool_use" : "end_turn", usage: {} };
		},
		get left() {
			return turns.length - at;
		},
	};
}
