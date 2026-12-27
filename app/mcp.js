// The studio as an MCP server: the AI app that is connected does the thinking, on whatever plan its owner already has.
// Nothing here may call an AI itself. That is what lets it work without an API key.
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { lookBlocks, review } from "./ai.js";
import { writeLuau } from "./luau.js";
import { measure, palette } from "./look.js";
import { readPlace, writeRbxm } from "./lune.js";
import { CRAFT, WORKING_MCP } from "./prompt.js";
import { TOOLS, applyTool, buildModel, emptyDoc, readDoc } from "./recipe.js";
import { readPicture, takePictures } from "./render.js";
import { partsOf, toScene, validate } from "./spec.js";
import { MOST_PICTURES, homeOf, openStore } from "./store.js";

const PIECES = TOOLS.filter((t) => t.name !== "name_model"); // build takes the name itself
const SHARED = ["id", "at", "turn"];

const say = (text, isError = false) => ({ content: [{ type: "text", text }], ...(isError && { isError }) });
// Pictures and words as the app sends them to Claude, in MCP's shape.
const toMcp = (blocks) => blocks.map((b) => (b.type === "image" ? { type: "image", data: b.source.data, mimeType: b.source.media_type } : b));

function settingsOf(name) {
	const tool = PIECES.find((t) => t.name === name);
	if (!tool) return `${name}: there is no such piece. Pieces: ${PIECES.map((t) => t.name).join(", ")}`;
	const { properties, required = [] } = tool.input_schema;
	const own = Object.fromEntries(Object.entries(properties).filter(([k]) => name === "change" || !SHARED.includes(k)));
	return `${name}: ${tool.description}\nRequired: ${required.join(", ")}\n${JSON.stringify(own)}`;
}

// Every other step has its settings beside it, so a change may too. Left there, they'd be dropped without a word.
const gathered = ({ id, at, turn, settings, ...beside }) => ({ id, at, turn, settings: { ...beside, ...settings } });

export function createMcp({ pictures = takePictures, readImage = readPicture, env = process.env } = {}) {
	const store = openStore(homeOf(env));
	const server = new McpServer(
		{ name: "roblox-asset-studio", version: "0.2.2" },
		{ instructions: "Builds Roblox models out of ordinary parts. Call kit_guide first, then build, look at the pictures, fix what is wrong, and save_model." },
	);
	const draftOf = (id) => {
		const draft = store.draft(id);
		if (!draft) throw new Error(`There is no model ${id}. open_model without an id lists them.`);
		return { ...draft, doc: readDoc(draft.doc) };
	};
	const lookOf = (id) => {
		const found = store.look(id);
		if (!found) throw new Error(`There is no game look ${id}. game_looks lists them.`);
		return found;
	};
	const partsIn = (doc) => (doc.pieces.length ? partsOf(buildModel(doc)).length : 0);

	server.registerTool(
		"kit_guide",
		{
			description: "Read this before the first build. Without pieces: how to build well, and every piece there is. With pieces: the settings each one takes.",
			inputSchema: { pieces: z.array(z.string()).max(40).optional().describe("names of pieces, such as roof and tree") },
			annotations: { readOnlyHint: true },
		},
		({ pieces }) => {
			if (pieces?.length) return say(pieces.map(settingsOf).join("\n\n"));
			return say(`${CRAFT}\n\n${WORKING_MCP}\n\nPieces\n${PIECES.map((t) => `- ${t.name}: ${t.description}`).join("\n")}`);
		},
	);

	server.registerTool(
		"build",
		{
			description: "Start a model or change one. Runs the steps in order and tells you the space each piece takes. A refused step changes nothing; the others still count.",
			inputSchema: {
				model: z.string().optional().describe("id of the model to change; leave out to start a new one"),
				name: z.string().optional().describe("short plain name of the model; needed for a new one"),
				game_look: z.string().optional().describe("id from game_looks of the game it must match"),
				steps: z.array(z.looseObject({ tool: z.string() })).max(200).describe('what to do, such as {"tool": "roof", "id": "roof", "at": [0, 10, 0], "width": 20}. tool is a piece from kit_guide; its settings go beside it'),
			},
		},
		({ model: id, name, game_look, steps }) => {
			if (!id && !name?.trim()) throw new Error("Give a new model a name.");
			const draft = id ? draftOf(id) : { doc: emptyDoc(), look: null };
			if (game_look) draft.look = lookOf(game_look).id;
			const { doc } = draft;
			const before = JSON.stringify([doc, draft.look]);
			const library = store.objects(draft.look);
			const results = [...(name ? [{ tool: "name_model", name }] : []), ...steps].map(({ tool, ...input }) => applyTool(doc, tool, tool === "change" ? gathered(input) : input, library));
			const changed = JSON.stringify([doc, draft.look]) !== before;
			const at = id || store.newDraftId(doc.name, randomBytes(2).toString("hex"));
			if (changed) store.saveDraft(at, { ...draft, doc, looked: false });
			const refused = results.filter((r) => !r.ok).length;
			const lines = results.map((r) => (r.ok ? r.text : `REFUSED: ${r.text}`));
			return say(`Model ${at}: ${doc.pieces.length} pieces, ${partsIn(doc)} parts.${refused ? ` ${refused} steps were refused.` : ""}\n${lines.join("\n")}\nWhen the pieces are in, call look.`, refused > 0 && refused === steps.length);
		},
	);

	server.registerTool(
		"look",
		{
			description: "Pictures of a model from every side, close-ups of objects you designed, and a list of floating or flickering parts and of what doesn't fit the game's look. Needed before save_model.",
			inputSchema: { model: z.string() },
		},
		async ({ model: id }) => {
			const draft = draftOf(id);
			if (!draft.doc.pieces.length) throw new Error("Nothing is built yet.");
			const seen = await review({ doc: draft.doc, takePictures: pictures, look: draft.look ? store.look(draft.look) : undefined });
			// The model may have changed while the pictures were taken; then they don't count.
			const now = store.draft(id);
			if (now && JSON.stringify(now.doc) === JSON.stringify(draft.doc)) store.saveDraft(id, { ...now, looked: true });
			return { content: toMcp([...seen, { type: "text", text: "Fix what is wrong with build and look again, or save_model. Two looks are usually enough." }]) };
		},
	);

	server.registerTool(
		"save_model",
		{
			description: "Write a finished model to a file: .rbxm to drag into Studio or sync with Rojo, or .luau for a ModuleScript that builds the same parts from code.",
			inputSchema: {
				model: z.string(),
				file: z.string().describe("full path, ending in .rbxm or .luau"),
				overwrite: z.boolean().optional().describe("replace a file that is already there"),
			},
		},
		async ({ model: id, file, overwrite = false }) => {
			const kind = path.extname(file).toLowerCase();
			if (![".rbxm", ".luau"].includes(kind)) throw new Error("The file must end in .rbxm or .luau.");
			if (!path.isAbsolute(file)) throw new Error("Give the full path of the file.");
			if (!overwrite && fs.existsSync(file)) throw new Error(`${file} is already there. Pick another name, or pass overwrite if it may be replaced.`);
			const draft = draftOf(id);
			if (!draft.doc.pieces.length) throw new Error("Nothing is built yet.");
			if (!draft.looked) throw new Error("It changed since you last saw it. Call look first.");
			const model = buildModel(draft.doc);
			const wrong = validate(model);
			if (wrong.length) throw new Error(wrong.slice(0, 3).join("; "));
			const data = kind === ".rbxm" ? await writeRbxm(model) : writeLuau(model);
			fs.mkdirSync(path.dirname(file), { recursive: true });
			fs.writeFileSync(file, data, { flag: overwrite ? "w" : "wx" });
			// Saving is what says it is good enough to follow, as downloading is in the app.
			if (draft.look || draft.doc.designs) {
				const [shot] = await pictures(toScene(model), ["left"], { width: 720, height: 540 });
				store.accept(draft.look, { name: draft.doc.name, jpeg: shot.jpeg.toString("base64"), designs: draft.doc.designs });
			}
			return say(`Saved ${file}: ${partsOf(model).length} parts.`);
		},
	);

	server.registerTool(
		"open_model",
		{
			description: "Go on with an earlier model. Without an id: the models there are, newest first. With one: its pieces and their settings, to change with build.",
			inputSchema: { model: z.string().optional() },
			annotations: { readOnlyHint: true },
		},
		({ model: id }) => {
			if (id) {
				const { doc, look } = draftOf(id);
				return say(`Model ${id}${look ? `, for the game look ${look}` : ""}:\n${JSON.stringify(doc)}`);
			}
			const all = store.drafts();
			return say(all.length ? all.slice(0, 50).map((d) => `- ${d.id}: ${d.name}, ${d.pieces} pieces, ${d.changed.slice(0, 10)}`).join("\n") : "No models yet.");
		},
	);

	server.registerTool(
		"game_looks",
		{
			description: "The games a model can be made to match. With an id: that game's pictures, colors, materials and earlier models. See it before building for that game.",
			inputSchema: { game_look: z.string().optional() },
			annotations: { readOnlyHint: true },
		},
		({ game_look: id }) => {
			if (id) {
				const saved = Object.entries(store.objects(id)).map(([name, d]) => `- ${name}: ${d.about || "no description"}`);
				return { content: toMcp([...lookBlocks(lookOf(id)), ...(saved.length ? [{ type: "text", text: `Objects designed for it before, ready for place_object:\n${saved.join("\n")}` }] : [])]) };
			}
			const all = store.looks();
			return say(all.length ? all.map((l) => `- ${l.id}: ${l.name}`).join("\n") : "No game looks are saved yet. Add one from the game's place file with add_game_look.");
		},
	);

	server.registerTool(
		"add_game_look",
		{
			description: "Save the look of a game, so models can be made to match it. From its built place file, it takes pictures and measures colors, materials and shapes; a game that builds its world in code has its scripts run first, in a stand-in for Roblox on this computer, so only use files you trust. From pictures of the game, it reads the colors. Both together are best. Doing it again brings the look up to date.",
			inputSchema: {
				name: z.string().describe("the game's name"),
				file: z.string().optional().describe("full path of its .rbxl"),
				seconds: z.number().min(0).max(30).optional().describe("how long its scripts run before the pictures; 0 for a place that is saved whole, default 20"),
				pictures: z.array(z.string()).max(MOST_PICTURES).optional().describe("full paths of pictures of its world, .jpg or .png, used instead of taking new ones"),
			},
		},
		async ({ name, file, seconds = 20, pictures: given = [] }) => {
			if (!file && !given.length) throw new Error("Give the game's place file, pictures of it, or both.");
			const check = (f, kinds, wrong) => {
				if (!kinds.includes(path.extname(f).toLowerCase())) throw new Error(wrong);
				if (!path.isAbsolute(f)) throw new Error("Give the full path of the file.");
				if (!fs.existsSync(f)) throw new Error(`There is no file ${f}.`);
			};
			if (file) check(file, [".rbxl", ".rbxlx"], "The file must be a place: .rbxl or .rbxlx.");
			for (const f of given) check(f, [".jpg", ".jpeg", ".png"], "Pictures must be .jpg or .png.");
			let bytes = given.map((f) => fs.readFileSync(f));
			let measured = null;
			if (file) {
				const { scene, bin } = await readPlace(fs.readFileSync(file), path.extname(file).toLowerCase(), seconds).catch((e) => {
					throw e.slow ? new Error("This game is too big to run here. Give pictures of it instead.") : e;
				});
				if (!Object.keys(scene.parts || {}).length) throw new Error("Nothing was built in this place. Try more seconds.");
				measured = measure(scene);
				if (!bytes.length) {
					const size = { width: 1000, height: 640, bin };
					// What a player sees. From outside, a game set in rooms is only roofs, so that view is the last resort.
					let shots = await pictures(scene, ["player", "game"], size);
					if (!shots.length) shots = await pictures(scene, ["overview"], size);
					bytes = shots.map((s) => s.jpeg);
				}
			}
			const read = await Promise.all(bytes.map((b) => readImage(b)));
			const seen = palette(read.flatMap((p) => p.pixels).map((c) => [c, 1]));
			const saved = store.saveLook({ name: name.trim().slice(0, 60), pictures: read.map((p) => p.jpeg), seen, measured });
			if (!saved) throw new Error("Give the game a name with letters or digits.");
			return { content: toMcp([...lookBlocks(saved), { type: "text", text: `Saved as ${saved.id}. If the pictures show a menu or an empty world, try other seconds or give better pictures.` }]) };
		},
	);
	return server;
}
