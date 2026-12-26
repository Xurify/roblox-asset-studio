// Claude through the official SDK. The key is read from the environment and never logged.
import Anthropic from "@anthropic-ai/sdk";
import { BuildError } from "./ai.js";

export const DEFAULT_MODEL = "claude-opus-5-6";
export const hasKey = (env = process.env) => Boolean(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN);

const FALLBACK = /^claude-(opus-5|fable-5)/;

export function liveClient(env = process.env, anthropic = new Anthropic()) {
	const model = env.ASSET_STUDIO_MODEL || DEFAULT_MODEL;
	const effort = env.ASSET_STUDIO_EFFORT || "medium";
	return {
		model,
		async next({ system, tools, messages, signal, onTool }) {
			const request = {
				model,
				max_tokens: 64000,
				system,
				tools: tools.map((t) => ({ ...t, eager_input_streaming: true })),
				messages,
				output_config: { effort },
				cache_control: { type: "ephemeral" },
				// If a safety check declines a harmless description, another model gets a try in the same request.
				...(FALLBACK.test(model) && { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }),
			};
			try {
				const stream = anthropic.beta.messages.stream(request, { signal });
				stream.on("streamEvent", (e) => e.type === "content_block_start" && e.content_block.type === "tool_use" && onTool?.(e.content_block.name));
				return await stream.finalMessage();
			} catch (e) {
				if (e instanceof Anthropic.APIUserAbortError) throw new BuildError("Stopped");
				if (e instanceof Anthropic.AuthenticationError) throw new BuildError("Claude didn't accept the API key. Check ANTHROPIC_API_KEY and restart.");
				if (e instanceof Anthropic.NotFoundError) throw new BuildError(`There is no model called ${model}. Check ASSET_STUDIO_MODEL.`);
				if (e instanceof Anthropic.RateLimitError) throw new BuildError("Claude is busy with this key's other work. Try again in a minute.");
				if (e instanceof Anthropic.APIConnectionError) throw new BuildError("Couldn't reach Claude. Check the internet connection.");
				if (e instanceof Anthropic.APIError) throw new BuildError(`Claude answered with an error (${e.status ?? "unknown"}). Try again.`);
				throw e;
			}
		},
	};
}
