#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")" && pwd)"
v8="${V8:-$HOME/devel/v8-upstream/v8}"
linux="${LINUX:-$HOME/devel/linux-upstream}"
port="${PORT:-4710}"

cd "$root/web"
pnpm install --silent
node build.js

cd "$root"
XDG_CACHE_HOME="${XDG_CACHE_HOME:-$HOME/.cache/exodon-4701}" exec cargo run --release -- "$v8" "$linux" "$port"
