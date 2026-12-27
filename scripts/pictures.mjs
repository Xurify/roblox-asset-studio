// Redraws the pictures in docs/pictures: the kit sheet, every recorded example from 3 views, the page, and the README's own.
// The README also shows models Claude built from a sentence; their recipes are kept in docs/models.
//   node scripts/pictures.mjs [kit] [examples] [page] [readme]
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { launch } from "../app/browser.js";
import { createServer } from "../app/server.mjs";
import { ROOT, closeRenderer, takePictures } from "../app/render.js";
import { runBuild } from "../app/ai.js";
import { listExamples, recordedClient } from "../app/recorded.js";
import { mul, pose } from "../app/cframe.js";
import { buildModel, readDoc } from "../app/recipe.js";
import { boundsOf, partsOf, toScene, walk } from "../app/spec.js";

const OUT = path.join(ROOT, "docs", "pictures");
const want = process.argv.slice(2);
const wants = (k) => !want.length || want.includes(k);
const server = createServer({ examplePause: 0, env: { ASSET_STUDIO_HOME: path.join(ROOT, "out", "home") } });
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const home = `http://localhost:${server.address().port}`;
const browser = await launch(chromium);
const dir = (name) => {
	const d = path.join(OUT, name);
	fs.mkdirSync(d, { recursive: true });
	return d;
};

async function kit() {
	const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
	await page.goto(home + "/kit");
	await page.waitForSelector("body[data-done]", { timeout: 170000 });
	await page.screenshot({ path: path.join(dir("kit"), "sheet.jpg"), fullPage: true, type: "jpeg", quality: 82 });
	await page.close();
}

async function strip(shots, file) {
	const page = await browser.newPage({ viewport: { width: 1500, height: 400 } });
	await page.setContent(`<body style="margin:0;display:flex">${shots.map((s) => `<img style="width:${100 / shots.length}%" src="data:image/jpeg;base64,${s.jpeg.toString("base64")}">`).join("")}</body>`);
	await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth));
	await page.locator("body").screenshot({ path: file, type: "jpeg", quality: 88 });
	await page.close();
}

async function examples() {
	fs.mkdirSync(path.join(ROOT, "web", "thumbs"), { recursive: true });
	const size = { width: 1000, height: 800 };
	for (const e of listExamples()) {
		let { doc } = await runBuild({ instruction: e.prompt, client: recordedClient(e.turns), takePictures });
		const model = toScene(buildModel(doc));
		await strip(await takePictures(model, ["left", "right", "back"], size), path.join(dir("examples"), `${e.slug}.jpg`));
		const [thumb] = await takePictures(model, ["left"], { width: 640, height: 480 });
		fs.writeFileSync(path.join(ROOT, "web", "thumbs", `${e.slug}.jpg`), thumb.jpeg);
		for (const [i, r] of (e.refinements || []).entries()) {
			({ doc } = await runBuild({ instruction: r.prompt, doc, client: recordedClient(r.turns), takePictures }));
			await strip(await takePictures(toScene(buildModel(doc)), ["left", "right", "back"], size), path.join(dir("examples"), `${e.slug}-change-${i + 1}.jpg`));
		}
	}
}

const built = (slug) => buildModel(readDoc(JSON.parse(fs.readFileSync(path.join(ROOT, "docs", "models", `${slug}.json`), "utf8"))));
async function example(slug, change) {
	const e = listExamples().find((x) => x.slug === slug);
	const quick = async (_, views) => views.map((name) => ({ name, jpeg: Buffer.from("") }));
	let { doc } = await runBuild({ instruction: e.prompt, client: recordedClient(e.turns), takePictures: quick });
	if (change !== undefined) ({ doc } = await runBuild({ instruction: "", doc, client: recordedClient(e.refinements[change].turns), takePictures: quick }));
	return buildModel(doc);
}

// Several models standing on one floor. Each is [model, x, z, turn].
function together(placed) {
	const children = placed.map(([model, x, z, turn]) => {
		const { min, max } = boundsOf(partsOf(model));
		const at = mul(pose([x, 0, z], [0, turn, 0]), pose([-(min[0] + max[0]) / 2, -min[1], -(min[2] + max[2]) / 2]));
		const copy = structuredClone(model);
		for (const [n] of walk(copy)) if (n.cf) n.cf = mul(at, n.cf);
		return copy;
	});
	return toScene({ class: "Model", name: "together", children });
}

async function readme() {
	const out = dir("readme");
	const one = async (scene, view, file, size) => fs.writeFileSync(path.join(out, file), (await takePictures(scene, [view], size))[0].jpeg);
	const from = (look, away, fov, reach = 90) => ({ name: "readme", look, pos: look.map((v, i) => v + away[i]), fov, reach });
	const [cottage, autumn, lighthouse] = await Promise.all([example("cottage"), example("cottage", 0), example("lighthouse")]);
	// The camera looks toward +Z, so x runs right to left in the picture.
	const row = together([
		[built("prop-panic-dragon"), 78, -10, -12],
		[lighthouse, 53, 18, 24],
		[built("cloudwright-truck"), 28, -20, 14],
		[cottage, -1, 16, 30],
		[built("prop-panic-truck"), -30, -20, 20],
		[built("wizard-hut"), -58, 12, 30],
		[built("cloudwright-boat"), -84, -12, -16],
	]);
	await one(row, from([-2, 19, 0], [0, 58, -215], 18.6, 130), "hero.jpg", { width: 2000, height: 700 });
	const tile = { width: 900, height: 700 };
	for (const [name, model] of [["cottage", cottage], ["autumn", autumn], ...["wizard-hut", "prop-panic-truck", "prop-panic-dragon", "cloudwright-truck", "cloudwright-boat"].map((n) => [n, built(n)])]) await one(toScene(model), "left", `${name}.jpg`, tile);
}

async function thePage() {
	for (const [name, viewport, slug] of [["desktop", { width: 1440, height: 900 }, "cottage"], ["phone", { width: 390, height: 844 }, "bus-stop"]]) {
		const page = await browser.newPage({ viewport, deviceScaleFactor: 2, hasTouch: name === "phone", isMobile: name === "phone" });
		await page.goto(home + "/");
		await page.waitForFunction(() => document.querySelectorAll("#gallery img").length && [...document.querySelectorAll("#gallery img")].every((i) => i.complete && i.naturalWidth));
		await page.waitForTimeout(500);
		await page.screenshot({ path: path.join(dir("page"), `${name}-start.jpg`), type: "jpeg", quality: 85 });
		await page.click(`[data-example="${slug}"]`);
		await page.waitForSelector("body[data-state=ready] #download:not([hidden])", { timeout: 60000 });
		await page.click("[data-change]");
		await page.waitForSelector("#history li:nth-child(2)", { timeout: 60000 });
		await page.waitForTimeout(1200);
		await page.screenshot({ path: path.join(dir("page"), `${name}.jpg`), type: "jpeg", quality: 85 });
		await page.close();
	}
}

try {
	await Promise.all([wants("kit") && kit(), wants("examples") && examples(), wants("readme") && readme()]);
	// Last, because the start screen shows the thumbnails that examples() just drew.
	if (wants("page")) await thePage();
} finally {
	await browser.close();
	await closeRenderer();
	server.close();
	server.closeAllConnections();
}
