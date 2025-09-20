import fs from 'node:fs';
import path from 'node:path';
import { parse } from '@babel/parser';
import _traverse from '@babel/traverse';
const traverse = _traverse.default ?? _traverse;
import crypto from 'node:crypto';

const srcDir = process.argv[2] || 'work/clean/src';
const out = process.argv[3] || 'work/graph.json';

function shashFunction(fnPath) {
  const types = [];
  fnPath.traverse({ enter(p) { types.push(p.node.type); } });
  return crypto.createHash('sha256').update(types.join('|')).digest('hex');
}

const modules = [];
for (const f of fs.readdirSync(srcDir).filter(x => x.endsWith('.js'))) {
  const code = fs.readFileSync(path.join(srcDir, f), 'utf8');
  const ast = parse(code, {
    sourceType: 'unambiguous',
    plugins: ['classProperties', 'dynamicImport', 'optionalChaining', 'nullishCoalescingOperator'],
    errorRecovery: true
  });

  const mod = { id: f, exports: [], imports: [], funcs: [], size: code.length };

  traverse(ast, {
    ImportDeclaration(p){ mod.imports.push(p.node.source.value); },
    ExportNamedDeclaration(p){
      (p.node.specifiers || []).forEach(s => mod.exports.push(s.exported.name));
      if (p.node.declaration && p.node.declaration.declarations) {
        p.node.declaration.declarations.forEach(d => d.id?.name && mod.exports.push(d.id.name));
      }
    },
    ExportDefaultDeclaration(p){ mod.exports.push('default'); },
    FunctionDeclaration(p){
      const name = p.node.id?.name || '<anon>';
      mod.funcs.push({ name, shash: shashFunction(p), loc: (p.node.loc?.end.line ?? 0) - (p.node.loc?.start.line ?? 0) });
    },
    ArrowFunctionExpression(p){
      if (p.parent.type === 'VariableDeclarator' && p.parent.id?.name) {
        mod.funcs.push({ name: p.parent.id.name, shash: shashFunction(p), loc: 0 });
      }
    },
  });

  modules.push(mod);
}

const graph = { modules, computedAt: new Date().toISOString() };
fs.writeFileSync(out, JSON.stringify(graph, null, 2));
console.log(`graph modules: ${modules.length} -> ${out}`);

