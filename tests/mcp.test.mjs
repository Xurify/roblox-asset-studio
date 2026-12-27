// The MCP server, without a browser or a key: node --test tests/mcp.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { launch } from "../app/browser.js";
import { quaternion, writeLuau } from "../app/luau.js";
import { findLune, runLune } from "../app/lune.js";
import { createMcp } from "../app/mcp.js";
import { pose } from "../app/cframe.js";
import { TOOLS, buildModel, emptyDoc, applyTool } from "../app/recipe.js";
import { listExamples } from "../app/recorded.js";
import { partsOf } from "../app/spec.js";
import { openStore } from "../app/store.js";

const root = path.resolve(import.meta.dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "asset-studio-mcp-"));
const home = path.join(tmp, "home");
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

let shoot = async (_, views) => views.map((v) => ({ name: v.name || v, jpeg: Buffer.from("x") }));
async function connect() {
	const [a, b] = InMemoryTransport.createLinkedPair();
	const client = new Client({ name: "test", version: "1" });
	await Promise.all([createMcp({ pictures: (...args) => shoot(...args), readImage: async (b) => ({ jpeg: b.toString("base64"), pixels: [[200, 40, 40]] }), env: { ASSET_STUDIO_HOME: home } }).connect(a), client.connect(b)]);
	return async (name, args = {}) => {
		const r = await client.callTool({ name, arguments: args });
		return { error: Boolean(r.isError), text: r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n"), images: r.content.filter((c) => c.type === "image") };
	};
}
const idIn = (r) => r.text.match(/^Model ([^:]+):/)[1];
const CRATE = { tool: "crate", id: "crate", at: [0, 0, 0] };

const lune = (...args) => {
	const r = spawnSync(findLune(), ["run", ...args], { cwd: root, encoding: "utf8" });
	assert.equal(r.status, 0, r.stderr);
};
const readBack = (file) => {
	const out = file + ".json";
	lune("lune/model", "read", file, out);
	return JSON.parse(fs.readFileSync(out, "utf8"));
};
// Runs a saved ModuleScript with Lune's Roblox types in place of the engine's, and reads the model it makes.
const runLuau = (code, name) => {
	const [script, file] = [path.join(tmp, `${name}.luau`), path.join(tmp, `${name}.rbxm`)];
	const names = ["Instance", "CFrame", "Color3", "Enum", "UDim2", "Vector2", "Vector3", "Font"];
	const wrapped = `local roblox = require("@lune/roblox")\nlocal ${names.join(", ")} = ${names.map((n) => `roblox.${n}`).join(", ")}\nlocal build = (function()\n${code}\nend)()\nrequire("@lune/fs").writeFile(${JSON.stringify(file)}, roblox.serializeModel({ build(nil) }))\n`;
	fs.writeFileSync(script, wrapped);
	lune(script);
	return readBack(file);
};
const same = (want, back) => {
	assert.equal(back.name, want.name);
	want.pivot.forEach((v, i) => assert.ok(Math.abs(v - back.pivot[i]) < 0.02, "pivot"));
	assert.deepEqual(back.children.map((c) => c.name), want.children.map((c) => c.name));
	const [a, b] = [partsOf(want), partsOf(back)];
	assert.equal(b.length, a.length);
	a.forEach((p, i) => {
		const r = b[i];
		assert.deepEqual([r.class, r.name, r.material, r.color, r.anchored, r.shape, r.castShadow], [p.class, p.name, p.material, p.color.map(Math.round), true, p.class === "Part" ? p.shape || "Block" : undefined, p.castShadow !== false]);
		assert.ok(Math.abs((p.transparency || 0) - r.transparency) < 0.002 && Math.abs((p.reflectance || 0) - r.reflectance) < 0.002);
		for (const k of ["size", "cf"]) p[k].forEach((v, n) => assert.ok(Math.abs(v - r[k][n]) < 0.003, `${p.name} ${k} ${v} ${r[k][n]}`));
		assert.deepEqual((r.children || []).map((l) => [l.class, l.color, Math.round(l.range), l.shadows]), (p.children || []).map((l) => [l.class, l.color.map(Math.round), Math.round(l.range), !!l.shadows]));
		assert.deepEqual(r.text, p.text && { value: p.text.value, face: p.text.face, color: p.text.color.map(Math.round) });
	});
};

describe("MCP server", () => {
	let call;
	before(async () => (call = await connect()));

	test("the guide names every piece, and gives the settings of the ones asked for", async () => {
		const guide = await call("kit_guide");
		for (const t of TOOLS.filter((t) => t.name !== "name_model")) assert.match(guide.text, new RegExp(`^- ${t.name}: `, "m"));
		assert.doesNotMatch(guide.text, /When you stop calling tools/);
		const some = await call("kit_guide", { pieces: ["roof", "spaceship"] });
		assert.match(some.text, /^roof: .*\nRequired: id, at\n\{/);
		assert.match(some.text, /spaceship: there is no such piece/);
	});

	test("build, look, save: a file is only written once the model was seen as it is now", async () => {
		const made = await call("build", { name: "Test crate", steps: [CRATE] });
		assert.equal(made.error, false, made.text);
		const model = idIn(made);
		const file = path.join(tmp, "out", "crate.rbxm");
		const early = await call("save_model", { model, file });
		assert.ok(early.error);
		assert.match(early.text, /Call look first/);
		assert.equal(fs.existsSync(file), false);
		const seen = await call("look", { model });
		assert.ok(seen.images.length >= 4);
		assert.equal(seen.images[0].mimeType, "image/jpeg");
		assert.match(seen.text, /No faults measured/);
		const saved = await call("save_model", { model, file });
		assert.equal(saved.error, false, saved.text);
		assert.equal(readBack(file).name, "Test crate");
		await call("build", { model, steps: [{ tool: "change", id: "crate", turn: 30 }] });
		assert.match((await call("save_model", { model, file, overwrite: true })).text, /Call look first/);
	});

	test("a file that is there is only replaced when asked, and odd paths are refused", async () => {
		const model = idIn(await call("build", { name: "Keep", steps: [CRATE] }));
		await call("look", { model });
		const file = path.join(tmp, "mine.rbxm");
		fs.writeFileSync(file, "mine");
		assert.match((await call("save_model", { model, file })).text, /already there/);
		assert.equal(fs.readFileSync(file, "utf8"), "mine");
		assert.equal((await call("save_model", { model, file, overwrite: true })).error, false);
		assert.notEqual(fs.readFileSync(file, "utf8"), "mine");
		assert.match((await call("save_model", { model, file: "crate.rbxm" })).text, /full path/);
		assert.match((await call("save_model", { model, file: path.join(tmp, "crate.exe") })).text, /must end in/);
	});

	test("a refused step is named and leaves the others standing", async () => {
		const r = await call("build", { name: "Mixed", steps: [CRATE, CRATE, { tool: "spaceship", id: "x", at: [0, 0, 0] }] });
		assert.equal(r.error, false);
		assert.match(r.text, /1 pieces/);
		assert.match(r.text, /2 steps were refused/);
		assert.match(r.text, /REFUSED: crate is taken/);
		const model = idIn(r);
		assert.ok((await call("build", { model, steps: [{ tool: "spaceship" }] })).error);
		assert.match((await call("open_model", { model })).text, /"id":"crate"/);
	});

	test("a change takes its settings beside it or in settings, and its place either way", async () => {
		const model = idIn(await call("build", { name: "Paint", steps: [{ tool: "ground", id: "ground", at: [0, 0, 0], width: 20 }] }));
		const piece = async (step) => {
			const r = await call("build", { model, steps: [{ tool: "change", id: "ground", ...step }] });
			assert.equal(r.error, false, r.text);
			return JSON.parse((await call("open_model", { model })).text.split("\n").slice(1).join("\n")).pieces[0];
		};
		assert.equal((await piece({ color: "#b36530", width: 12 })).settings.color, "#b36530");
		assert.equal((await piece({ settings: { color: "#661102" } })).settings.color, "#661102");
		const moved = await piece({ at: [3, 0, 0], turn: 90 });
		assert.deepEqual([moved.at, moved.turn, moved.settings], [[3, 0, 0], 90, { width: 12, color: "#661102" }]);
	});

	test("a build that changes nothing keeps the look it already had", async () => {
		const model = idIn(await call("build", { name: "Calm", steps: [CRATE] }));
		await call("look", { model });
		await call("build", { model, steps: [{ tool: "spaceship" }] });
		assert.equal((await call("save_model", { model, file: path.join(tmp, "calm.rbxm") })).error, false);
	});

	test("pictures of a model that changed meanwhile don't count as seeing it", async () => {
		const model = idIn(await call("build", { name: "Race", steps: [CRATE] }));
		const plain = shoot;
		shoot = async (...args) => {
			shoot = plain;
			await call("build", { model, steps: [{ tool: "change", id: "crate", turn: 45 }] });
			return plain(...args);
		};
		await call("look", { model });
		assert.match((await call("save_model", { model, file: path.join(tmp, "race.rbxm") })).text, /Call look first/);
	});

	test("a new model needs a name, and an unknown one is refused", async () => {
		assert.ok((await call("build", { steps: [CRATE] })).error);
		for (const name of ["look", "open_model"]) assert.match((await call(name, { model: "nope" })).text, /There is no model nope/);
		assert.match((await call("look", { model: "../../secret" })).text, /There is no model/);
	});

	test("a later session goes on with a model", async () => {
		const model = idIn(await call("build", { name: "Long story", steps: [CRATE] }));
		const later = await connect();
		assert.match((await later("open_model")).text, new RegExp(`- ${model}: Long story, 1 pieces`));
		assert.equal((await later("build", { model, steps: [{ tool: "barrel", id: "barrel", at: [6, 0, 0] }] })).error, false);
		assert.match((await call("open_model", { model })).text, /"id":"barrel"/);
	});

	test("a look can be made from a place file, and bad files are named", async () => {
		const place = path.join(tmp, "town.rbxl");
		lune("tests/make-town", place);
		const made = await call("add_game_look", { name: "Brick Bay", file: place, seconds: 0 });
		assert.equal(made.error, false, made.text);
		assert.equal(made.images.length, 2);
		assert.match(made.text, /Saved as brick-bay/);
		assert.match(made.text, /Materials, by area: /);
		assert.match(made.text, /#c82828/);
		const plain = shoot;
		shoot = async (s, views, o) => (views[0] === "overview" ? plain(s, views, o) : []);
		assert.equal((await call("add_game_look", { name: "Brick Bay", file: place, seconds: 0 })).images.length, 3, "the two before, and the one from outside");
		shoot = plain;
		assert.match((await call("add_game_look", { name: "X", file: "town.rbxl" })).text, /full path/);
		assert.match((await call("add_game_look", { name: "X", file: path.join(tmp, "no.rbxl") })).text, /There is no file/);
		assert.match((await call("add_game_look", { name: "X", file: path.join(tmp, "a.rbxm") })).text, /must be a place/);
		assert.match((await call("add_game_look", { name: "!!", file: place, seconds: 0 })).text, /letters or digits/);
		openStore(home).removeLook("brick-bay");
		const photo = path.join(tmp, "photo.png");
		fs.writeFileSync(photo, "p");
		const shown = await call("add_game_look", { name: "Brick Bay", pictures: [photo] });
		assert.equal(shown.images.length, 1);
		assert.doesNotMatch(shown.text, /Materials, by area/);
		assert.match((await call("add_game_look", { name: "X" })).text, /place file, pictures of it, or both/);
		assert.match((await call("add_game_look", { name: "X", pictures: [place] })).text, /must be .jpg or .png/);
		openStore(home).removeLook("brick-bay");
	});

	test("a game's look is shown, measured against, and a saved model joins its set with its objects", async () => {
		assert.match((await call("game_looks")).text, /No game looks are saved yet/);
		openStore(home).saveLook({ name: "Toy Town", pictures: ["/9j/abcd"], seen: [{ hex: "#ff66aa", share: 1 }], measured: null });
		assert.match((await call("game_looks")).text, /- toy-town: Toy Town/);
		const shown = await call("game_looks", { game_look: "toy-town" });
		assert.equal(shown.images.length, 1);
		assert.match(shown.text, /#ff66aa/);
		assert.match((await call("build", { name: "No", game_look: "nowhere", steps: [CRATE] })).text, /There is no game look/);
		const steps = [{ tool: "design_object", name: "cube", about: "a cube", parts: [{ at: [0, 1, 0], size_x: 2, size_y: 2, size_z: 2, color: "#003300" }] }, { tool: "place_object", id: "one", object: "cube", at: [0, 0, 0] }];
		const model = idIn(await call("build", { name: "Cube", game_look: "toy-town", steps }));
		assert.match((await call("look", { model })).text, /far from the game's colors/);
		assert.equal((await call("save_model", { model, file: path.join(tmp, "cube.luau") })).error, false);
		assert.match((await call("game_looks", { game_look: "toy-town" })).text, /- cube: a cube/);
		assert.match((await call("build", { name: "Again", game_look: "toy-town", steps: [steps[1]] })).text, /1 pieces/);
	});
});

test("over stdio it starts and answers with no API key", async () => {
	const { ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, ...env } = process.env;
	const client = new Client({ name: "test", version: "1" });
	await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(root, "bin", "mcp.mjs")], env: { ...env, ASSET_STUDIO_HOME: home } }));
	const { tools } = await client.listTools();
	assert.deepEqual(tools.map((t) => t.name).sort(), ["add_game_look", "build", "game_looks", "kit_guide", "look", "open_model", "save_model"]);
	const made = await client.callTool({ name: "build", arguments: { name: "Plain", steps: [CRATE] } });
	assert.match(made.content[0].text, /1 pieces/);
	await client.close();
});

test("a script that runs over its time is told apart from one that fails", async () => {
	const place = path.join(tmp, "slow.rbxl");
	lune("tests/make-town", place);
	await assert.rejects(runLune(["run", "lune/export", place, path.join(tmp, "s.json")], 1), (e) => e.lune && e.slow);
	await assert.rejects(runLune(["run", "lune/export", path.join(tmp, "none.rbxl"), path.join(tmp, "s.json")], 60000), (e) => e.lune && !e.slow);
});

test("nothing the MCP server loads can call Claude", () => {
	const seen = new Set();
	const follow = (file) => {
		if (seen.has(file)) return;
		seen.add(file);
		for (const [, from] of fs.readFileSync(file, "utf8").matchAll(/(?:from|import)\s*\(?"([^"]+)"/g)) {
			assert.doesNotMatch(from, /@anthropic-ai/, file);
			if (from.startsWith(".")) follow(path.resolve(path.dirname(file), from));
		}
	};
	follow(path.join(root, "bin", "mcp.mjs"));
	assert.ok(seen.size > 10);
});

describe("Luau", () => {
	for (const e of listExamples())
		test(`example ${e.slug} built by its ModuleScript is the same model`, () => {
			const doc = emptyDoc();
			for (const [tool, input] of e.turns.flat().filter(Array.isArray)) applyTool(doc, tool, structuredClone(input));
			const model = buildModel(doc);
			same(model, runLuau(writeLuau(model), e.slug));
		});
	test("every way a part can be turned survives as a quaternion", () => {
		for (const x of [0, 90, 180, -135]) for (const y of [0, 90, 180, 30]) for (const z of [0, 90, 180, -60]) {
			const cf = pose([0, 0, 0], [x, y, z]);
			const [i, j, k, w] = quaternion(cf);
			const back = [1 - 2 * (j * j + k * k), 2 * (i * j - k * w), 2 * (i * k + j * w), 2 * (i * j + k * w), 1 - 2 * (i * i + k * k), 2 * (j * k - i * w), 2 * (i * k - j * w), 2 * (j * k + i * w), 1 - 2 * (i * i + j * j)];
			back.forEach((v, n) => assert.ok(Math.abs(v - cf[3 + n]) < 1e-6, `${x} ${y} ${z}`));
		}
	});
	test("names with quotes and line breaks can't break out of the script", () => {
		const doc = emptyDoc('A "crate"\n]] end \\');
		applyTool(doc, "crate", { id: "crate", at: [0, 0, 0] });
		assert.equal(runLuau(writeLuau(buildModel(doc)), "odd").name, 'A "crate" ]] end \\');
	});
	test("a model too big for one script says so", () => {
		const part = { class: "Part", name: "P", size: [1.111, 1.111, 1.111], cf: pose([111.111, 1, 111.111], [10, 20, 30]), color: [1, 2, 3], material: "Wood" };
		assert.throws(() => writeLuau({ class: "Model", name: "Big", pivot: [0, 0, 0], children: Array(6000).fill(part) }), /Save it as \.rbxm/);
	});
});

test("without Playwright's own browser, an installed Chrome or Edge is used", async () => {
	const tried = [];
	const only = (channel) => ({ launch: async (o) => (tried.push(o.channel), o.channel === channel ? "open" : Promise.reject(new Error(`no ${o.channel || "chromium"}`))) });
	assert.equal(await launch(only("msedge")), "open");
	assert.deepEqual([...new Set(tried)], [undefined, "chrome", "msedge"]);
	await assert.rejects(launch(only("none")), /no chromium/);
});
