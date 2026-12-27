// A real look over stdio, the way an AI app sees it: the pictures must not be blank.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { findLune } from "../app/lune.js";
import { listExamples } from "../app/recorded.js";

const root = path.resolve(import.meta.dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-smoke-"));
const client = new Client({ name: "smoke", version: "1" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(root, "bin", "mcp.mjs")], env: { ...process.env, ASSET_STUDIO_HOME: tmp } }));
try {
	const cottage = listExamples().find((e) => e.slug === "cottage");
	const steps = cottage.turns.flat().filter((b) => Array.isArray(b) && b[0] !== "name_model").map(([tool, input]) => ({ ...input, tool }));
	const made = await client.callTool({ name: "build", arguments: { name: "Cottage", steps } });
	const model = made.content[0].text.match(/^Model ([^:]+):/)[1];
	const seen = await client.callTool({ name: "look", arguments: { model } });
	assert.ok(!seen.isError, seen.content[0].text);
	const sizes = seen.content.filter((c) => c.type === "image").map((c) => Buffer.from(c.data, "base64").length);
	assert.ok(sizes.length >= 4 && sizes.every((s) => s > 20000), `blank pictures: ${sizes}`);
	const place = path.join(tmp, "town.rbxl");
	const town = spawnSync(findLune(), ["run", "tests/make-town", place], { cwd: root, encoding: "utf8" });
	assert.equal(town.status, 0, town.stderr);
	const look = await client.callTool({ name: "add_game_look", arguments: { name: "Town", file: place, seconds: 2 } });
	assert.ok(!look.isError, look.content[0].text);
	const views = look.content.filter((c) => c.type === "image").map((c) => Buffer.from(c.data, "base64").length);
	assert.ok(views.length >= 1 && views.every((s) => s > 10000), `blank town: ${views}`);
	assert.match(look.content[0].text, /Colors in the pictures/);
	const photo = path.join(root, "docs", "pictures", "area", "market-built.jpg");
	const seen2 = await client.callTool({ name: "add_game_look", arguments: { name: "Photo", pictures: [photo] } });
	assert.match(seen2.content[0].text, /Colors in the pictures, with the game's light on them: #/);
	console.log(`${sizes.length} pictures, ${sizes.join(", ")} bytes`);
} finally {
	await client.close();
	fs.rmSync(tmp, { recursive: true, force: true });
}
