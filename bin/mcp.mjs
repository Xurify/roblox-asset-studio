#!/usr/bin/env node
// asset-studio-mcp: the studio for Claude Code and other AI apps that speak MCP. It needs no API key.
//   claude mcp add --scope user asset-studio -- node /full/path/to/bin/mcp.mjs
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createMcp } from "../app/mcp.js";
import { closeRenderer } from "../app/render.js";

// Standard output belongs to the protocol, so anything a library prints goes to the error stream.
console.log = console.error;

const stop = async () => {
	await closeRenderer().catch(() => {});
	process.exit(0);
};
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, stop);
process.stdin.on("end", stop); // the AI app has closed
await createMcp().connect(new StdioServerTransport());
