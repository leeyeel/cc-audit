// scripts/25_make_index.js
import fs from 'node:fs';
import path from 'node:path';

const SRC = process.argv[2] || 'work/clean/src';
const OUT = process.argv[3] || 'work/clean/index.js';

const files = (fs.existsSync(SRC) ? fs.readdirSync(SRC) : [])
  .filter(f => f.endsWith('.js'))
  .sort((a, b) => a.localeCompare(b)); // 稳定顺序，便于可重复构建

const lines = [
  '// auto-generated entry that imports all first-party chunks (side-effect only)',
  ...files.map(f => `import './src/${f}';`)
];

fs.writeFileSync(OUT, lines.join('\n'));
console.log(`entry -> ${OUT} (${files.length} modules)`);

