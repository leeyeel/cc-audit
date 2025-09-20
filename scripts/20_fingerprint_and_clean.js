// scripts/20_fingerprint_and_clean.js
// 读取 fingerprints/*.json 与 work/chunks/chunks.json，按 hit/residual 采用不同策略分类 third_party / first_party

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const CHUNKS_DIR = process.argv[2] || 'work/chunks';
const OUT_DIR = process.argv[3] || 'work/clean/src';

// ---------- 环境变量开关（可按需调整） ----------
const RESIDUAL_STRONG_ONLY = process.env.CC_RESIDUAL_STRONG === '0' ? false : true;
// residual 强证据阈值（仅 hash/license），满足即 third_party
const RESIDUAL_MIN_SCORE = Number(process.env.CC_RESIDUAL_MIN_SCORE || 0.90);

// hit 的综合计分阈值（hash/license/symbols/启发式都可计分）
const HIT_MIN_SCORE = Number(process.env.CC_HIT_MIN_SCORE || 0.70);

// 是否启用启发式（仅对 hit 生效；residual 默认不启用）
const ENABLE_HEURISTIC_FOR_HIT = process.env.CC_HIT_HEURISTIC === '0' ? false : true;

// 允许 symbols 作为证据的最小命中比（命中的 symbols / 配置 symbols 数量）
const SYMBOLS_MIN_RATIO = Number(process.env.CC_SYMBOLS_MIN_RATIO || 0.5);

// 可选白/黑名单（逗号分隔，支持简单子串匹配在文件名与内容上）
const WHITELIST_PATTERNS = (process.env.CC_WHITELIST || '').split(',').filter(Boolean);
const BLACKLIST_PATTERNS = (process.env.CC_BLACKLIST || '').split(',').filter(Boolean);

// 可选 overrides 文件（JSON: { "chunk_0001.js": "third_party" | "first_party" }）
const OVERRIDES_FILE = process.env.CC_OVERRIDES || 'work/overrides.json';

// ---------- 工具 ----------
function sha256(s) { return crypto.createHash('sha256').update(s).digest('hex'); }
function safeReadJSON(p, d = null) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } }
function fileExists(p) { try { fs.accessSync(p); return true; } catch { return false; } }

function fuzzyMatch(str, pats) {
  if (!pats?.length) return false;
  return pats.some(p => {
    if (!p) return false;
    try {
      if (p.startsWith('/') && p.endsWith('/')) {
        const re = new RegExp(p.slice(1, -1), 'i');
        return re.test(str);
      }
      return str.toLowerCase().includes(p.toLowerCase());
    } catch { return false; }
  });
}

function loadFingerprints(dir = 'fingerprints') {
  if (!fileExists(dir)) return [];
  return fs.readdirSync(dir)
    .filter(f => f.endsWith('.json'))
    .map(f => ({ file: f, ...safeReadJSON(path.join(dir, f), {}) }))
    .filter(x => x && x.name);
}
const FPs = loadFingerprints();

function matchFingerprint(codeStr) {
  const digest = sha256(codeStr);
  let best = { matched: false, via: null, score: 0, lib: null, detail: {} };

  for (const fp of FPs) {
    if (Array.isArray(fp.hashes) && fp.hashes.includes(digest)) {
      return { matched: true, via: 'hash', score: 1.0, lib: fp.name, detail: { file: fp.file } };
    }

    if (fp.licenseRegex) {
      try {
        const re = new RegExp(fp.licenseRegex, 'i');
        if (re.test(codeStr)) {
          return { matched: true, via: 'license', score: 0.95, lib: fp.name, detail: { file: fp.file } };
        }
      } catch { /* ignore bad regex */ }
    }

    if (Array.isArray(fp.symbols) && fp.symbols.length) {
      const hits = fp.symbols.reduce((n, sym) => n + (codeStr.includes(sym) ? 1 : 0), 0);
      const ratio = hits / fp.symbols.length;
      if (ratio >= SYMBOLS_MIN_RATIO) {
        const sc = 0.70 + 0.20 * Math.min(1, (ratio - SYMBOLS_MIN_RATIO) / (1 - SYMBOLS_MIN_RATIO));
        if (sc > best.score) {
          best = { matched: true, via: 'symbols', score: sc, lib: fp.name, detail: { hits, total: fp.symbols.length } };
        }
      }
    }
  }
  return best;
}

function heuristicScore(codeStr) {
  const idCount = (codeStr.match(/[A-Za-z_]\w+/g) || []).length;
  const amd = /typeof\s+define\s*===\s*['"]function['"]/.test(codeStr) || /define\s*\(\s*\[/.test(codeStr);
  const cjs = /module\.exports\s*=/.test(codeStr);
  const lic = /copyright|license|MIT|Apache|BSD|ISC|ICU/i.test(codeStr);
  let score = 0;
  if (amd && idCount > 3000) score = Math.max(score, 0.75);
  if (cjs && lic) score = Math.max(score, 0.72);
  return score;
}

const CHUNKS_META = safeReadJSON(path.join(CHUNKS_DIR, 'chunks.json'), { items: [] });
const KIND_BY_FILE = new Map();
for (const it of CHUNKS_META.items || []) {
  if (it?.file && it?.kind) KIND_BY_FILE.set(it.file, it.kind);
}

const OVERRIDES = fileExists(OVERRIDES_FILE) ? safeReadJSON(OVERRIDES_FILE, {}) : {};

fs.mkdirSync(OUT_DIR, { recursive: true });
const manifest = [];

for (const f of fs.readdirSync(CHUNKS_DIR).filter(x => x.endsWith('.js'))) {
  const p = path.join(CHUNKS_DIR, f);
  const s = fs.readFileSync(p, 'utf8');
  const kind = KIND_BY_FILE.get(f) || 'hit'; // 没有 chunks.json 时，兼容为 hit

  if (OVERRIDES[f] === 'third_party' || OVERRIDES[f] === 'first_party') {
    const label = OVERRIDES[f];
    manifest.push({ file: f, kind, sha256: sha256(s), label, via: 'override', score: 1.0 });
    if (label === 'first_party') fs.writeFileSync(path.join(OUT_DIR, f), s);
    continue;
  }

  if (fuzzyMatch(f, WHITELIST_PATTERNS) || fuzzyMatch(s, WHITELIST_PATTERNS)) {
    manifest.push({ file: f, kind, sha256: sha256(s), label: 'first_party', via: 'whitelist', score: 1.0 });
    fs.writeFileSync(path.join(OUT_DIR, f), s);
    continue;
  }
  if (fuzzyMatch(f, BLACKLIST_PATTERNS) || fuzzyMatch(s, BLACKLIST_PATTERNS)) {
    manifest.push({ file: f, kind, sha256: sha256(s), label: 'third_party', via: 'blacklist', score: 1.0 });
    continue;
  }

  const fp = matchFingerprint(s);

  if (kind === 'hit') {
    let score = fp.score || 0;
    let via = fp.via || null;
    let lib = fp.lib || null;
    let detail = fp.detail || {};

    if (ENABLE_HEURISTIC_FOR_HIT) {
      const hs = heuristicScore(s);
      if (hs > score) { score = hs; via = 'heuristic'; lib = null; detail = {}; }
    }

    const label = score >= HIT_MIN_SCORE ? 'third_party' : 'first_party';
    manifest.push({
      file: f, kind, sha256: sha256(s), label,
      fp: fp.matched ? { lib, via: fp.via, score: fp.score, detail } : null,
      via, score
    });
    if (label === 'first_party') fs.writeFileSync(path.join(OUT_DIR, f), s);
    continue;
  }

  if (kind === 'residual') {
    let label = 'first_party';
    let via = null;
    let score = 0;

    if (RESIDUAL_STRONG_ONLY) {
      if (fp.via === 'hash' || fp.via === 'license') {
        label = fp.score >= RESIDUAL_MIN_SCORE ? 'third_party' : 'first_party';
        via = fp.via; score = fp.score;
      } else {
        label = 'first_party'; via = 'residual-strong-only'; score = 0;
      }
    } else {
      const eff = (fp.via === 'hash' || fp.via === 'license') ? fp.score :
                  (fp.via === 'symbols' ? Math.min(fp.score, 0.85) : 0);
      label = eff >= Math.max(RESIDUAL_MIN_SCORE, 0.85) ? 'third_party' : 'first_party';
      via = fp.via || null; score = eff;
    }

    manifest.push({
      file: f, kind, sha256: sha256(s), label,
      fp: fp.matched ? { lib: fp.lib, via: fp.via, score: fp.score, detail: fp.detail } : null,
      via, score
    });
    if (label === 'first_party') fs.writeFileSync(path.join(OUT_DIR, f), s);
    continue;
  }

  const label = fp.via ? (fp.score >= HIT_MIN_SCORE ? 'third_party' : 'first_party') : 'first_party';
  manifest.push({ file: f, kind, sha256: sha256(s), label, via: fp.via, score: fp.score });
  if (label === 'first_party') fs.writeFileSync(path.join(OUT_DIR, f), s);
}

fs.writeFileSync('work/manifest.json', JSON.stringify(manifest, null, 2));
console.log(`first_party: ${manifest.filter(m => m.label==='first_party').length}, third_party: ${manifest.filter(m => m.label==='third_party').length}`);
console.log(`residual_strong_only=${RESIDUAL_STRONG_ONLY} hit_min_score=${HIT_MIN_SCORE} residual_min_score=${RESIDUAL_MIN_SCORE}`);

