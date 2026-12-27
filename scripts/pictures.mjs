// Redraws the pictures in docs/pictures: the kit sheet, every recorded example from 3 views, and the page.
//   node scripts/pictures.mjs [kit] [examples] [page]
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { createServer } from "../app/server.mjs";
import { ROOT, closeRenderer, takePictures } from "../app/render.js";
import { runBuild } from "../app/ai.js";
import { listExamples, recordedClient } from "../app/recorded.js";
import { buildModel } from "../app/recipe.js";
import { toScene } from "../app/spec.js";

const OUT = path.join(ROOT, "docs", "pictures");
const want = process.argv.slice(2);
const wants = (k) => !want.length || want.includes(k);
const server = createServer({ examplePause: 0, env: { ASSET_STUDIO_HOME: path.join(ROOT, "out", "home") } });
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const home = `http://localhost:${server.address().port}`;
const browser = await chromium.launch();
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
	await Promise.all([wants("kit") && kit(), wants("examples") && examples(), wants("page") && thePage()]);
} finally {
	await browser.close();
	await closeRenderer();
	server.close();
	server.closeAllConnections();
}
