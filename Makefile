IN ?= ./cli.js
PREV ?= baselines/last/graph.json
STAMP := $(shell date +%Y%m%d_%H%M%S)
OUTDIR := versions/$(STAMP)

all: pipeline

beautify: node_modules
	bash scripts/00_beautify.sh $(IN)

split:
	node scripts/10_split.js work/cli.beauty.js work/chunks

fingerprint:
	@rm -rf work/clean
	node scripts/20_fingerprint_and_clean.js work/chunks work/clean/src

bundle:fingerprint
	node scripts/25_make_index.js work/clean/src work/clean/index.js
	npx esbuild work/clean/index.js --bundle --format=esm --platform=node --legal-comments=none --tree-shaking=true --outfile=work/clean/bundle.js
	npx prettier --parser babel --write work/clean/bundle.js

graph:
	node scripts/30_build_graph.js work/clean/src work/graph.json

diff:
	node scripts/40_diff_graphs.js $(PREV) work/graph.json work/report.json
	node scripts/50_render_report.js work/report.json
	bash scripts/60_cli_semantic_snapshot.sh work/cli-help

pipeline: beautify split fingerprint graph diff
	mkdir -p $(OUTDIR)
	cp -r work $(OUTDIR)/work
	cp work/report.md $(OUTDIR)/report.md
	@echo "Output: $(OUTDIR)"

