// Draws swatches.rbxl from the same cameras as the Studio reference photos, projects every cube's
// top and front face to pixels, and prints our RGB, Studio's RGB and CIE Lab delta E per material.
//   node scripts/swatches.mjs <ref-dir> [--out DIR] [--save]
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { ROOT, THREE_DIR, MIME } from "../app/render.js";

const require = createRequire(import.meta.url);

const args = process.argv.slice(2);
const refDir = args.find((a) => !a.startsWith("--"));
const outIdx = args.indexOf("--out");
const outDir = path.resolve(outIdx >= 0 ? args[outIdx + 1] : path.join(os.tmpdir(), "swatches-out"));
const saveSheets = args.includes("--save") || outIdx >= 0;
if (!refDir) {
	console.error("usage: node scripts/swatches.mjs <ref-dir> [--out DIR] [--save]");
	process.exit(2);
}

const refPath = path.resolve(refDir);
const cellsData = JSON.parse(fs.readFileSync(path.join(refPath, "cells.json"), "utf8"));
const rbxl = path.join(refPath, "swatches.rbxl");
fs.mkdirSync(outDir, { recursive: true });
const scenePath = path.join(outDir, "swatches.json");

function findLune() {
	const candidates = [process.env.PLACEVIEW_LUNE, "lune", path.join(os.homedir(), ".rokit", "bin", process.platform === "win32" ? "lune.exe" : "lune")];
	for (const c of candidates) {
		if (!c) continue;
		const r = spawnSync(c, ["--version"], { encoding: "utf8" });
		if (r.status === 0) return c;
	}
	throw new Error("Lune not found; set PLACEVIEW_LUNE.");
}

if (!fs.existsSync(scenePath) || fs.statSync(scenePath).mtimeMs < fs.statSync(rbxl).mtimeMs) {
	const r = spawnSync(findLune(), ["run", path.join(ROOT, "lune", "export"), rbxl, scenePath], { encoding: "utf8" });
	if (r.status !== 0) throw new Error(r.stderr || r.stdout || "export failed");
}

function srgbToLinear(v) {
	const c = v / 255;
	return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function rgbToLab(rgb) {
	const r = srgbToLinear(rgb[0]);
	const g = srgbToLinear(rgb[1]);
	const b = srgbToLinear(rgb[2]);
	// D65 sRGB -> XYZ
	let x = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047;
	let y = r * 0.2126729 + g * 0.7151522 + b * 0.072175;
	let z = (r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883;
	const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
	x = f(x);
	y = f(y);
	z = f(z);
	return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

function deltaE(a, b) {
	const la = rgbToLab(a);
	const lb = rgbToLab(b);
	return Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2]);
}

function median(values) {
	const sorted = [...values].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function fmtRgb(c) {
	return `${Math.round(c[0]).toString().padStart(3)},${Math.round(c[1]).toString().padStart(3)},${Math.round(c[2]).toString().padStart(3)}`;
}

async function loadPlaywright() {
	try {
		return require("playwright");
	} catch {
		return require(path.join(os.homedir(), ".agents", "scripts", "node_modules", "playwright"));
	}
}

const { chromium } = await loadPlaywright();
let browser;
try {
	browser = await chromium.launch({ args: ["--use-angle=default", "--enable-gpu-rasterization", "--ignore-gpu-blocklist"] });
} catch {
	browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
}

const base = "http://swatches.local";
const sceneData = JSON.parse(fs.readFileSync(scenePath, "utf8"));
const page = await browser.newPage({ viewport: { width: 1896, height: 858 } });
await page.route(base + "/**", (route) => {
	const url = new URL(route.request().url());
	if (url.pathname === "/") {
		const html = fs.readFileSync(path.join(ROOT, "web", "index.html"), "utf8");
		return route.fulfill({ body: html.replaceAll("THREE_URL", base + "/three").replace("RENDER_URL", base + "/web/render.js"), contentType: "text/html" });
	}
	if (url.pathname === "/scene.bin") {
		const binFile = scenePath.replace(/\.json$/, ".bin");
		return fs.existsSync(binFile) ? route.fulfill({ body: fs.readFileSync(binFile), contentType: "application/octet-stream" }) : route.fulfill({ status: 404, body: "" });
	}
	if (url.pathname.startsWith("/studio/")) {
		const file = path.join(refPath, "studio", url.pathname.slice(8));
		return fs.existsSync(file) ? route.fulfill({ body: fs.readFileSync(file), contentType: "image/jpeg" }) : route.fulfill({ status: 404, body: "" });
	}
	const file = url.pathname.startsWith("/three/") ? path.join(THREE_DIR, url.pathname.slice(7)) : path.join(ROOT, url.pathname.slice(1));
	if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: "" });
	route.fulfill({ body: fs.readFileSync(file), contentType: MIME[path.extname(file)] || "application/octet-stream" });
});

await page.goto(base + "/");
await page.waitForFunction(() => window.placeviewReady === true, null, { timeout: 20000 });

const shotNames = Object.keys(cellsData.views);
const firstSize = await page.evaluate(
	(url) =>
		new Promise((resolve, reject) => {
			const img = new Image();
			img.onload = () => resolve([img.naturalWidth, img.naturalHeight]);
			img.onerror = reject;
			img.src = url;
		}),
	`${base}/studio/${shotNames[0]}.jpg`
);
const [width, height] = firstSize;
await page.setViewportSize({ width, height });
await page.evaluate(([d, w, h, b]) => window.placeview.load(d, w, h, b), [sceneData, width, height, sceneData.bin ? base + "/scene.bin" : null]);

const results = [];
for (const shotName of shotNames) {
	const view = cellsData.views[shotName];
	const shotCells = cellsData.cells.filter((c) => c.shot === shotName);
	const measured = await page.evaluate(
		async ([shotName, view, cells, w, h, save]) => {
			const canvas = window.viewer.shot({ name: shotName, pos: view.pos, look: view.look, fov: view.fov });
			const cam = window.viewer.camera;
			cam.updateMatrixWorld();
			// Render our frame to a 2D canvas so pixel reads match the Studio canvas cleanly.
			const ours = document.createElement("canvas");
			ours.width = w;
			ours.height = h;
			const octx = ours.getContext("2d", { willReadFrequently: true });
			octx.drawImage(canvas, 0, 0, w, h);

			const img = await new Promise((resolve, reject) => {
				const i = new Image();
				i.onload = () => resolve(i);
				i.onerror = reject;
				i.src = `/studio/${shotName}.jpg`;
			});
			const ref = document.createElement("canvas");
			ref.width = w;
			ref.height = h;
			const rctx = ref.getContext("2d", { willReadFrequently: true });
			rctx.drawImage(img, 0, 0, w, h);

			const project = (pt) => {
				const v = cam.position.clone().set(pt[0], pt[1], pt[2]).project(cam);
				return [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h];
			};
			const patch = (context, cx, cy, half = 10) => {
				const x0 = Math.max(0, Math.round(cx - half));
				const y0 = Math.max(0, Math.round(cy - half));
				const x1 = Math.min(w, Math.round(cx + half));
				const y1 = Math.min(h, Math.round(cy + half));
				const data = context.getImageData(x0, y0, x1 - x0, y1 - y0).data;
				let r = 0,
					g = 0,
					b = 0,
					n = 0;
				for (let i = 0; i < data.length; i += 4) {
					r += data[i];
					g += data[i + 1];
					b += data[i + 2];
					n++;
				}
				return [r / n, g / n, b / n];
			};

			const rows = cells.map((cell) => {
				const tp = project(cell.top);
				const fp = project(cell.front);
				return {
					material: cell.material,
					color: cell.color,
					shot: shotName,
					topPx: tp,
					frontPx: fp,
					oursTop: patch(octx, tp[0], tp[1]),
					refTop: patch(rctx, tp[0], tp[1]),
					oursFront: patch(octx, fp[0], fp[1]),
					refFront: patch(rctx, fp[0], fp[1]),
				};
			});

			let sheet = null;
			if (save) {
				// Stack Studio (top) and Ours (bottom) cropped to the cube region.
				const s = document.createElement("canvas");
				s.width = 1400;
				const cy0 = Math.round(h * 0.24);
				const ch = Math.round(h * 0.48);
				const outH = Math.round((ch / w) * s.width);
				s.height = outH * 2;
				const ctx = s.getContext("2d");
				ctx.drawImage(ref, 0, cy0, w, ch, 0, 0, s.width, outH);
				ctx.drawImage(ours, 0, cy0, w, ch, 0, outH, s.width, outH);
				ctx.fillStyle = "rgba(0,0,0,0.65)";
				ctx.fillRect(8, 8, 92, 26);
				ctx.fillRect(8, outH + 8, 72, 26);
				ctx.fillStyle = "#fff";
				ctx.font = "bold 16px sans-serif";
				ctx.fillText("Studio", 18, 27);
				ctx.fillText("Ours", 18, outH + 27);
				sheet = s.toDataURL("image/jpeg", 0.9);
			}
			// Sample floor and sky background reference
			const refFloor = patch(rctx, w * 0.5, h * 0.85, 16);
			const oursFloor = patch(octx, w * 0.5, h * 0.85, 16);
			return { rows, sheet, refFloor, oursFloor };
		},
		[shotName, view, shotCells, width, height, saveSheets]
	);
	results.push(...measured.rows);
	if (shotName === "page1") {
		console.log(`Floor (0.5, 0.85): ours ${fmtRgb(measured.oursFloor)}  studio ${fmtRgb(measured.refFloor)}  dE=${deltaE(measured.oursFloor, measured.refFloor).toFixed(1)}`);
	}
	if (saveSheets && measured.sheet) {
		fs.writeFileSync(path.join(outDir, `${shotName}.jpg`), Buffer.from(measured.sheet.split(",")[1], "base64"));
	}
}

await browser.close();

// Group by material
const byMat = new Map();
for (const r of results) {
	if (!byMat.has(r.material)) byMat.set(r.material, []);
	const topE = deltaE(r.oursTop, r.refTop);
	const frontE = deltaE(r.oursFront, r.refFront);
	byMat.get(r.material).push({ ...r, topE, frontE });
}

const rows = [];
for (const [material, entries] of byMat) {
	const topMean = entries.reduce((s, e) => s + e.topE, 0) / entries.length;
	const frontMean = entries.reduce((s, e) => s + e.frontE, 0) / entries.length;
	const mean = (topMean + frontMean) / 2;
	const white = entries.find((e) => e.color === "White");
	rows.push({ material, mean, topMean, frontMean, white, entries });
}

rows.sort((a, b) => b.mean - a.mean);
const medAll = median(rows.map((r) => r.mean));
const medTop = median(rows.map((r) => r.topMean));
const medFront = median(rows.map((r) => r.frontMean));

console.log(`material           dE   top  front | white top ours -> studio       | white front ours -> studio`);
console.log(`-----------------------------------------------------------------------------------------------`);
for (const r of rows) {
	const w = r.white;
	console.log(
		`${r.material.padEnd(16)} ${r.mean.toFixed(1).padStart(5)} ${r.topMean.toFixed(1).padStart(5)} ${r.frontMean.toFixed(1).padStart(5)} | ${fmtRgb(w.oursTop)} -> ${fmtRgb(w.refTop)} | ${fmtRgb(w.oursFront)} -> ${fmtRgb(w.refFront)}`
	);
}
console.log(`-----------------------------------------------------------------------------------------------`);
console.log(`MEDIAN (42 mats) ${medAll.toFixed(1).padStart(5)} ${medTop.toFixed(1).padStart(5)} ${medFront.toFixed(1).padStart(5)}`);

if (saveSheets) {
	console.log(`Saved comparison sheets to ${outDir}`);
}
