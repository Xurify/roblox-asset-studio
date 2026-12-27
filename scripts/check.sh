#!/usr/bin/env bash
# Format, lint and test. `bash scripts/check.sh --render` also renders the test scene in headless Chromium.
set -uo pipefail
export PATH="$HOME/.rokit/bin:$PATH"
cd "$(dirname "$0")/.." || exit 1
fail=0
logs=$(mktemp -d)
trap 'rm -rf "$logs"' EXIT
names=() pids=()
# The steps don't depend on each other, so they run side by side and report in order.
step() {
	local name="$1"
	shift
	"$@" >"$logs/$name" 2>&1 &
	names+=("$name") pids+=($!)
}
step format stylua --check lune tests
step lint selene lune tests
step specs lune run tests/run
step app node --test tests/app.test.mjs
step area node --test tests/area.test.mjs
step mcp node --test tests/mcp.test.mjs
if [ "${1:-}" = "--render" ]; then
	step render node tests/render-smoke.mjs
	step page node tests/page-smoke.mjs
	step area-page node tests/area-page.mjs
	step mcp-look node tests/mcp-smoke.mjs
fi
for i in "${!pids[@]}"; do
	if wait "${pids[$i]}"; then
		echo "ok   ${names[$i]}"
	else
		echo "FAIL ${names[$i]}"
		tail -40 "$logs/${names[$i]}"
		fail=1
	fi
done
[ "$fail" -eq 0 ] && echo "CHECK PASSED" || echo "CHECK FAILED"
exit "$fail"
