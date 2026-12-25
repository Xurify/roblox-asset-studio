#!/usr/bin/env node
// placeview: see what a Roblox place looks like, without Roblox Studio.
//
//   placeview shot <place.rbxl> [--run SECONDS] [--out DIR] [--views game,overview,top,eye]
//                  [--view "x,y,z>x,y,z@fov"] [--size 1280x720] [--server-only] [--png]
//   placeview open <place.rbxl> [--run SECONDS] [--out DIR]    writes a self-contained HTML viewer
//   placeview export <place.rbxl> <scene.json> [--run SECONDS]  scene only, no browser
//
// --run plays the place's scripts for that many simulated seconds first (code-built worlds need it).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

function usage(code = 2) {
	console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 9).join("\n").replace(/^\/\/ ?/gm, ""));
	process.exit(code);
}

function parse(argv) {
	const [cmd, ...rest] = argv;
	const o = { cmd, files: [], views: null, extra: [], size: [1280, 720], run: null, out: null, client: true, png: false };
	for (let i = 0; i < rest.length; i++) {
		const a = rest[i];
		if (a === "--run") o.run = Number(rest[++i]);
		else if (a === "--out") o.out = rest[++i];
		else if (a === "--views") o.views = rest[++i].split(",");
		else if (a === "--view") o.extra.push(rest[++i]);
		else if (a === "--size") o.size = rest[++i].split("x").map(Number);
		else if (a === "--server-only") o.client = false;
		else if (a === "--png") o.png = true;
		else if (a === "--verbose") o.verbose = true;
		else if (a === "--press" || a === "--click" || a === "--driver") o.extraLune = [...(o.extraLune || []), a, rest[++i]];
		else if (a === "-h" || a === "--help") usage(0);
		else o.files.push(a);
	}
	return o;
}

function findLune() {
	const candidates = [process.env.PLACEVIEW_LUNE, "lune", path.join(os.homedir(), ".rokit", "bin", process.platform === "win32" ? "lune.exe" : "lune")];
	for (const c of candidates) {
		if (!c) continue;
		const r = spawnSync(c, ["--version"], { encoding: "utf8" });
		if (r.status === 0) return c;
	}
	console.error("placeview needs Lune 0.11+ (https://lune-org.github.io/docs). Set PLACEVIEW_LUNE to its path.");
	process.exit(1);
}

function exportScene(place, json, o) {
	const args = ["run", path.join(ROOT, "lune", "export"), path.resolve(place), path.resolve(json)];
	if (o.run) args.push("--run", String(o.run));
	if (!o.client) args.push("--server-only");
	if (o.verbose) args.push("--verbose");
	if (o.extraLune) args.push(...o.extraLune.map((x, k) => (o.extraLune[k - 1] === "--driver" ? path.resolve(x) : x)));
	args.push("--report", path.resolve(json.replace(/\.json$/, ".report.json")));
	const r = spawnSync(findLune(), args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 64 << 20 });
	process.stdout.write(r.stdout || "");
	if (r.status !== 0) {
		console.error("export failed");
		process.exit(1);
	}
}

async function loadPlaywright() {
	const tries = [
		() => require("playwright"),
		() => require("playwright-core"),
		// A shared install some machines keep for scripts; set PLACEVIEW_PLAYWRIGHT to point elsewhere.
		() => require(path.join(os.homedir(), ".agents", "scripts", "node_modules", "playwright")),
	];
	if (process.env.PLACEVIEW_PLAYWRIGHT) tries.unshift(() => require(process.env.PLACEVIEW_PLAYWRIGHT));
	for (const t of tries) {
		try {
			return t();
		} catch {}
	}
	console.error("placeview needs Playwright with Chromium: `bun add -d playwright && bunx playwright install chromium`.");
	process.exit(1);
}

function threeDir() {
	return path.join(path.dirname(require.resolve("three")), "..");
}

function pageHtml(threeUrl, renderUrl, embedded) {
	let html = fs.readFileSync(path.join(ROOT, "web", "index.html"), "utf8");
	html = html.replaceAll("THREE_URL", threeUrl).replace("RENDER_URL", renderUrl);
	if (embedded) html = html.replace("</body>", `<script id="scene" type="application/json">${embedded}</script>\n</body>`);
	return html;
}

const MIME = { ".js": "text/javascript", ".html": "text/html", ".json": "application/json" };

async function shoot(scenePath, o, outDir) {
	const { chromium } = await loadPlaywright();
	const launch = (args) => chromium.launch({ headless: true, args });
	let browser;
	try {
		browser = await launch(["--use-angle=default", "--enable-gpu-rasterization", "--ignore-gpu-blocklist"]);
	} catch {
		browser = await launch(["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]);
	}
	const [w, h] = o.size;
	const page = await browser.newPage({ viewport: { width: w, height: h } });
	const errors = [];
	page.on("pageerror", (e) => errors.push(String(e)));
	page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
	const base = "http://placeview.local";
	await page.route(base + "/**", (route) => {
		const url = new URL(route.request().url());
		let file;
		if (url.pathname === "/") return route.fulfill({ body: pageHtml(base + "/three", base + "/web/render.js"), contentType: "text/html" });
		if (url.pathname.startsWith("/three/")) file = path.join(threeDir(), url.pathname.slice(7));
		else if (url.pathname.startsWith("/web/")) file = path.join(ROOT, "web", url.pathname.slice(5));
		else if (url.pathname === "/scene.bin") file = scenePath.replace(/\.json$/, ".bin");
		if (!file || !fs.existsSync(file)) return route.fulfill({ status: 404, body: "not found" });
		route.fulfill({ body: fs.readFileSync(file), contentType: MIME[path.extname(file)] || "application/octet-stream" });
	});
	await page.goto(base + "/");
	await page.waitForFunction(() => window.placeviewReady === true, null, { timeout: 20000 });
	const data = JSON.parse(fs.readFileSync(scenePath, "utf8"));
	const started = Date.now();
	const binUrl = data.bin ? base + "/scene.bin" : null;
	const { stats, views } = await page.evaluate(([d, w, h, b]) => window.placeview.load(d, w, h, b), [data, w, h, binUrl]);
	let list = views;
	if (o.views) list = views.filter((v) => o.views.includes(v.name));
	for (const [n, spec] of o.extra.entries()) {
		const m = spec.match(/^([-\d.]+),([-\d.]+),([-\d.]+)>([-\d.]+),([-\d.]+),([-\d.]+)(?:@([\d.]+))?$/);
		if (!m) {
			console.error(`bad --view "${spec}", expected "x,y,z>x,y,z@fov"`);
			continue;
		}
		const v = m.slice(1).map(Number);
		list.push({ name: `view${n + 1}`, pos: v.slice(0, 3), look: v.slice(3, 6), fov: v[6] || 70 });
	}
	fs.mkdirSync(outDir, { recursive: true });
	const urls = [];
	const written = [];
	for (const v of list) {
		const url = await page.evaluate(([v, t]) => window.placeview.shot(v, t, 0.9), [v, o.png ? "image/png" : "image/jpeg"]);
		urls.push(url);
		const file = path.join(outDir, `${v.name}.${o.png ? "png" : "jpg"}`);
		fs.writeFileSync(file, Buffer.from(url.split(",")[1], "base64"));
		written.push(file);
	}
	if (urls.length > 1) {
		const sheet = await page.evaluate(([u, c, w]) => window.placeview.sheet(u, c, w), [urls, urls.length === 3 ? 3 : 2, 1600]);
		const file = path.join(outDir, "sheet.jpg");
		fs.writeFileSync(file, Buffer.from(sheet.split(",")[1], "base64"));
		written.push(file);
	}
	await browser.close();
	console.log(`rendered ${stats.drawn} parts, ${stats.lights} lights in ${((Date.now() - started) / 1000).toFixed(1)}s`);
	for (const e of errors) console.log("page error: " + e);
	for (const f of written) console.log(f);
}

async function main() {
	const o = parse(process.argv.slice(2));
	if (!o.cmd || !o.files.length) usage();
	const place = o.files[0];
	const name = path.basename(place).replace(/\.\w+$/, "");
	const outDir = path.resolve(o.out || path.join("placeview-out", name));
	fs.mkdirSync(outDir, { recursive: true });
	if (o.cmd === "export") {
		exportScene(place, o.files[1] || path.join(outDir, "scene.json"), o);
		return;
	}
	const scenePath = path.join(outDir, "scene.json");
	const isScene = place.endsWith(".json");
	if (isScene && path.resolve(place) !== scenePath) {
		fs.copyFileSync(place, scenePath);
		const bin = place.replace(/\.json$/, ".bin");
		if (fs.existsSync(bin)) fs.copyFileSync(bin, scenePath.replace(/\.json$/, ".bin"));
	}
	else exportScene(place, scenePath, o);
	if (o.cmd === "shot") {
		await shoot(scenePath, o, outDir);
	} else if (o.cmd === "open") {
		const v = "0.170.0";
		const json = fs.readFileSync(scenePath, "utf8").replaceAll("</", "<\\/");
		const render = fs.readFileSync(path.join(ROOT, "web", "render.js"), "utf8");
		const materials = fs.readFileSync(path.join(ROOT, "web", "materials.js"), "utf8");
		// One file to share: render code inlined as data URLs, three.js from a CDN.
		const enc = (s) => "data:text/javascript;base64," + Buffer.from(s).toString("base64");
		const renderInline = render.replace('"./materials.js"', JSON.stringify(enc(materials)).replace(/"/g, '"'));
		const binFile = scenePath.replace(/\.json$/, ".bin");
		const binData = fs.existsSync(binFile) ? "data:application/octet-stream;base64," + fs.readFileSync(binFile).toString("base64") : "";
		const html = pageHtml(`https://cdn.jsdelivr.net/npm/three@${v}`, enc(renderInline), json).replace(
			'<script id="scene"',
			`<script>window.PLACEVIEW_BIN = ${JSON.stringify(binData)};</script>\n<script id="scene"`
		);
		const file = path.join(outDir, `${name}.html`);
		fs.writeFileSync(file, html);
		console.log(file);
	} else usage();
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
