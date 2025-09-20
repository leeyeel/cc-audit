
#!/usr/bin/env bash
set -euo pipefail

IN="${1:-./cli.js}"
PREV="${2:-baselines/last/graph.json}"

echo "[0] Beautify"
bash scripts/00_beautify.sh "$IN"

echo "[1] Split"
node scripts/10_split.js work/cli.beauty.js work/chunks

echo "[2] Fingerprint & Clean"
node scripts/20_fingerprint_and_clean.js work/chunks work/clean/src

echo "[3] Bundle (first-party only)"
node scripts/25_make_index.js work/clean/src work/clean/index.js
npx esbuild work/clean/index.js --bundle --format=esm --platform=node --legal-comments=none --tree-shaking=true --outfile=work/clean/bundle.js
npx prettier --parser babel --write work/clean/bundle.js >/dev/null

echo "[4] Build Graph"
node scripts/30_build_graph.js work/clean/src work/graph.json

if [ -f "$PREV" ]; then
  echo "[5] Diff with baseline"
  node scripts/40_diff_graphs.js "$PREV" work/graph.json work/report.json
  node scripts/50_render_report.js work/report.json
else
  echo "[5] Baseline not found: $PREV"
  cp work/graph.json baselines/last/graph.json || true
  echo "Saved current graph as new baseline."
fi

echo "[6] CLI semantic snapshot"
bash scripts/60_cli_semantic_snapshot.sh work/cli-help

STAMP=$(date +"%Y%m%d_%H%M%S")
OUTDIR="versions/$STAMP"
mkdir -p "$OUTDIR"
cp -r work "$OUTDIR/"
[ -f work/report.md ] && cp work/report.md "$OUTDIR/"
echo "Output -> $OUTDIR"
