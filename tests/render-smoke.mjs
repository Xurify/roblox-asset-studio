// Renders a small saved place end to end and checks the pictures are not blank.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const root = path.resolve(import.meta.dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "placeview-"));
const lune = process.env.PLACEVIEW_LUNE || path.join(os.homedir(), ".rokit", "bin", process.platform === "win32" ? "lune.exe" : "lune");
const place = path.join(tmp, "fixture.rbxl");
const make = spawnSync(lune, ["run", path.join(root, "tests", "make-fixture"), place], { encoding: "utf8" });
if (make.status !== 0) throw new Error(make.stderr || make.stdout);
const r = spawnSync(process.execPath, [path.join(root, "bin", "placeview.mjs"), "shot", place, "--out", tmp, "--views", "overview,top"], { encoding: "utf8" });
if (r.status !== 0) throw new Error(r.stderr || r.stdout);
for (const name of ["overview.jpg", "top.jpg"]) {
	const file = path.join(tmp, name);
	const size = fs.statSync(file).size;
	// A blank 1280x720 JPEG is a few KB; a drawn scene is far bigger.
	if (size < 20000) throw new Error(`${name} looks blank (${size} bytes)`);
	console.log(`${name} ${size} bytes`);
}
fs.rmSync(tmp, { recursive: true, force: true });
