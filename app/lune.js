// Runs the Lune scripts that read and write Roblox files.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { ROOT } from "./render.js";

export class NoLune extends Error {}

export const fileName = (name, or) => name.replace(/[^\w -]+/g, "").trim() || or;

let lune;
export function findLune() {
	if (lune) return lune;
	const exe = process.platform === "win32" ? "lune.exe" : "lune";
	for (const c of [process.env.PLACEVIEW_LUNE, "lune", path.join(os.homedir(), ".rokit", "bin", exe)])
		if (c && spawnSync(c, ["--version"]).status === 0) return (lune = c);
	throw new NoLune("Lune isn't installed. Get it from lune-org.github.io/docs, then try again.");
}

export function runLune(args, timeout) {
	return new Promise((resolve, reject) => {
		const p = spawn(findLune(), args, { cwd: ROOT, stdio: ["ignore", "ignore", "pipe"], timeout });
		let err = "";
		p.stderr.on("data", (d) => (err = (err + d).slice(-4000)));
		p.on("error", reject);
		p.on("close", (code, signal) => (code === 0 ? resolve() : reject(Object.assign(new Error(err || "Lune stopped"), { lune: true, slow: signal !== null }))));
	});
}

export async function inTemp(fn) {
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

// A copy of a place, with numbered things taken out and models put in.
export const swapPlace = (source, kind, swap) =>
	inTemp(async (dir) => {
		const [input, job, output] = [path.join(dir, "place" + kind), path.join(dir, "swap.json"), path.join(dir, "out" + kind)];
		fs.writeFileSync(input, source);
		fs.writeFileSync(job, JSON.stringify(swap));
		await runLune(["run", "lune/swap", input, job, output], 120000);
		return fs.readFileSync(output);
	});

// A Roblox file as { scene, bin }. With seconds, its scripts first run for that long in the fake engine.
export const readPlace = (bytes, kind, seconds = 0) =>
	inTemp(async (dir) => {
		const [input, output] = [path.join(dir, "file" + kind), path.join(dir, "scene.json")];
		fs.writeFileSync(input, bytes);
		await runLune(["run", "lune/export", input, output, ...(seconds ? ["--run", String(seconds)] : [])], seconds ? 180000 : 90000);
		const scene = JSON.parse(fs.readFileSync(output, "utf8"));
		const bin = output.replace(/\.json$/, ".bin");
		return { scene, bin: scene.bin && fs.existsSync(bin) && fs.readFileSync(bin) };
	});
