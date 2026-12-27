// Playwright's own Chromium first, then the Chrome or Edge already on the computer, each with the graphics card and without.
export async function launch(chromium) {
	let first;
	for (const channel of [undefined, "chrome", "msedge"])
		for (const args of [["--use-angle=default", "--enable-gpu-rasterization", "--ignore-gpu-blocklist"], ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]])
			try {
				return await chromium.launch({ args, ...(channel && { channel }) });
			} catch (e) {
				first ||= e;
			}
	throw first;
}
