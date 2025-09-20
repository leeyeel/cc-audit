#!/usr/bin/env bash
set -euo pipefail
OUT="${1:-work/cli-help}"
mkdir -p "$OUT"

CLAUDE="${CLAUDE_CMD:-claude}"

$CLAUDE --help > "$OUT/root.txt" 2>&1 || true

for sub in run init auth login config analyze bench help
do
  $CLAUDE "$sub" --help > "$OUT/$sub.txt" 2>&1 || true
done
