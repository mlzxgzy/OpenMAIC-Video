#!/usr/bin/env node
/** 对比修复前后扫描结果，写 docs/gs2026/deck-doctor/report.md */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './lib.mjs';

const before = JSON.parse(readFileSync(join(ROOT, '.tmp/doctor/scan-before.json'), 'utf8'));
const after = JSON.parse(readFileSync(join(ROOT, '.tmp/doctor/scan-after.json'), 'utf8'));
const fix = JSON.parse(readFileSync(join(ROOT, '.tmp/doctor/fix.json'), 'utf8'));

const KINDS = [
  'out-of-page',
  'text-spill-box',
  'text-spill-card',
  'loose-box',
  'code-clip-y',
  'code-clip-x',
];
const sum = (scan, k) => scan.decks.reduce((a, d) => a + (d.counts[k] || 0), 0);
const total = (scan) => KINDS.reduce((a, k) => a + sum(scan, k), 0);

const lines = [];
lines.push('# PPT Doctor 修复报告');
lines.push('');
lines.push(`- 生成：${new Date().toISOString()}`);
lines.push(`- deck：${before.decks.length} → ${after.decks.length}`);
lines.push(`- 自动修复动作：${fix.stats.fixed}；未解决：${fix.stats.unresolved}`);
lines.push('');
lines.push('## 问题数（渲染级实测）');
lines.push('');
lines.push('| 类型 | 修复前 | 修复后 | 变化 |');
lines.push('|---|---|---|---|');
for (const k of KINDS) {
  const b = sum(before, k);
  const a = sum(after, k);
  lines.push(`| ${k} | ${b} | ${a} | ${b - a >= 0 ? '−' : '+'}${Math.abs(b - a)} |`);
}
lines.push(
  `| **合计** | **${total(before)}** | **${total(after)}** | **${total(before) - total(after)}** |`,
);
lines.push('');

const byKey = new Map(before.decks.map((d) => [`${d.module}:${d.unit}`, d]));
lines.push('## 逐单元（修复前 → 修复后）');
lines.push('');
lines.push('| 模块 | 单元 | 页 | 修复前 | 修复后 | 剩余明细 |');
lines.push('|---|---|---|---|---|---|');
for (const a of after.decks) {
  const b = byKey.get(`${a.module}:${a.unit}`);
  if (!b) continue;
  const remain =
    Object.entries(a.counts)
      .filter(([, v]) => v)
      .map(([k, v]) => `${k} ${v}`)
      .join('，') || '—';
  lines.push(`| ${a.module} | ${a.unit} | ${a.pageCount} | ${b.total} | ${a.total} | ${remain} |`);
}
lines.push('');
if (fix.unresolved.length) {
  lines.push('## 未解决（需人工或重做）');
  lines.push('');
  for (const u of fix.unresolved.slice(0, 60)) {
    lines.push(
      `- ${u.unit || u.stageId}${u.scene != null ? ` p${u.scene + 1}` : ''} ${u.id || ''} ${u.kind || ''} — ${u.reason || ''}`,
    );
  }
  lines.push('');
}
lines.push('## 修复动作分布');
lines.push('');
const byFix = new Map();
for (const d of fix.stats.details) if (d.fix) byFix.set(d.fix, (byFix.get(d.fix) || 0) + 1);
for (const [k, v] of [...byFix.entries()].sort((x, y) => y[1] - x[1])) lines.push(`- ${k}: ${v}`);

mkdirSync(join(ROOT, 'docs/gs2026/deck-doctor'), { recursive: true });
writeFileSync(join(ROOT, 'docs/gs2026/deck-doctor/report.md'), lines.join('\n') + '\n');
console.log(
  `before=${total(before)} after=${total(after)} fixed=${fix.stats.fixed} unresolved=${fix.stats.unresolved}`,
);
