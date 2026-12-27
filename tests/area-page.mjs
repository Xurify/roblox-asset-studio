// Redesigning an area in a real browser, at two sizes, with a scripted AI: node tests/area-page.mjs [folder for pictures]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { launch } from "../app/browser.js";
import { closeRenderer } from "../app/render.js";
import { findLune } from "../app/lune.js";
import { createServer } from "../app/server.mjs";

const root = path.resolve(import.meta.dirname, "..");
const keep = process.argv[2];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "area-page-"));
const town = path.join(tmp, "town.rbxl");
const made = spawnSync(findLune(), ["run", "tests/make-town", town], { cwd: root, encoding: "utf8" });
assert.equal(made.status, 0, made.stderr);

const calls = [["name_model", { name: "Night market" }], ["tree", { id: "oak", at: [-6, 0, 4] }], ["part", { id: "stage", at: [0, 0.5, 0], size_x: 10, size_y: 1, size_z: 8, color: "#b0603c" }]];
let turn = 0;
let fail = false;
const client = {
	next: async () => {
		if (fail) throw new Error("no luck");
		return turn++ % 2 === 0
			? { stop_reason: "tool_use", content: calls.map(([name, input], i) => ({ type: "tool_use", id: `c${turn}-${i}`, name, input: input.id ? { ...input, id: `${input.id}${turn}` } : input })) }
			: { stop_reason: "end_turn", content: [{ type: "text", text: "A stage under an oak." }] };
	},
};
const server = createServer({ client, rounds: 0, env: { ASSET_STUDIO_HOME: path.join(tmp, "home") } });
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await launch(chromium);

async function visit(viewport) {
	const context = await browser.newContext({ viewport, acceptDownloads: true, reducedMotion: "reduce" });
	const page = await context.newPage();
	const errors = [];
	page.on("pageerror", (e) => errors.push(e.message));
	const said = () => page.textContent("#said");
	const shot = async (name) => keep && (await page.waitForTimeout(500), await page.screenshot({ path: path.join(keep, `area-${viewport.width}-${name}.jpg`), type: "jpeg", quality: 85 }));
	const [w, h] = [viewport.width, viewport.height];
	const drag = async (x0, y0, x1, y1) => {
		await page.mouse.move(w * x0, h * y0);
		await page.mouse.down();
		await page.mouse.move(w * x1, h * y1, { steps: 6 });
		await page.mouse.up();
	};
	const start = async () => {
		await page.click("[data-area], [data-again], [data-next]");
		await page.waitForSelector("body.marking");
		await page.waitForTimeout(150); // the view squares up
	};

	await page.goto(`http://localhost:${server.address().port}/`);
	await page.setInputFiles("#file", town);
	await page.waitForSelector("[data-area]", { timeout: 30000 });
	// Getting about: a double-click flies, a key walks. Both change the picture.
	const look = () => page.locator("#view").screenshot().then((b) => b.toString("base64"));
	const [first] = [await look()];
	await page.mouse.dblclick(w / 2, h * 0.4);
	await page.waitForTimeout(250);
	const flown = await look();
	assert.notEqual(flown, first);
	await page.keyboard.down("w");
	await page.waitForTimeout(250);
	await page.keyboard.up("w");
	await page.waitForTimeout(150);
	assert.notEqual(await look(), flown);
	await page.setInputFiles("#file", town);
	await page.waitForFunction(() => document.body.dataset.state === "ready" && document.querySelector("[data-area]"), null, { timeout: 30000 });
	await page.waitForTimeout(500);

	await start();
	assert.ok(await page.locator("#form").isHidden(), "nothing to fill in until an area is marked");
	await page.keyboard.press("Escape");
	await page.waitForSelector("[data-area]");
	assert.equal(await said(), "");

	await start();
	await drag(0.02, 0.3, 0.98, 0.66);
	await page.waitForSelector("[data-again]");
	assert.match(await said(), /studs\. .*Shop.* will be replaced\. Kiosk stays, because scripts use it\./);
	await shot("marked");
	const lit = () => page.getAttribute("#view", "data-lit").then(Number);
	const some = await lit();
	assert.ok(some >= 5);
	await page.click("[data-all]");
	assert.doesNotMatch(await said(), /stays/);
	assert.equal(await lit(), some + 1, "only what will go is lit");
	await page.click("[data-all]");

	await page.keyboard.press("Tab");
	fail = true;
	await page.fill("#prompt", "a night market");
	await page.click("#go");
	await page.waitForSelector("#status.bad", { timeout: 30000 });
	assert.ok(await page.locator("[data-again]").isVisible(), "after a failure the area is still marked");
	fail = false;
	turn = 0;
	await page.fill("#prompt", "a night market");
	await page.click("#go");
	await page.waitForSelector("[data-next]", { timeout: 60000 });
	assert.equal(await page.locator("#history li").count(), 2);
	assert.equal(await lit(), 0, "the marking is gone once the area is redesigned");
	assert.match(await page.textContent("#facts"), /Night market/);
	await shot("done");
	await page.click("#history li:first-child button");
	assert.ok(await page.locator("#download").isHidden(), "there is nothing to save in the place as it was");
	await shot("before");
	await page.click("#history li:last-child button");
	const [file] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
	assert.equal(file.suggestedFilename(), "town redesigned.rbxl");
	const saved = path.join(tmp, `${w}.rbxl`);
	await file.saveAs(saved);

	// One click picks one thing, and the first redesign is still there.
	const before = await page.textContent("#facts");
	await start();
	assert.notEqual(await page.textContent("#facts"), before);
	await page.focus("#view");
	await page.keyboard.press("Enter");
	await page.waitForSelector("[data-again]");
	assert.match(await said(), /^\d+ × \d+ studs\./);
	const wide = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
	assert.ok(wide, "nothing runs off the side");

	await page.setInputFiles("#file", saved);
	await page.waitForFunction(() => document.getElementById("title").textContent.endsWith(".rbxl") && document.querySelector("[data-area]"), null, { timeout: 30000 });
	assert.deepEqual(errors, []);
	await context.close();
	console.log(`${w}x${h}: marked, redesigned, saved, opened again`);
}

const quiet = console.error;
console.error = (e) => e?.message === "no luck" || quiet(e);
try {
	for (const v of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) await visit(v);
} finally {
	await browser.close();
	await closeRenderer();
	server.close();
	server.closeAllConnections();
	fs.rmSync(tmp, { recursive: true, force: true });
}
