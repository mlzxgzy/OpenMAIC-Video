#!/usr/bin/env node
// 课程条目脚手架：把「章-单元」模板数据变成课程台可导入的 items JSON。
//
// 用法：
//   node scripts/gs2026/factory/scaffold.mjs --spec scripts/gs2026/chapters/linux-m2.json --out docs/gs2026/import
//
// 输入 spec 结构：
//   { module, name, chapters: [{ code, title, units: [{ title, objective, topics[], commands[], lab }] }] }
// 输出：
//   <out>/<module>-<chapterCode>.json  单章导入文件
//   <out>/<module>.json                全模块导入文件（合并所有章）
//
// 约定：每个单元生成一条 explain 条目；每章末尾再加一条 lab 条目（终端操作视频）。
// brief 由目标、知识点、关键命令拼成，供生成器直接使用。

import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      args[arg.slice(2)] = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

function explainBrief(chapter, unit) {
  const commands = unit.commands?.slice(0, 8).join('；') ?? '';
  return [
    `${chapter.title}·${unit.title}。`,
    unit.objective ? `目标：${unit.objective}。` : '',
    unit.topics?.length ? `覆盖：${unit.topics.join('、')}。` : '',
    commands ? `关键命令：${commands}。` : '',
    '要求：以真实可复现的命令为主线，代码块给出完整命令与预期输出；',
    '页数 10-12 页；开头一页本节导览，结尾一页常见错误与排查；',
    '术语按 Debian 12 现行版本，避免过时写法（ifconfig、netstat 等）。',
  ]
    .filter(Boolean)
    .join('');
}

function labBrief(chapter) {
  const topics = chapter.units.flatMap((unit) => unit.topics ?? []).slice(0, 4).join('、');
  return `实操：${chapter.title.replace(/^第.+?章\s*/, '')}综合演练。以真实终端完成本章核心操作（${topics}）并逐条验证；录制为终端操作视频，命令与输出必须真实。`;
}

function buildChapterItems(chapter) {
  const items = chapter.units.map((unit) => ({
    title: unit.title,
    kind: 'explain',
    groupLabel: chapter.title,
    brief: explainBrief(chapter, unit),
  }));
  items.push({
    title: `实操：${chapter.title.replace(/^第.+?章\s*/, '')}综合演练`,
    kind: 'lab',
    groupLabel: chapter.title,
    brief: labBrief(chapter),
  });
  return { version: 1, module: chapter.code, chapter: chapter.title, items };
}

const args = parseArgs(process.argv.slice(2));
const specPath = args.spec;
const outDir = args.out ?? 'docs/gs2026/import';
if (!specPath) {
  console.error('用法: node scaffold.mjs --spec <chapters.json> [--out docs/gs2026/import]');
  process.exit(1);
}

const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
if (!Array.isArray(spec.chapters) || spec.chapters.length === 0) {
  console.error('spec 里没有 chapters');
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });

const all = [];
for (const chapter of spec.chapters) {
  if (!chapter.code || !chapter.title || !Array.isArray(chapter.units)) {
    console.error(`章节缺字段: ${JSON.stringify(chapter)?.slice(0, 80)}`);
    process.exit(1);
  }
  const doc = buildChapterItems(chapter);
  const file = path.join(outDir, `${spec.module ?? 'module'}-${chapter.code}.json`);
  fs.writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  all.push(...doc.items);
  console.log(`${file}  ${doc.items.length} 条`);
}

const moduleFile = path.join(outDir, `${spec.module ?? 'module'}.json`);
fs.writeFileSync(
  moduleFile,
  `${JSON.stringify({ version: 1, module: spec.module, name: spec.name, items: all }, null, 2)}\n`,
  'utf8',
);
const explain = all.filter((item) => item.kind === 'explain').length;
console.log(`${moduleFile}  共 ${all.length} 条（讲解 ${explain} / 实操 ${all.length - explain}）`);
