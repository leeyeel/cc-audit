import fs from 'node:fs';

const report = JSON.parse(fs.readFileSync(process.argv[2] || 'work/report.json', 'utf8'));
const manifest = fs.existsSync('work/manifest.json') ? JSON.parse(fs.readFileSync('work/manifest.json','utf8')) : null;

function sec(title){ return `\n## ${title}\n`; }

let md = `# Claude Code 代码差异报告\n\n生成时间：${new Date(report.generatedAt || Date.now()).toLocaleString()}\n`;
md += sec('摘要');
md += `- 新增模块：${report.summary.added}\n- 移除模块：${report.summary.removed}\n- 变更模块：${report.summary.changed}\n`;

if (manifest) {
  const fp = manifest.reduce((acc,m)=>{ acc[m.label]=(acc[m.label]||0)+1; return acc; },{});
  md += `- 块分类（first/third party）：${JSON.stringify(fp)}\n`;
}

md += sec('新增模块');
for (const id of report.added.slice(0,50)) md += `- ${id}\n`;
if (report.added.length>50) md += `... 共 ${report.added.length} 项\n`;

md += sec('移除模块');
for (const id of report.removed.slice(0,50)) md += `- ${id}\n`;
if (report.removed.length>50) md += `... 共 ${report.removed.length} 项\n`;

md += sec('变更详情（前50）');
for (const c of report.changed.slice(0,50)) {
  md += `### ${c.id}\n`;
  if (c.funcChanged?.length) md += `- 函数结构变更：${c.funcChanged.join(', ')}\n`;
  md += `- 导出：${c.exportsBefore.join(', ')} → ${c.exportsAfter.join(', ')}\n`;
  md += `- 依赖：${c.importsBefore.join(', ')} → ${c.importsAfter.join(', ')}\n`;
}

fs.writeFileSync('work/report.md', md);
console.log('report -> work/report.md');

