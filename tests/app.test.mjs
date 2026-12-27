// The kit, the build loop and the server, without a browser or a key: node --test tests/app.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { BuildError, runBuild } from "../app/ai.js";
import { KIT, build } from "../app/kit/index.js";
import { sheetFaults } from "../app/kit/sheet.js";
import { flicker, floating } from "../app/inspect.js";
import { liveClient } from "../app/live.js";
import { TOOLS, applyTool, buildModel, emptyDoc, faults, readDoc } from "../app/recipe.js";
import { listExamples, recordedClient } from "../app/recorded.js";
import { createServer, findLune } from "../app/server.mjs";
import { partsOf, validate } from "../app/spec.js";

const root = path.resolve(import.meta.dirname, "..");
const blank = async (_, views) => views.map((name) => ({ name, jpeg: Buffer.from("x") }));

// Windows and macOS keep only one of two such files. Model.luau and model.luau once made every download hang there.
test("no two files differ only by upper and lower case", () => {
	const listed = spawnSync("git", ["ls-files"], { cwd: root, encoding: "utf8" });
	assert.equal(listed.status, 0, listed.stderr);
	const files = listed.stdout.trim().split("\n");
	const lower = files.map((f) => f.toLowerCase());
	assert.deepEqual(files.filter((_, i) => lower.indexOf(lower[i]) !== lower.lastIndexOf(lower[i])), []);
});

describe("kit", () => {
	for (const [tool, def] of Object.entries(KIT)) {
		test(`${tool} builds valid parts at its smallest, largest and default settings`, () => {
			const ends = (pick) => Object.fromEntries(Object.entries(def.settings).filter(([, d]) => d.type === "number").map(([k, d]) => [k, d[pick]]));
			for (const settings of [{}, ends("min"), ends("max")]) {
				const { model } = build(tool, settings, { seed: 3 });
				assert.deepEqual(validate({ class: "Model", name: "m", children: [model] }), []);
				assert.ok(model.children.length > 0);
			}
			for (const [k, d] of Object.entries(def.settings))
				for (const option of d.type === "string" ? d.options || [] : []) assert.deepEqual(validate(build(tool, { [k]: option }).model), [], `${k} ${option}`);
		});
		test(`${tool} makes the same parts from the same seed, and others from another`, () => {
			const one = (seed) => JSON.stringify(build(tool, {}, { seed }).model);
			assert.equal(one("a"), one("a"));
			assert.notEqual(one("a"), one("b"));
		});
	}
	test("nothing on the kit sheet floats", () => assert.deepEqual(sheetFaults(), []));
	test("settings out of range are pulled in and reported", () => {
		const { notes, model } = build("tree", { height: 900, kind: "palm", wings: 2 });
		assert.equal(notes.length, 3);
		assert.deepEqual(validate(model), []);
	});
	test("foliage, thatch, moss, lit windows and grass lawns use their refined shapes and Studio-safe materials", () => {
		const blossom = partsOf(build("tree", { kind: "blossom" }).model).filter((p) => p.name === "Leaves");
		assert.ok(blossom.length > 0 && blossom.every((p) => p.material === "Snow" && p.shape === "Ball"));
		const oak = partsOf(build("tree", { kind: "oak" }).model).filter((p) => p.name === "Leaves");
		assert.ok(oak.length > 0 && oak.every((p) => p.material === "Grass" && p.shape === "Ball"));
		const thatch = partsOf(build("roof", { material: "thatch", moss: 0.6 }).model);
		assert.ok(thatch.some((p) => p.name === "Eave" && p.class === "WedgePart"));
		assert.ok(thatch.some((p) => p.name === "Ridge" && p.shape === "Cylinder"));
		assert.ok(thatch.filter((p) => p.name === "Moss").every((p) => p.shape === "Ball" || p.shape === "Cylinder"));
		const litWall = partsOf(build("wall", { openings: [{ kind: "window", x: 0, lit: true }] }).model);
		const panes = litWall.filter((p) => p.name === "Pane");
		assert.ok(panes.length > 0 && panes.every((p) => p.material === "Glass" && p.transparency > 0));
		assert.ok(litWall.some((p) => p.name === "Curtain") && litWall.some((p) => p.name === "Glow" && p.material === "Neon"));
		assert.ok(partsOf(build("ground", { surface: "grass", width: 30, depth: 30 }).model).some((p) => p.name === "Tuft"));
		assert.equal(partsOf(build("ground", { surface: "paving", width: 30, depth: 30 }).model).some((p) => p.name === "Tuft"), false);
	});
});

describe("inspection", () => {
	const block = (at, size = [2, 2, 2], color = [9, 9, 9]) => ({ class: "Part", name: "b", shape: "Block", size, cf: [...at, 1, 0, 0, 0, 1, 0, 0, 0, 1], color, material: "Wood" });
	const of = (...children) => ({ class: "Model", name: "m", children });
	test("a stack stands, and a gap floats", () => {
		assert.equal(floating(of(block([0, 1, 0]), block([0, 3, 0]))).length, 0);
		assert.equal(floating(of(block([0, 1, 0]), block([0, 3.5, 0]))).length, 1);
	});
	test("two colors in one plane flicker", () => {
		assert.equal(flicker(of(block([0, 1, 0]), block([1, 1, 0], [2, 2, 2], [200, 0, 0]))).length, 1);
		assert.equal(flicker(of(block([0, 1, 0]), block([1, 1.1, 0.1], [2, 2, 2], [200, 0, 0]))).length, 0);
	});
});

describe("tools", () => {
	test("a refused call leaves the model alone", () => {
		const doc = emptyDoc();
		assert.ok(applyTool(doc, "rock", { id: "r", at: [0, 0, 0] }).ok);
		const was = JSON.stringify(doc);
		for (const [tool, input] of [["rock", { id: "r", at: [0, 0, 0] }], ["rock", { id: "q", at: [0, "up", 0] }], ["rock", { id: "q" }], ["change", { id: "nobody" }], ["castle", { id: "c", at: [0, 0, 0] }], ["rock", null]])
			assert.equal(applyTool(doc, tool, input).ok, false, tool);
		assert.equal(JSON.stringify(doc), was);
	});
	test("change keeps what it wasn't given, and leaves other pieces as they were", () => {
		const doc = emptyDoc();
		applyTool(doc, "tree", { id: "t", at: [0, 0, 0], height: 20, kind: "pine" });
		applyTool(doc, "rock", { id: "r", at: [9, 0, 0] });
		const rock = JSON.stringify(buildModel(doc).children[1]);
		applyTool(doc, "change", { id: "t", settings: { lean: 9 } });
		assert.deepEqual(doc.pieces[0].settings, { height: 20, kind: "pine", lean: 9 });
		assert.equal(JSON.stringify(buildModel(doc).children[1]), rock);
	});
	test("a recipe survives a trip through the page", () => {
		const doc = emptyDoc("Yard");
		applyTool(doc, "fence", { id: "f", at: [0, 0, 2], turn: 30, style: "rope" });
		assert.deepEqual(readDoc(JSON.parse(JSON.stringify(doc))), doc);
		assert.throws(() => readDoc({ pieces: [{ id: "x", tool: "nope", at: [0, 0, 0] }] }));
	});
	test("tool names and schemas are ones the API accepts", () => {
		assert.equal(new Set(TOOLS.map((t) => t.name)).size, TOOLS.length);
		for (const t of TOOLS) {
			assert.match(t.name, /^[a-zA-Z0-9_-]{1,64}$/);
			for (const r of t.input_schema.required) assert.ok(t.input_schema.properties[r], `${t.name}.${r}`);
		}
	});
});

describe("build loop", () => {
	const rock = ["rock", { id: "r", at: [0, 0, 0] }];
	test("looks at most twice, and only after something changed", async () => {
		let looks = 0;
		const takePictures = async (s, v) => (looks++, blank(s, v));
		const turns = [[rock], ["first"], [["change", { id: "r", settings: { size: 5 } }]], ["second"], [["change", { id: "r", settings: { size: 6 } }]], ["third"]];
		const r = await runBuild({ instruction: "a rock", client: recordedClient(turns), takePictures });
		assert.equal(looks, 2);
		assert.equal(r.said, "third");
		looks = 0;
		await runBuild({ instruction: "a rock", client: recordedClient([[rock], ["ok"], ["fine"]]), takePictures });
		assert.equal(looks, 1);
	});
	test("a cut-off reply runs nothing and asks again", async () => {
		const script = [{ content: [{ type: "tool_use", id: "a", name: "rock", input: rock[1] }], stop_reason: "max_tokens" }, { content: [{ type: "tool_use", id: "b", name: "rock", input: { id: "whole", at: [0, 0, 0] } }], stop_reason: "tool_use" }, { content: [{ type: "text", text: "done" }], stop_reason: "end_turn" }, { content: [{ type: "text", text: "done" }], stop_reason: "end_turn" }];
		const r = await runBuild({ instruction: "x", client: { next: async () => script.shift() }, takePictures: blank });
		assert.deepEqual(r.doc.pieces.map((p) => p.id), ["whole"]);
		assert.equal(r.messages[2].content[0].is_error, true);
	});
	test("history is only added to, and every call gets its answer", async () => {
		const seen = [];
		const inner = recordedClient(listExamples()[0].turns);
		const r = await runBuild({ instruction: "x", client: { next: (q) => (seen.push(JSON.stringify(q.messages).slice(0, -1)), inner.next(q)) }, takePictures: blank });
		for (let i = 1; i < seen.length; i++) assert.ok(seen[i].startsWith(seen[i - 1]));
		r.messages.forEach((m, i) => {
			const calls = m.role === "assistant" ? m.content.filter((b) => b.type === "tool_use").map((b) => b.id) : [];
			if (calls.length) assert.deepEqual(r.messages[i + 1].content.map((b) => b.tool_use_id), calls);
		});
	});
	test("a refusal and an empty build are explained", async () => {
		await assert.rejects(runBuild({ instruction: "x", client: { next: async () => ({ content: [], stop_reason: "refusal" }) }, takePictures: blank }), BuildError);
		await assert.rejects(runBuild({ instruction: "x", client: recordedClient([["I can't."]]), takePictures: blank }), /can't/);
	});
});

describe("Claude client", () => {
	const ask = { system: "s", tools: [{ name: "t", description: "d", input_schema: { type: "object" } }], messages: [] };
	const fake = (finalMessage, sent = {}) => ({ beta: { messages: { stream: (body, options) => (Object.assign(sent, { body, options }), { on: (_, fn) => fn({ type: "content_block_start", content_block: { type: "tool_use", name: "roof" } }), finalMessage }) } } });
	test("streams the default model, reports each tool, and takes another model from the environment", async () => {
		const sent = {};
		const seen = [];
		await liveClient({}, fake(async () => ({ content: [] }), sent)).next({ ...ask, onTool: (n) => seen.push(n) });
		assert.equal(sent.body.model, "claude-opus-5-6");
		assert.equal(sent.body.tools[0].eager_input_streaming, true);
		assert.equal(sent.body.tool_choice, undefined);
		assert.deepEqual(seen, ["roof"]);
		assert.equal(liveClient({ ASSET_STUDIO_MODEL: "claude-sonnet-5-6" }, fake()).model, "claude-sonnet-5-6");
	});
	test("API errors become plain words", async () => {
		const fail = (e) => liveClient({}, fake(async () => { throw e; })).next(ask);
		await assert.rejects(fail(new Anthropic.AuthenticationError(401, {}, "no", new Headers())), /API key/);
		await assert.rejects(fail(new Anthropic.APIConnectionError({ message: "down" })), /reach Claude/);
	});
});

describe("server", () => {
	let server, home;
	const lines = async (res) => (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
	const post = (url, body) => fetch(home + url, { method: "POST", body: JSON.stringify(body) });
	before(async () => {
		server = createServer({ pictures: blank, examplePause: 0, env: {} });
		await new Promise((r) => server.listen(0, "127.0.0.1", r));
		home = `http://localhost:${server.address().port}`;
	});
	after(() => server.close());

	const readBack = async (id) => {
		const res = await fetch(`${home}/api/model.rbxm?id=${id}`);
		assert.equal(res.status, 200);
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "asset-studio-test-"));
		try {
			fs.writeFileSync(path.join(dir, "m.rbxm"), Buffer.from(await res.arrayBuffer()));
			const r = spawnSync(findLune(), ["run", "lune/model", "read", path.join(dir, "m.rbxm"), path.join(dir, "m.json")], { cwd: root, encoding: "utf8" });
			assert.equal(r.status, 0, r.stderr);
			return JSON.parse(fs.readFileSync(path.join(dir, "m.json"), "utf8"));
		} finally {
			fs.rmSync(dir, { recursive: true });
		}
	};
	const same = (doc, back) => {
		const want = buildModel(doc);
		assert.equal(back.name, doc.name);
		want.pivot.forEach((v, i) => assert.ok(Math.abs(v - back.pivot[i]) < 0.01, "pivot"));
		const [a, b] = [partsOf(want), partsOf(back)];
		assert.equal(b.length, a.length);
		a.forEach((p, i) => {
			const q = b[i];
			assert.deepEqual([q.class, q.name, q.material, q.color, q.anchored, q.shape], [p.class, p.name, p.material, p.color, true, p.class === "Part" ? p.shape || "Block" : undefined]);
			for (const k of ["size", "cf"]) p[k].forEach((v, n) => assert.ok(Math.abs(v - q[k][n]) < 0.002, `${p.name} ${k}`));
			assert.equal(q.children?.length || 0, p.children?.length || 0, `${p.name} lights`);
			assert.equal(q.text?.value, p.text?.value);
		});
	};

	for (const e of listExamples())
		test(`example ${e.slug} builds without faults and downloads a .rbxm that reads back the same`, async () => {
			const steps = [await lines(await post("/api/make", { example: e.slug }))];
			for (const i of (e.refinements || []).keys()) steps.push(await lines(await post("/api/refine", { example: e.slug, step: i, doc: steps.at(-1).at(-1).doc })));
			for (const events of steps) {
				const done = events.at(-1);
				assert.equal(done.type, "done", done.message);
				assert.ok(events.some((x) => x.type === "model"));
				assert.deepEqual(faults(done.doc), []);
				same(done.doc, await readBack(done.id));
			}
		});
	test("without a key it says so, and still lists the examples", async () => {
		const state = await (await fetch(home + "/api/state")).json();
		assert.equal(state.ready, false);
		assert.ok(state.examples.length >= 5);
		const res = await post("/api/make", { prompt: "a boat" });
		assert.equal(res.status, 409);
		assert.match((await res.json()).message, /ANTHROPIC_API_KEY/);
	});
	test("files that aren't Roblox files are turned away in plain words", async () => {
		assert.equal((await fetch(home + "/api/open?name=a.txt", { method: "POST", body: "x" })).status, 415);
		const res = await fetch(home + "/api/open?name=a.rbxl", { method: "POST", body: "not a place" });
		assert.equal(res.status, 422);
		assert.match((await res.json()).message, /couldn't be read/);
	});
	test("other sites and paths outside the page are refused", async () => {
		const get = (p, headers = {}) => new Promise((ok) => http.get({ host: "127.0.0.1", port: server.address().port, path: p, headers }, (r) => (r.resume(), ok(r.statusCode))));
		assert.equal(await get("/api/state", { host: "evil.example" }), 403);
		assert.equal(await get("/web/..%2f..%2fpackage.json"), 404);
		assert.equal((await fetch(home + "/api/make", { method: "POST", headers: { origin: "http://evil.example" }, body: "{}" })).status, 403);
	});
});
