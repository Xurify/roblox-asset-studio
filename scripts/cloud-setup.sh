#!/usr/bin/env bash
# Makes a Linux cloud machine ready for scripts/check.sh: Lune, selene and StyLua, plus the npm packages.
# Usage: bash scripts/cloud-setup.sh
# Rokit looks tools up through the GitHub API, which Claude's cloud sessions refuse for other repositories,
# so the pinned release files are downloaded directly, and each must match the checksum written here.
set -euo pipefail
cd "$(dirname "$0")/.."
bin="$HOME/.rokit/bin"
mkdir -p "$bin"

# get <tool> <repository> <tag> <file> <sha256>
get() {
	[ "$(cat "$bin/.$1" 2>/dev/null)" = "$5" ] && return 0
	local dir
	dir=$(mktemp -d)
	curl --max-time 20 --retry 3 -fsSL -o "$dir/a.zip" "https://github.com/$2/releases/download/$3/$4"
	echo "$5  $dir/a.zip" | sha256sum -c --quiet
	python3 -m zipfile -e "$dir/a.zip" "$dir"
	install -m 755 "$dir/$1" "$bin/$1"
	echo "$5" >"$bin/.$1"
	rm -r "$dir"
}
get lune lune-org/lune v0.11.2 lune-0.11.2-linux-x86_64.zip 319d7ffaca3a0c18ce3bea918f05a9c4d92baec66b9dde4b497d528bdead6b7e &
a=$!
get selene Kampfkarren/selene 0.33.0 selene-0.33.0-linux.zip 713a9c35758e51ca008a00f6fdc2bdfe36504a04212f06e63013fa5a6fe41168 &
b=$!
get stylua JohnnyMorganz/StyLua v2.7.0 stylua-linux-x86_64-musl.zip aabe53d02e8f13a8a105a4d440f0352cb6eb4f22989f337c79bc5ef659277856 &
c=$!
for p in $a $b $c; do wait "$p"; done
for t in lune selene stylua; do echo "$t: $("$bin/$t" --version | head -1)"; done
npm install --no-audit --no-fund
