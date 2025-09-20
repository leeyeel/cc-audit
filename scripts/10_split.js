// scripts/10_split.js

import fs from 'node:fs';
import path from 'node:path';
import { parse } from '@babel/parser';
import _traverse from '@babel/traverse';
const traverse = _traverse.default ?? _traverse;

const LARGE_LITERAL_SIZE = Number(process.env.CC_LARGE_LITERAL_SIZE || 12000); 
const MIN_RESIDUAL_BYTES = Number(process.env.CC_MIN_RESIDUAL_BYTES || 128);  
const INPUT = process.argv[2] || 'work/cli.beauty.js';
const OUTDIR = process.argv[3] || 'work/chunks';

fs.mkdirSync(OUTDIR, { recursive: true });
const code = fs.readFileSync(INPUT, 'utf8');

const ast = parse(code, {
  sourceType: 'unambiguous',
  plugins: [
    'classProperties',
    'dynamicImport',
    'optionalChaining',
    'nullishCoalescingOperator',
    'topLevelAwait',
  ],
  errorRecovery: true,
  allowReturnOutsideFunction: true,
});

function stmtRange(pathLike) {
  const stmt = pathLike.getStatementParent?.() ? pathLike.getStatementParent() : pathLike;
  const node = stmt.node ?? pathLike.node;
  const { start, end } = node;
  if (start == null || end == null) return null;
  return { start, end };
}

const rawHits = []; // {start,end,heuristic}
traverse(ast, {
  CallExpression(p) {
    const rng = stmtRange(p);
    if (!rng) return;

    const { start, end } = rng;
    const preview = code.slice(start, Math.min(end, start + 500));

    // webpack
    if (/webpack(Jsonp|Chunk)/.test(preview)) {
      rawHits.push({ ...rng, heuristic: 'webpack' });
      return;
    }

    // UMD/Rollup 模式
    if (/\(function\s*\(global,\s*factory\)/.test(preview)) {
      rawHits.push({ ...rng, heuristic: 'umd' });
      return;
    }

    // 通用 IIFE：函数自执行且函数体很大
    const whole = code.slice(start, end);
    if (/\(function\b/.test(preview) && /\)\([\s\S]*\)$/.test(whole) && whole.length > LARGE_LITERAL_SIZE) {
      rawHits.push({ ...rng, heuristic: 'iife-large' });
      return;
    }

    // AMD/SystemJS 可选（提高召回）
    if (/define\s*\(\s*\[/.test(preview)) {
      rawHits.push({ ...rng, heuristic: 'amd-define' });
      return;
    }
    if (/System\.register\s*\(/.test(preview)) {
      rawHits.push({ ...rng, heuristic: 'systemjs' });
      return;
    }
  },

  // 3.2 巨型字面量（模块表/资源表常见形态）
  ObjectExpression(p) {
    const n = p.node;
    const size = (n.end ?? 0) - (n.start ?? 0);
    if (size > LARGE_LITERAL_SIZE) {
      const rng = stmtRange(p);
      if (rng) rawHits.push({ ...rng, heuristic: 'big-object' });
    }
  },
  ArrayExpression(p) {
    const n = p.node;
    const size = (n.end ?? 0) - (n.start ?? 0);
    if (size > LARGE_LITERAL_SIZE) {
      const rng = stmtRange(p);
      if (rng) rawHits.push({ ...rng, heuristic: 'big-array' });
    }
  },
});

// 4) 合并/去重：保证互不重叠，保留启发式标签（合并时聚合）
rawHits.sort((a, b) => a.start - b.start || a.end - b.end);
const mergedHits = [];
for (const seg of rawHits) {
  const last = mergedHits[mergedHits.length - 1];
  if (!last || seg.start > last.end) {
    mergedHits.push({ ...seg, heuristics: [seg.heuristic] });
  } else {
    // 重叠则扩展并合并 heuristic
    last.end = Math.max(last.end, seg.end);
    if (!last.heuristics.includes(seg.heuristic)) last.heuristics.push(seg.heuristic);
  }
}

// 5) 预生成“顶层语句边界索引”，用于 residual 对齐
const stmtBoundaries = [];
for (const s of ast.program.body) {
  if (s.start != null && s.end != null) {
    stmtBoundaries.push([s.start, s.end]);
  }
}
stmtBoundaries.sort((a, b) => a[0] - b[0]);

function snapToStmt(start, end) {
  // 将任意 [start,end) 对齐到覆盖这些顶层语句的最小区间
  if (!stmtBoundaries.length) return { start, end };
  let s = start, e = end;

  // 找到第一个 起点 >= start 的语句，向前对齐到该语句起点
  for (const [bs, be] of stmtBoundaries) {
    if (be <= start) continue;
    if (bs <= start && start < be) { s = bs; break; }
    if (start <= bs) { s = bs; break; }
  }
  // 找到最后一个 终点 <= end 的语句，向后对齐到该语句终点
  for (let i = stmtBoundaries.length - 1; i >= 0; i--) {
    const [bs, be] = stmtBoundaries[i];
    if (bs >= end) continue;
    if (bs < end && end <= be) { e = be; break; }
    if (be <= end) { e = be; break; }
  }
  s = Math.max(0, Math.min(s, code.length));
  e = Math.max(s, Math.min(e, code.length));
  return { start: s, end: e };
}

// 6) 生成 residual（补集），并按语句边界“吸附”
const residuals = [];
let cursor = 0;
for (const h of mergedHits) {
  if (h.start > cursor) {
    const snapped = snapToStmt(cursor, h.start);
    if (snapped.end - snapped.start >= MIN_RESIDUAL_BYTES) {
      residuals.push({ ...snapped, heuristic: 'residual' });
    }
  }
  cursor = Math.max(cursor, h.end);
}
if (cursor < code.length) {
  const snapped = snapToStmt(cursor, code.length);
  if (snapped.end - snapped.start >= MIN_RESIDUAL_BYTES) {
    residuals.push({ ...snapped, heuristic: 'residual' });
  }
}

// 7) 输出最终区间（hit 在前、residual 在后），并写文件
const finalRanges = [
  ...mergedHits.map(x => ({ start: x.start, end: x.end, kind: 'hit', heuristics: x.heuristics })),
  ...residuals.map(x => ({ start: x.start, end: x.end, kind: 'residual', heuristics: ['residual'] })),
].sort((a, b) => a.start - b.start);

let sumLen = 0;
finalRanges.forEach((r, i) => {
  const slice = code.slice(r.start, r.end);
  const outfile = path.join(OUTDIR, `chunk_${String(i).padStart(4, '0')}.js`);
  fs.writeFileSync(outfile, slice);
  sumLen += slice.length;
  r.file = path.basename(outfile);
  r.size = slice.length;
});

// 8) 统计 & 元信息
const meta = {
  totalHits: mergedHits.length,
  totalResiduals: residuals.length,
  totalRanges: finalRanges.length,
  fileBytes: code.length,
  writtenBytes: sumLen,
  coverage: Number((sumLen / code.length).toFixed(6)),
};
fs.writeFileSync(path.join(OUTDIR, 'chunks.json'), JSON.stringify({ meta, items: finalRanges }, null, 2));
console.log(JSON.stringify(meta, null, 2));

