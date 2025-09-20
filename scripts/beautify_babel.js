
import fs from 'node:fs';
import { parse } from '@babel/parser';
import generate from '@babel/generator';

const input = process.argv[2];
const output = process.argv[3];
if (!input || !output) {
  console.error('Usage: node scripts/beautify_babel.js <in> <out>');
  process.exit(1);
}

const code = fs.readFileSync(input, 'utf8');
const ast = parse(code, {
  sourceType: 'module',
  plugins: [
    'importAssertions',
    'dynamicImport',
    'classProperties',
    'classPrivateProperties',
    'classPrivateMethods',
    'optionalChaining',
    'nullishCoalescingOperator',
    'topLevelAwait'
  ],
  errorRecovery: true,
  allowReturnOutsideFunction: true
});

const out = generate.default(ast, {
  comments: true,
  compact: false,
  retainLines: false
}).code;

fs.writeFileSync(output, out);
console.log(`Babel reprint -> ${output}`);
