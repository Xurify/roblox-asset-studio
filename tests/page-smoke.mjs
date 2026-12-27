// The page in a real browser at both sizes: opens a place, builds every example, changes one, steps back, downloads.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { launch } from "../app/browser.js";
import { findLune } from "../app/lune.js";
import { createServer } from "../app/server.mjs";
import { closeRenderer } from "../app/render.js";
import { listExamples } from "../app/recorded.js";

const root = path.resolve(import.meta.dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "asset-studio-page-"));
const place = path.join(tmp, "village.rbxl");
const made = spawnSync(findLune(), ["run", "tests/make-fixture", place], { cwd: root, encoding: "utf8" });
assert.equal(made.status, 0, made.stderr);

const server = createServer({ examplePause: 0, env: { ASSET_STUDIO_HOME: path.join(tmp, "home") } });
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const home = `http://localhost:${server.address().port}`;
const browser = await launch(chromium);

// How many clearly different colors the 3D view holds: an empty view has one.
const colors = (page) =>
	page.evaluate(() => {
		const c = document.createElement("canvas");
		c.width = c.height = 48;
		const x = c.getContext("2d");
		x.drawImage(document.getElementById("view"), 0, 0, 48, 48);
		const d = x.getImageData(0, 0, 48, 48).data;
		const seen = new Set();
		for (let i = 0; i < d.length; i += 4) seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
		return seen.size;
	});
const settled = async (page) => {
	await page.waitForSelector("body[data-state=ready]", { timeout: 60000 });
	await page.waitForTimeout(600);
	assert.equal(await page.locator("#status.bad").count(), 0, await page.textContent("#status"));
};

async function visit(viewport, slugs) {
	const context = await browser.newContext({ viewport, acceptDownloads: true, hasTouch: viewport.width < 500 });
	const page = await context.newPage();
	const errors = [];
	page.on("pageerror", (e) => errors.push(String(e)));
	page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
	const fits = async () => {
		assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing sticks out sideways");
		for (const id of ["go", "open"]) {
			const b = await page.locator(`#${id}`).boundingBox();
			assert.ok(b.x >= 0 && b.x + b.width <= viewport.width && b.y >= 0 && b.y + b.height <= viewport.height, `${id} is on screen`);
			assert.ok(b.height >= 44, `${id} is big enough to tap`);
		}
	};
	await page.goto(home + "/");
	await page.waitForSelector("[data-example]");
	assert.match(await page.textContent("#note"), /ANTHROPIC_API_KEY/);
	await fits();

	await page.setInputFiles("#file", place);
	await page.waitForFunction(() => document.getElementById("title").textContent === "village.rbxl", null, { timeout: 30000 });
	await settled(page);
	assert.ok((await colors(page)) > 8, "the place is drawn");
	assert.ok(await page.locator("#download").isHidden(), "an opened file has nothing to download");
	await page.click("[data-match]");
	await page.waitForFunction(() => document.getElementById("game").dataset.look === "village");
	assert.match(await page.textContent("#chips"), /Add this view too/);
	await fits();
	// The menu: opens on the chosen game, moves with the arrows, takes a picture and a name, and asks before forgetting.
	await page.click("#game");
	assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-pressed")), "true");
	const box = await page.locator("#games").boundingBox();
	assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width, "the menu is on screen");
	await page.keyboard.press("ArrowUp");
	assert.match(await page.evaluate(() => document.activeElement.textContent), /No game/);
	await page.keyboard.press("Escape");
	assert.ok(await page.locator("#games").isHidden());
	assert.equal(await page.evaluate(() => document.activeElement.id), "game");
	await page.click("#game");
	const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#games > .row:last-child")]);
	await chooser.setFiles(path.join(root, "web", "thumbs", "cottage.jpg"));
	await page.fill("#called", "Second Game");
	await page.keyboard.press("Enter");
	await page.waitForFunction(() => document.getElementById("game").dataset.look === "second-game");
	await page.click("#game");
	await page.click("#game-second-game .forget");
	assert.equal(await page.locator("#game-second-game").count(), 1, "one press only asks");
	await page.click("#game-second-game .forget");
	await page.waitForSelector("#game-second-game", { state: "detached" });
	await page.click("#game-village .row");
	await page.reload();
	await page.waitForFunction(() => document.getElementById("game").dataset.look === "village", null, { timeout: 10000 });
	await page.setInputFiles("#file", place);
	await page.waitForFunction(() => document.getElementById("title").textContent === "village.rbxl", null, { timeout: 30000 });
	await settled(page);

	for (const slug of slugs) {
		const example = listExamples().find((e) => e.slug === slug);
		await page.click("#new");
		await page.click(`[data-example="${slug}"]`);
		await settled(page);
		assert.ok((await colors(page)) > 8, `${slug} is drawn`);
		await fits();
		if (example.refinements) {
			await page.click("[data-change]");
			await page.waitForSelector("#history li:nth-child(2)", { timeout: 60000 });
			await settled(page);
			await page.click("#history li:first-child button");
			assert.equal(await page.locator("#history [aria-current=true]").textContent(), example.prompt);
		}
		const [file] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
		assert.match(file.suggestedFilename(), /\.rbxm$/);
		const saved = path.join(tmp, `${viewport.width}-${slug}.rbxm`);
		await file.saveAs(saved);
		assert.equal(fs.readFileSync(saved).subarray(0, 7).toString(), "<roblox");
	}
	// The app opens what it saved.
	const last = path.join(tmp, `${viewport.width}-${slugs.at(-1)}.rbxm`);
	await page.setInputFiles("#file", last);
	await page.waitForFunction((n) => document.getElementById("title").textContent === n, path.basename(last), { timeout: 30000 });
	await settled(page);
	assert.ok((await colors(page)) > 8, "a downloaded model opens again");
	assert.deepEqual(errors, []);
	await context.close();
	console.log(`${viewport.width}x${viewport.height}: a place, ${slugs.join(", ")}`);
}

try {
	await Promise.all([visit({ width: 1440, height: 900 }, ["cottage", "lighthouse", "park-corner"]), visit({ width: 390, height: 844 }, ["bus-stop", "market-stall"])]);
} finally {
	await browser.close();
	await closeRenderer();
	server.close();
	server.closeAllConnections();
	fs.rmSync(tmp, { recursive: true, force: true });
}
