#!/usr/bin/env bash
# Compile valence-core to WebAssembly and place the package where the web app imports it.
set -euo pipefail
source "$HOME/.cargo/env" 2>/dev/null || true
cd "$(dirname "$0")/.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/.cache/valence-target}"
OUT=apps/web/src/wasm/pkg
wasm-pack build crates/valence-core --target web --release --out-dir "../../$OUT" --out-name valence_core
# the generated package is part of the repo so the web app builds without a Rust toolchain
rm -f "$OUT/.gitignore" "$OUT/package.json" "$OUT/README.md"
mkdir -p apps/web/public/wasm
cp "$OUT/valence_core_bg.wasm" apps/web/public/wasm/valence_core_bg.wasm
ls -l "$OUT" apps/web/public/wasm
