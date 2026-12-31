#!/bin/sh
# Runs the shared Rust core against the desktop's real RemoteService,
# ChatViewHub and relay over loopback TLS 1.3.
set -eu
MOBILE="$(cd "$(dirname "$0")/.." && pwd)"
HOOT_DIR="$(cd "$MOBILE/.." && pwd)"
export HOOT_REPO="$HOOT_DIR"
export HOOT_INTEROP_JITI="$HOOT_DIR/node_modules/.bin/jiti"
export HOOT_INTEROP_HARNESS="$MOBILE/scripts/interop/harness.ts"
cd "$MOBILE/core"
cargo test --test interop_cli -- --nocapture --test-threads=1
