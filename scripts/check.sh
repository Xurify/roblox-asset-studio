#!/usr/bin/env bash
# Format, lint and test. `bash scripts/check.sh --render` also renders the test scene in headless Chromium.
set -uo pipefail
export PATH="$HOME/.rokit/bin:$PATH"
cd "$(dirname "$0")/.." || exit 1
fail=0
step() {
	local name="$1" out
	shift
	if out=$("$@" 2>&1); then
		echo "ok   $name"
	else
		echo "FAIL $name"
		echo "$out" | tail -30
		fail=1
	fi
}
step format stylua --check lune tests
step lint selene lune tests
step specs lune run tests/run
if [ "${1:-}" = "--render" ]; then
	step render node tests/render-smoke.mjs
fi
[ "$fail" -eq 0 ] && echo "CHECK PASSED" || echo "CHECK FAILED"
exit "$fail"
