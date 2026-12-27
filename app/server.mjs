// The local server: the page, opening files, building with the AI, and the download. Plain Node, this machine only.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { BuildError, runBuild } from "./ai.js";
import { DEFAULT_MODEL, hasKey, liveClient } from "./live.js";
import { measure, palette } from "./look.js";
import { listExamples, recordedClient } from "./recorded.js";
import { MIME, ROOT, THREE_DIR, takePictures } from "./render.js";
import { buildModel, readDoc } from "./recipe.js";
import { partsOf, toScene, validate } from "./spec.js";
import { homeOf, openStore } from "./store.js";
import { sheet } from "./kit/sheet.js";

const MAX_FILE = 200 << 20;
const MAX_JSON = 4 << 20;
const MAX_LOOK = 16 << 20;
const KEPT = 200;

class HttpError extends Error {
	constructor(status, message) {
		super(message);
		this.status = status;
	}
}

let lune;
export function findLune() {
	if (lune) return lune;
	const exe = process.platform === "win32" ? "lune.exe" : "lune";
	for (const c of [process.env.PLACEVIEW_LUNE, "lune", path.join(os.homedir(), ".rokit", "bin", exe)])
		if (c && spawnSync(c, ["--version"]).status === 0) return (lune = c);
	throw new HttpError(500, "Lune isn't installed. Get it from lune-org.github.io/docs, then try again.");
}

function runLune(args, timeout) {
	return new Promise((resolve, reject) => {
		const p = spawn(findLune(), args, { cwd: ROOT, stdio: ["ignore", "ignore", "pipe"], timeout });
		let err = "";
		p.stderr.on("data", (d) => (err = (err + d).slice(-4000)));
		p.on("error", reject);
		p.on("close", (code) => (code === 0 ? resolve() : reject(Object.assign(new Error(err || "Lune stopped"), { lune: true }))));
	});
}

async function inTemp(fn) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "asset-studio-"));
	try {
		return await fn(dir);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
}

export const writeRbxm = (model) =>
	inTemp(async (dir) => {
		const [spec, file] = [path.join(dir, "spec.json"), path.join(dir, "model.rbxm")];
		fs.writeFileSync(spec, JSON.stringify(model));
		await runLune(["run", "lune/model", "write", spec, file], 60000);
		return fs.readFileSync(file);
	});

async function body(req, limit) {
	const chunks = [];
	let size = 0;
	for await (const c of req) {
		if ((size += c.length) > limit) throw new HttpError(413, `That file is over ${limit >> 20} MB.`);
		chunks.push(c);
	}
	return Buffer.concat(chunks);
}

async function json(req, limit = MAX_JSON) {
	try {
		return JSON.parse((await body(req, limit)).toString("utf8"));
	} catch (e) {
		if (e instanceof HttpError) throw e;
		throw new HttpError(400, "That request isn't valid JSON.");
	}
}

export function createServer({ client, examplePause = 90, rounds = 2, pictures = takePictures, env = process.env } = {}) {
	const kept = new Map(); // id -> { doc, look } for models, { bin, measured } for opened files
	const store = openStore(homeOf(env));
	let latest;
	const keep = (entry) => {
		const id = randomUUID().slice(0, 8);
		kept.set(id, entry);
		if (kept.size > KEPT) kept.delete(kept.keys().next().value);
		if (entry.doc) latest = id;
		return id;
	};

	const file = (res, full, type) => {
		if (!fs.existsSync(full)) throw new HttpError(404, "Not found");
		res.writeHead(200, { "content-type": type || MIME[path.extname(full)] || "application/octet-stream", "cache-control": "no-cache" });
		res.end(fs.readFileSync(full));
	};
	const send = (res, value) => {
		res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
		res.end(JSON.stringify(value));
	};

	// One JSON object a line: { type: "status" | "model" | "done" | "error", ... }
	async function stream(req, res, work, look) {
		const stop = new AbortController();
		res.on("close", () => stop.abort());
		res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-store" });
		const emit = (e) => {
			if (res.destroyed) return;
			if (e.type === "model") e = { type: "model", scene: toScene(buildModel(e.doc)) };
			res.write(JSON.stringify(e) + "\n");
		};
		try {
			const { doc, said } = await work(emit, stop.signal);
			const model = buildModel(doc);
			const wrong = validate(model);
			if (wrong.length) throw new Error(wrong.slice(0, 3).join("; "));
			emit({ type: "done", id: keep({ doc, look }), doc, scene: toScene(model), parts: partsOf(model).length, said });
		} catch (e) {
			if (!stop.signal.aborted) {
				if (!(e instanceof BuildError)) console.error(e);
				emit({ type: "error", message: e instanceof BuildError ? e.message : "Something went wrong while building. The terminal has the details." });
			}
		}
		res.end();
	}

	async function open(req, url) {
		const name = path.basename(url.searchParams.get("name") || "");
		const kind = name.toLowerCase().match(/\.(rbxl|rbxm|rbxlx|rbxmx)$/)?.[0];
		if (!kind) throw new HttpError(415, "Choose a .rbxl or .rbxm file.");
		const seconds = Math.min(30, Number(url.searchParams.get("run")) || 0);
		const bytes = await body(req, MAX_FILE);
		return inTemp(async (dir) => {
			const [input, output] = [path.join(dir, "file" + kind), path.join(dir, "scene.json")];
			fs.writeFileSync(input, bytes);
			try {
				await runLune(["run", "lune/export", input, output, ...(seconds ? ["--run", String(seconds)] : [])], seconds ? 180000 : 90000);
			} catch (e) {
				if (!e.lune) throw e;
				console.error(e.message);
				throw new HttpError(422, `${name} couldn't be read. It may be damaged, or not a Roblox file.`);
			}
			const scene = JSON.parse(fs.readFileSync(output, "utf8"));
			scene.source = name;
			const bin = output.replace(/\.json$/, ".bin");
			const hasBin = scene.bin && fs.existsSync(bin);
			const id = keep({ bin: hasBin && fs.readFileSync(bin), measured: measure(scene) });
			return { id, scene, bin: hasBin ? `/api/bin/${id}` : null, name, isModel: kind.startsWith(".rbxm"), scripts: scene.stats.scripts || 0, parts: scene.stats.parts };
		});
	}

	const ready = () => client || (hasKey(env) ? (client = liveClient(env)) : null);
	const words = (v) => {
		const t = typeof v === "string" ? v.trim() : "";
		if (!t) throw new HttpError(400, "Describe what to build first.");
		if (t.length > 2000) throw new HttpError(400, "Keep the description under 2,000 characters.");
		return t;
	};
	const needKey = () => {
		if (!ready()) throw new HttpError(409, "Building from your own words needs an ANTHROPIC_API_KEY. Set it and restart.");
		return ready();
	};
	const checked = (raw) => {
		try {
			return readDoc(raw);
		} catch (e) {
			throw new HttpError(400, e.message);
		}
	};

	const jpeg = (v) => {
		if (typeof v !== "string" || !v.startsWith("/9j/") || !/^[A-Za-z0-9+/]+=*$/.test(v)) throw new HttpError(400, "Pictures must be JPEGs.");
		return v;
	};
	// { name, from: id of an opened place, shots: [{ jpeg, pixels: [[r, g, b], ...] }] }
	const addLook = (input) => {
		const name = typeof input.name === "string" ? input.name.trim().slice(0, 60) : "";
		const shots = Array.isArray(input.shots) ? input.shots.slice(0, 4) : [];
		if (!name || !shots.length) throw new HttpError(400, "A game look needs a name and a picture.");
		const pixels = shots.flatMap((s) => (Array.isArray(s?.pixels) ? s.pixels.slice(0, 5000) : [])).filter((c) => Array.isArray(c) && c.length === 3 && c.every(Number.isFinite));
		const saved = store.saveLook({ name, pictures: shots.map((s) => jpeg(s?.jpeg)), seen: palette(pixels.map((c) => [c, 1])), measured: kept.get(input.from)?.measured });
		if (!saved) throw new HttpError(400, "Give the game a name with letters or digits.");
		return { id: saved.id, looks: store.looks() };
	};

	async function handle(req, res) {
		const url = new URL(req.url, "http://localhost");
		const at = `${req.method} ${url.pathname}`;
		// Only this machine's own page may call: a website open in another tab must not spend the key or read files.
		const host = (req.headers.host || "").replace(/:\d+$/, "");
		if (!["localhost", "127.0.0.1", "[::1]"].includes(host)) throw new HttpError(403, "This server only answers on localhost.");
		if (req.method !== "GET" && req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) throw new HttpError(403, "This server only answers its own page.");

		if (at === "GET /") return file(res, path.join(ROOT, "web", "studio.html"));
		if (at === "GET /kit") return file(res, path.join(ROOT, "web", "kit.html"));
		if (at === "GET /favicon.ico") return res.writeHead(204).end();
		if (req.method === "GET" && /^\/(web|three)\//.test(url.pathname)) {
			const [, area, rest] = url.pathname.match(/^\/(web|three)\/(.*)$/);
			const base = area === "web" ? path.join(ROOT, "web") : path.resolve(THREE_DIR);
			const full = path.resolve(base, decodeURIComponent(rest));
			if (!full.startsWith(base + path.sep)) throw new HttpError(404, "Not found");
			return file(res, full);
		}
		if (at === "GET /api/state")
			return send(res, {
				ready: Boolean(ready()),
				model: env.ASSET_STUDIO_MODEL || DEFAULT_MODEL,
				looks: store.looks(),
				examples: listExamples().map((e) => ({ slug: e.slug, title: e.title, prompt: e.prompt, refinements: (e.refinements || []).map((r) => r.prompt) })),
			});
		if (at === "POST /api/looks") return send(res, addLook(await json(req, MAX_LOOK)));
		const pictured = req.method === "GET" && url.pathname.match(/^\/api\/looks\/([^/]+)\/picture$/);
		if (pictured) {
			const found = store.look(decodeURIComponent(pictured[1]));
			if (!found) throw new HttpError(404, "Not found");
			res.writeHead(200, { "content-type": "image/jpeg", "cache-control": "no-cache" });
			return res.end(Buffer.from(found.pictures[0], "base64"));
		}
		if (req.method === "DELETE" && url.pathname.startsWith("/api/looks/")) {
			store.removeLook(decodeURIComponent(url.pathname.slice(11)));
			return send(res, { looks: store.looks() });
		}
		if (at === "GET /api/kit") return send(res, sheet());
		if (at === "POST /api/open") return send(res, await open(req, url));
		if (req.method === "GET" && url.pathname.startsWith("/api/bin/")) {
			const entry = kept.get(url.pathname.slice(9));
			if (!entry?.bin) throw new HttpError(404, "Not found");
			res.writeHead(200, { "content-type": "application/octet-stream" });
			return res.end(entry.bin);
		}
		if (at === "POST /api/make" || at === "POST /api/refine") {
			const input = await json(req);
			const refine = at.endsWith("refine");
			const doc = refine ? checked(input.doc) : undefined;
			if (input.example) {
				const e = listExamples().find((x) => x.slug === input.example);
				const script = refine ? e?.refinements?.[input.step ?? 0] : e;
				if (!script) throw new HttpError(404, "There is no such example.");
				return stream(req, res, (emit, signal) => runBuild({ instruction: script.prompt, doc, client: recordedClient(script.turns, { pause: examplePause }), takePictures: pictures, emit, rounds, signal }));
			}
			const [instruction, live] = [words(input.prompt), needKey()];
			const look = input.look ? store.look(input.look) : undefined;
			if (look === null) throw new HttpError(404, "That game look is gone. Pick another.");
			return stream(req, res, (emit, signal) => runBuild({ instruction, doc, client: live, takePictures: pictures, emit, rounds, signal, look, library: store.objects(look?.id) }), look?.id);
		}
		if (at === "GET /api/model.rbxm") {
			const entry = kept.get(url.searchParams.get("id") || latest);
			if (!entry?.doc) throw new HttpError(404, "Build a model first.");
			const model = buildModel(entry.doc);
			const bytes = await writeRbxm(model);
			if (entry.look || entry.doc.designs) {
				const [shot] = await pictures(toScene(model), ["left"], { width: 720, height: 540 });
				store.accept(entry.look, { name: entry.doc.name, jpeg: shot.jpeg.toString("base64"), designs: entry.doc.designs });
			}
			const name = entry.doc.name.replace(/[^\w -]+/g, "").trim() || "Model";
			res.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="${name}.rbxm"` });
			return res.end(bytes);
		}
		throw new HttpError(404, "Not found");
	}

	return http.createServer((req, res) => {
		handle(req, res).catch((e) => {
			if (!(e instanceof HttpError)) console.error(e);
			if (res.headersSent) return res.end();
			res.writeHead(e.status || 500, { "content-type": "application/json" });
			res.end(JSON.stringify({ message: e instanceof HttpError ? e.message : "Something went wrong. The terminal has the details." }));
		});
	});
}
