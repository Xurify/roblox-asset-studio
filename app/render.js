// Takes pictures of scenes in headless Chromium. One browser is kept open and shared by every call.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { launch } from "./browser.js";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
export const THREE_DIR = path.join(path.dirname(require.resolve("three")), "..");
const BASE = "http://studio.local";

export const MIME = { ".js": "text/javascript", ".html": "text/html; charset=utf-8", ".css": "text/css", ".json": "application/json", ".jpg": "image/jpeg", ".svg": "image/svg+xml" };

let shared;
async function open() {
	const { chromium } = await import("playwright");
	const browser = await launch(chromium);
	const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
	await page.route(BASE + "/**", (route) => {
		const url = new URL(route.request().url());
		if (url.pathname === "/") {
			const html = fs.readFileSync(path.join(ROOT, "web", "index.html"), "utf8");
			return route.fulfill({ body: html.replaceAll("THREE_URL", BASE + "/three").replace("RENDER_URL", BASE + "/web/render.js"), contentType: "text/html" });
		}
		if (url.pathname.startsWith("/bin/")) return route.fulfill({ body: current, contentType: "application/octet-stream" });
		const file = url.pathname.startsWith("/three/") ? path.join(THREE_DIR, url.pathname.slice(7)) : path.join(ROOT, url.pathname.slice(1));
		if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: "" });
		route.fulfill({ body: fs.readFileSync(file), contentType: MIME[path.extname(file)] || "application/octet-stream" });
	});
	await page.goto(BASE + "/");
	await page.waitForFunction(() => window.placeviewReady === true, null, { timeout: 20000 });
	return { browser, page };
}

let queue = Promise.resolve();
let current = null; // the bin of the scene being drawn
let served = 0;

// views: names from Viewer.modelViews (front, left, right, back, above), or for a place from Viewer.views (game,
// overview, top, player), or { name, pos, look, fov, reach }. A named view the scene doesn't have is left out.
// Returns [{ name, jpeg }]. Calls take turns, because they share one page.
// `bin` holds the meshes and painted images of an opened place.
export function takePictures(scene, views = ["left", "right", "back"], { width = 1000, height = 750, bin = null } = {}) {
	const job = queue.then(async () => {
		shared ||= open();
		current = bin;
		const { page } = await shared.catch((e) => {
			shared = undefined;
			throw e;
		});
		const { views: known } = await page.evaluate(([d, w, h, b]) => window.placeview.load(d, w, h, b).then(() => (window.viewer.setSize(w, h), { views: d.backdrop ? window.viewer.modelViews() : window.viewer.views() })), [scene, width, height, bin ? `${BASE}/bin/${++served}` : null]);
		const out = [];
		for (const v of views) {
			const view = typeof v === "string" ? known.find((k) => k.name === v) : v;
			if (!view) continue;
			const url = await page.evaluate(([v, w, h]) => window.placeview.picture(v, w, h), [view, width, height]);
			out.push({ name: view.name, jpeg: Buffer.from(url.split(",")[1], "base64") });
		}
		return out;
	});
	queue = job.catch(() => {});
	return job;
}

// Any picture file as a look wants it: a JPEG no wider or taller than 1280, and a small grid of its colors as [r, g, b].
export async function readPicture(bytes) {
	const { page } = await (shared ||= open());
	const { url, pixels } = await page.evaluate(async (data) => {
		const image = await createImageBitmap(await (await fetch("data:application/octet-stream;base64," + data)).blob());
		const draw = (w, h) => {
			const c = document.createElement("canvas");
			[c.width, c.height] = [w, h];
			const x = c.getContext("2d");
			x.drawImage(image, 0, 0, w, h);
			return [c, x];
		};
		const k = Math.min(1, 1280 / Math.max(image.width, image.height));
		const [big] = draw(Math.round(image.width * k), Math.round(image.height * k));
		const d = draw(64, 40)[1].getImageData(0, 0, 64, 40).data;
		return { url: big.toDataURL("image/jpeg", 0.85), pixels: Array.from({ length: 64 * 40 }, (_, i) => [...d.slice(i * 4, i * 4 + 3)]) };
	}, bytes.toString("base64"));
	return { jpeg: url.split(",")[1], pixels };
}

export async function closeRenderer() {
	if (!shared) return;
	const { browser } = await shared;
	shared = undefined;
	await browser.close();
}
