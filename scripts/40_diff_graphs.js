import fs from 'node:fs';

const prev = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const curr = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const out  = process.argv[4] || 'work/report.json';

const idx = a => Object.fromEntries(a.modules.map(m => [m.id, m]));

const A = idx(prev), B = idx(curr);
const added = [], removed = [], changed = [];

for (const id of Object.keys(B)) {
  if (!A[id]) added.push(id);
  else {
    const a = A[id], b = B[id];
    const af = Object.fromEntries(a.funcs.map(f => [f.name, f.shash]));
    const bf = Object.fromEntries(b.funcs.map(f => [f.name, f.shash]));
    const funcChanged = [];
    for (const name of new Set([...Object.keys(af), ...Object.keys(bf)])) {
      if (af[name] !== bf[name]) funcChanged.push(name);
    }
    if (funcChanged.length || a.exports.join() !== b.exports.join() || a.imports.join() !== b.imports.join()) {
      changed.push({ id, funcChanged, exportsBefore: a.exports, exportsAfter: b.exports, importsBefore: a.imports, importsAfter: b.imports });
    }
  }
}
for (const id of Object.keys(A)) if (!B[id]) removed.push(id);

const report = { summary: { added: added.length, removed: removed.length, changed: changed.length },
                 added, removed, changed, generatedAt: new Date().toISOString() };

fs.writeFileSync(out, JSON.stringify(report, null, 2));
console.log(`diff -> ${out}`);

