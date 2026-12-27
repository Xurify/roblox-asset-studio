#!/usr/bin/env node
// asset-studio: opens Roblox files and builds models from a description, in a page on this machine.
//   node bin/studio.mjs [--port 4173]
import { createServer } from "../app/server.mjs";
import { hasKey } from "../app/live.js";
import { closeRenderer } from "../app/render.js";

const i = process.argv.indexOf("--port");
const wanted = i > 0 ? Number(process.argv[i + 1]) : Number(process.env.PORT) || 4173;
const server = createServer();
let tries = 0;
server.on("error", (e) => {
	if (e.code === "EADDRINUSE" && i < 0 && tries++ < 10) return server.listen(wanted + tries, "127.0.0.1");
	console.error(e.code === "EADDRINUSE" ? `Port ${wanted} is in use. Pick another with --port.` : e.message);
	process.exit(1);
});
server.on("listening", () => {
	console.log(`Asset Studio: http://localhost:${server.address().port}`);
	if (!hasKey()) console.log("ANTHROPIC_API_KEY isn't set, so only the recorded examples can build here. To build without a key, use Claude Code: see README.md.");
});
server.listen(wanted, "127.0.0.1");
for (const s of ["SIGINT", "SIGTERM"])
	process.on(s, async () => {
		await closeRenderer().catch(() => {});
		process.exit(0);
	});
