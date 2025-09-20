#!/usr/bin/env bash
set -euo pipefail

IN="${1:-./cli.js}"
OUT_DIR="${2:-./work}"
mkdir -p "$OUT_DIR"

npx terser "$IN" --module --ecma 2022 --comments all --format beautify -o "$OUT_DIR/cli.beauty.js" 

npx prettier --parser babel --write "$OUT_DIR/cli.beauty.js"
