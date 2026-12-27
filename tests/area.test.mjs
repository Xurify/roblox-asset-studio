// Redesigning one area of a place, from marking to the saved copy: node --test tests/area.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { areaFaults, compose, describeArea, footing, goneOf, goneThings, keepOriginal, moved, openArea, viewsOf } from "../app/area.js";
import { buildModel, emptyDoc, faults, applyTool } from "../app/recipe.js";
import { findLune } from "../app/lune.js";
import { createServer } from "../app/server.mjs";
import { nameThings, partsIn, survey, thingAt, thingsOf } from "../web/things.js";

const root = path.resolve(import.meta.dirname, "..");
const BOX = [-16, -20, 16, 10];
const GROUND = 5;
let tmp, server, home, file, opened, scene;
const seen = [];
const pictures = async (s, views) => {
	seen.push({ s, views });
	return views.map((v) => ({ name: v.name || v, jpeg: Buffer.from("x") }));
};
// Says what the test tells it to, and keeps what it was sent.
const script = { turns: [], asked: [] };
const client = {
	next: async (q) => {
		script.asked.push(structuredClone({ tools: q.tools.map((t) => t.name), messages: q.messages }));
		const calls = script.turns.shift() || [];
		return { stop_reason: calls.length ? "tool_use" : "end_turn", content: calls.length ? calls.map(([name, input], i) => ({ type: "tool_use", id: `c${script.asked.length}-${i}`, name, input })) : [{ type: "text", text: "A small market." }] };
	},
};
const post = (at, body) => fetch(home + at, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const lines = async (res) => (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
const openFile = async (bytes, name = "town.rbxl") => (await fetch(`${home}/api/open?name=${name}`, { method: "POST", body: bytes })).json();
const marked = (s) => ({ parts: partsIn(s, BOX), box: BOX, ground: GROUND, heights: [[0, 0, GROUND]], view: { pos: [0, 40, -80], look: [0, 5, 0], fov: 50 } });
const areaIn = (input = {}) => {
	const place = { scene, bin: null, models: [], gone: [] };
	return openArea(place, { ...marked(survey(scene)), ...input });
};
const textOf = (messages) => messages.flatMap((m) => m.content).filter((b) => b.type === "text").map((b) => b.text).join("\n");

before(async () => {
	tmp = fs.mkdtempSync(path.join(os.tmpdir(), "area-test-"));
	const place = path.join(tmp, "town.rbxl");
	const made = spawnSync(findLune(), ["run", "tests/make-town", place], { cwd: root, encoding: "utf8" });
	assert.equal(made.status, 0, made.stderr);
	file = fs.readFileSync(place);
	server = createServer({ client, pictures, env: { ASSET_STUDIO_HOME: path.join(tmp, "home") } });
	await new Promise((r) => server.listen(0, "127.0.0.1", r));
	home = `http://localhost:${server.address().port}`;
	opened = await openFile(file);
	scene = opened.scene;
});
after(() => {
	server?.close();
	fs.rmSync(tmp, { recursive: true, force: true });
});

describe("what stands in an area", () => {
	test("things go whole, and the ground, the road and the neighbors stay out", () => {
		const s = survey(scene);
		const things = thingsOf(s, partsIn(s, BOX));
		assert.deepEqual(things.map((t) => [t.name, t.parts.length, t.live]).sort(), [["Kiosk", 1, true], ["Lamp 2", 1, false], ["Lamp", 1, false], ["Shop", 3, false]]);
		assert.equal(things.find((t) => t.name === "Shop").path, "Workspace.Town.Shop");
	});
	test("a box over a corner of a house leaves the house", () => {
		const s = survey(scene);
		assert.deepEqual(partsIn(s, [-10, -8, -5, 0]), []);
	});
	test("a thing that sticks out a little is in, loose or not; one that is mostly outside is not", () => {
		const s = survey(scene);
		const names = (box) => [...new Set(partsIn(s, box).map((i) => s.parts[i].n))].sort();
		// The shop is 20 by 16 round 0, 0. The road is far longer than any of these boxes.
		assert.deepEqual(names([-8, -6, 8, 10]), ["Door", "Roof", "Walls"]);
		assert.deepEqual(names([2, -8, 30, 8]), []);
		const loose = survey({ parts: [{ n: "Cottage", s: [27, 25, 28], cf: [0, 12, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1] }] });
		assert.deepEqual([partsIn(loose, [-10, -30, 40, 30]).length, partsIn(loose, [6, -30, 60, 30]).length], [1, 0]);
	});
	test("one part picks its whole model, a loose part only itself", () => {
		const s = survey(scene);
		const at = (n) => s.parts.findIndex((p) => p.n === n);
		assert.equal(thingAt(s, at("Roof")).length, 3);
		assert.deepEqual(thingAt(s, at("Lamp")), [at("Lamp")]);
	});
	test("a wide model full of models is a map, not a thing", () => {
		const s = survey({ parts: [0, 1, 2, 3].map((k) => ({ n: "Wall", s: [10, 10, 10], cf: [k * 40, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], u: k + 1 })), tree: [{ n: "Map", c: "Model" }, ...[0, 1, 2, 3].map((k) => ({ n: `House${k}`, c: "Model", u: 0 }))] });
		assert.deepEqual(thingsOf(s, [0, 1, 2, 3]).map((t) => t.name), ["House0", "House1", "House2", "House3"]);
	});
	test("things are named shortly", () => {
		const t = (label, node = 1) => ({ label, node, parts: [1] });
		assert.equal(nameThings([]), "");
		assert.equal(nameThings([t("A")]), "A");
		assert.equal(nameThings([t("A"), t("A"), t("B")]), "A ×2 and B");
		assert.equal(nameThings(["A", "B", "C", "D", "E", "F"].map((n) => t(n))), "A, B, C, D and 2 more");
	});
});

describe("the area's own space", () => {
	test("-Z faces the camera, whichever side it is on, and sizes turn with it", () => {
		for (const [pos, size] of [[[0, 40, -80], [32, 30]], [[0, 40, 80], [32, 30]], [[80, 40, 0], [30, 32]], [[-80, 40, 0], [30, 32]]]) {
			const a = areaIn({ view: { pos, look: [0, 5, 0], fov: 50 } });
			assert.deepEqual(a.size, size);
			const front = moved({ class: "Model", name: "m", children: [{ class: "Part", size: [1, 1, 1], cf: [0, 0, -10, 1, 0, 0, 0, 1, 0, 0, 0, 1] }] }, a.frame).children[0].cf;
			const toward = [front[0] - a.middle[0], front[2] - a.middle[2]];
			assert.ok(toward[0] * pos[0] + toward[1] * pos[2] > 0, `front faces ${pos}`);
			assert.equal(front[1], GROUND);
		}
	});
	test("what the AI reads names the size, what goes, what stays and the neighbors", () => {
		const t = describeArea(areaIn());
		assert.match(t, /x -16 to 16, z -15 to 15/);
		assert.match(t, /will be gone[^]*Shop: 3 parts[^]*These stay, because[^]*Kiosk: 1 part[^]*Around the area[^]*House/);
	});
	test("bad areas are refused in plain words", () => {
		assert.throws(() => areaIn({ box: [0, 0, 1, 1] }), /too small/);
		assert.throws(() => areaIn({ box: [0, 0, 500, 10] }), /too big/);
		assert.throws(() => areaIn({ box: "x" }), /Mark an area/);
	});
	test("views look from the area's own front, back and top", () => {
		const [front, back, top] = viewsOf(areaIn({ view: { pos: [0, 40, 80], look: [0, 5, 0], fov: 50 } })).slice(1);
		assert.ok(front.ways.every((w) => w[2] > 0) && back.ways.every((w) => w[2] < 0) && top.ways[0][1] > 0.99);
	});
});

describe("what goes and what stays", () => {
	test("scripted things stay unless told otherwise; kept things stay", () => {
		assert.deepEqual(goneThings(areaIn(), {}).map((t) => t.name).sort(), ["Lamp", "Lamp 2", "Shop"]);
		assert.deepEqual(goneThings(areaIn({ all: true }), {}).map((t) => t.name).sort(), ["Kiosk", "Lamp", "Lamp 2", "Shop"]);
		assert.deepEqual(goneThings(areaIn(), { keep: ["Lamp", "Lamp 2"] }).map((t) => t.name), ["Shop"]);
	});
	test("an unseen wall goes, an unseen trigger stays", () => {
		const { numbers } = goneOf(areaIn(), {});
		const hidden = (n) => scene.hidden.find((h) => h.n === n).i;
		assert.ok(numbers.includes(hidden("Wall")));
		assert.ok(!numbers.includes(hidden("Zone")));
	});
	test("keep_original checks its names", () => {
		const doc = emptyDoc();
		assert.equal(keepOriginal(areaIn(), doc, { names: ["Castle"] }).ok, false);
		assert.equal(doc.keep, undefined);
		assert.equal(keepOriginal(areaIn(), doc, { names: ["Lamp"] }).ok, true);
		assert.deepEqual(doc.keep, ["Lamp"]);
	});
	test("reaching out of the area and standing in a kept thing are faults; standing on the ground is not", () => {
		const a = areaIn();
		const doc = emptyDoc();
		applyTool(doc, "part", { id: "far", at: [18, 1, 0], size_x: 2, size_y: 2, size_z: 2 });
		applyTool(doc, "part", { id: "fine", at: [0, 1, 0], size_x: 2, size_y: 2, size_z: 2 });
		// The kiosk stands at world 8, -14. Seen from the -Z side the area is not turned, so that is 8, -9 in its own space.
		applyTool(doc, "part", { id: "clash", at: [8, 1, -9], size_x: 2, size_y: 2, size_z: 2 });
		const found = areaFaults(a, doc, buildModel(doc));
		assert.equal(found.length, 2, found.join("\n"));
		assert.match(found[0], /far: reaches out of the area by 3 at the right/);
		assert.match(found[1], /clash: stands in Kiosk/);
		assert.deepEqual(faults(doc, buildModel(doc), 0), []);
	});
	test("a rug's height off the ground is standing, a step's is floating", () => {
		const at = (y) => {
			const doc = emptyDoc();
			applyTool(doc, "part", { id: "box", at: [0, 1 + y, 0], size_x: 2, size_y: 2, size_z: 2 });
			return faults(doc, buildModel(doc), footing(areaIn())).length;
		};
		assert.deepEqual([at(0.15), at(0.6)], [0, 1]);
	});
	test("covering thin trim on a wall is not standing in it", () => {
		const a = areaIn();
		const doc = { ...emptyDoc(), keep: ["Lamp"] }; // 0.6 thick
		const lamp = a.things.find((t) => t.name === "Lamp").box;
		applyTool(doc, "part", { id: "post", at: [(lamp.min[0] + lamp.max[0]) / 2 - a.middle[0], 2, (lamp.min[2] + lamp.max[2]) / 2 - a.middle[2]], size_x: 2, size_y: 4, size_z: 2 });
		assert.deepEqual(areaFaults(a, doc, buildModel(doc)), []);
	});
	test("a picture holds the place without what went, with what came", () => {
		const a = areaIn();
		const doc = emptyDoc();
		applyTool(doc, "part", { id: "new", at: [0, 1, 0] });
		const s = compose(a, goneOf(a, doc).parts, buildModel(doc));
		const names = s.parts.map((p) => p.n);
		assert.ok(names.includes("new") && names.includes("Kiosk") === false && names.includes("Box") && !names.includes("Lamp"));
		assert.equal(names.filter((n) => n === "Roof").length, 2);
	});
});

describe("from asking to the saved copy", () => {
	beforeEach(async () => {
		opened = await openFile(file); // only the last few places are held
	});
	const ask = async (place, scn, turns, extra = {}) => {
		script.turns = turns;
		script.asked = [];
		const res = await post("/api/area", { place, ...marked(survey(scn)), ...extra });
		assert.equal(res.status, 200, await res.clone().text());
		const { id } = await res.json();
		return { area: id, done: (await lines(await post("/api/make", { prompt: "a small market", area: id }))).at(-1) };
	};
	const crate = (id, at) => ["part", { id, at, size_x: 3, size_y: 3, size_z: 3 }];
	const namesIn = (s) => Object.values(s.parts).map((p) => p.n);

	test("builds in the area, changes it, and saves a copy with only the area changed", async () => {
		const { area, done } = await ask(opened.id, scene, [[["name_model", { name: "Market" }], ["keep_original", { names: ["Lamp", "Lamp 2"] }], crate("crate", [2, 1.5, -5])]]);
		assert.equal(done.type, "done", done.message);
		assert.ok(script.asked[0].tools.includes("keep_original"));
		assert.match(textOf(script.asked[0].messages), /You are redesigning one area[^]*Redesign the area: a small market/);
		assert.equal(done.layer.hide.length, 3);
		assert.deepEqual(done.layer.parts[0].cf.slice(0, 3), [2, 6.5, -10]);
		assert.deepEqual(done.area.coded, []);

		script.turns = [[["remove", { ids: ["crate"] }], crate("barrel", [0, 1.5, 0])]];
		const next = (await lines(await post("/api/refine", { prompt: "a barrel", area, doc: done.doc }))).at(-1);
		assert.equal(next.type, "done", next.message);
		assert.deepEqual(next.doc.keep, ["Lamp", "Lamp 2"], "what was kept stays kept");

		const saved = await fetch(`${home}/api/place?id=${next.id}`);
		assert.match(saved.headers.get("content-disposition"), /town redesigned\.rbxl/);
		const again = await openFile(Buffer.from(await saved.arrayBuffer()));
		const names = namesIn(again.scene);
		assert.deepEqual([names.filter((n) => n === "Roof").length, names.filter((n) => n === "Lamp").length], [2, 2]);
		assert.ok(names.includes("barrel") && names.includes("Ground") && names.includes("Box"));
		assert.equal(again.scripts, 1);
		assert.ok(!Object.values(again.scene.hidden).some((h) => h.n === "Wall"));
		const barrel = Object.values(again.scene.parts).find((p) => p.n === "barrel");
		assert.deepEqual(barrel.cf.slice(0, 3), [0, 6.5, -5]);

		const model = await openFile(Buffer.from(await (await fetch(`${home}/api/model.rbxm?id=${next.id}`)).arrayBuffer()), "m.rbxm");
		assert.deepEqual(Object.values(model.scene.parts)[0].cf.slice(0, 3), [0, 6.5, -5], "the model lands where it stood");
	});

	test("a second area goes on from the first, and can take the first one's work out again", async () => {
		const one = await ask(opened.id, scene, [[crate("crate", [2, 1.5, -5]), crate("chest", [-6, 1.5, 5])]]);
		const settled = await (await post("/api/settle", { id: one.done.id })).json();
		assert.ok(namesIn(settled.scene).includes("crate") && !namesIn(settled.scene).includes("Lamp"));
		assert.equal(settled.parts, namesIn(settled.scene).length);
		// Only the half with the crate.
		const half = { box: [-3, -20, 16, -2], parts: undefined };
		half.parts = partsIn(survey(settled.scene), half.box);
		const two = await ask(settled.id, settled.scene, [[crate("bench", [0, 1.5, 0])]], half);
		assert.equal(two.done.type, "done", two.done.message);
		const again = await openFile(Buffer.from(await (await fetch(`${home}/api/place?id=${two.done.id}`)).arrayBuffer()));
		const names = namesIn(again.scene);
		assert.ok(names.includes("chest") && names.includes("bench") && !names.includes("crate"), names.join());
	});

	test("clearing an area is a design when it was meant, and nothing at all is not", async () => {
		const meant = await ask(opened.id, scene, [[["keep_original", { names: [] }]]]);
		assert.equal(meant.done.type, "done", meant.done.message);
		assert.equal(meant.done.parts, 0);
		const saved = await fetch(`${home}/api/place?id=${meant.done.id}`);
		assert.equal(saved.status, 200);
		assert.equal((await ask(opened.id, scene, [])).done.type, "error");
	});

	test("things a script made are named, because no file holds them", async () => {
		const made = structuredClone(scene);
		for (const p of made.parts) delete p.i;
		const a = openArea({ scene: made, models: [], gone: [] }, marked(survey(made)));
		assert.deepEqual(goneOf(a, {}).coded.map((t) => t.path).sort(), ["Workspace.Town.Lamp", "Workspace.Town.Lamp", "Workspace.Town.Shop"]);
	});

	test("old ids get a plain answer", async () => {
		for (const [at, body] of [["/api/area", { place: "x" }], ["/api/make", { prompt: "a", area: "x" }], ["/api/settle", { id: "x" }]]) {
			const res = await post(at, body);
			assert.equal(res.status, 404);
			assert.match((await res.json()).message, /open|area/i);
		}
		assert.equal((await post("/api/area", { place: opened.id, ...marked(survey(scene)), box: [0, 0, 1, 1] })).status, 400);
	});
});
