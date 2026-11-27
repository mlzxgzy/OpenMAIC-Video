#!/usr/bin/env node
// 从全量 import 文件里挑出要生成讲解课件的条目（其余留给操作片）。
// 用法：node scripts/gs2026/factory/select-explain.mjs --in docs/gs2026/import/M3.json --units 1.1,1.3,2.1 --out docs/gs2026/import/M3-explain12.json
import fs from 'node:fs';

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
}

const input = arg('in');
const output = arg('out');
const units = (arg('units') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
if (!input || !output || units.length === 0) {
  console.error('用法: select-explain.mjs --in <module.json> --units 1.1,1.3 --out <subset.json>');
  process.exit(1);
}

const doc = JSON.parse(fs.readFileSync(input, 'utf8'));
const picked = doc.items.filter(
  (item) => item.kind === 'explain' && units.some((unit) => item.title.startsWith(`${unit} `)),
);
const missing = units.filter((unit) => !picked.some((item) => item.title.startsWith(`${unit} `)));
if (missing.length > 0) {
  console.error(`未找到单元：${missing.join(', ')}`);
  process.exit(1);
}
fs.writeFileSync(output, `${JSON.stringify({ ...doc, items: picked }, null, 2)}\n`, 'utf8');
console.log(`${output}  ${picked.length} 条讲解`);
