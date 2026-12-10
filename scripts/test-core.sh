#!/usr/bin/env bash
# Run the Rust kernel's tests. Rust lives in WSL; the target dir stays on the Linux side.
set -euo pipefail
source "$HOME/.cargo/env" 2>/dev/null || true
cd "$(dirname "$0")/.."
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/.cache/valence-target}"
cargo test --release -p valence-core "$@"
