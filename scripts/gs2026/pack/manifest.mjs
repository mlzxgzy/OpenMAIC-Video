#!/usr/bin/env node
// 交付清单生成器：扫描样章产物，生成 交付清单.csv、SHA256SUMS 与 目录结构说明.md
// 用法：node scripts/gs2026/pack/manifest.mjs --root docs/gs2026/samples --module M2 --chapter 2
import { readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, resolve } from 'node:path';

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const root = resolve(args.root ?? 'docs/gs2026/samples');
const moduleCode = args.module ?? 'M2';
const chapter = args.chapter ?? '2';
const version = args.version ?? 'V1.0';

const DESC = [
  [/培训手册\.docx$/, '培训手册（可编辑）', 'DOCX'],
  [/培训手册\.pdf$/, '培训手册（定稿）', 'PDF'],
  [/实训任务书\.docx$/, '实训任务书（可编辑）', 'DOCX'],
  [/实训任务书\.pdf$/, '实训任务书（定稿）', 'PDF'],
  [/试题册\.docx$/, '试题册（可编辑）', 'DOCX'],
  [/试题册\.pdf$/, '试题册（定稿）', 'PDF'],
  [/题库\.xlsx$/, '题库（Excel，含答案与解析）', 'XLSX'],
  [/评分细则\.xlsx$/, '分步评分细则', 'XLSX'],
  [/\.mp4$/, '实训操作视频（1080P MP4）', 'MP4'],
  [/\.tar\.gz$/, '在线实验环境镜像（容器）', 'TAR.GZ'],
  [/\.sha256$/, '镜像校验值', 'SHA256'],
  [/deploy\.md$/, '环境部署说明', 'MD'],
  [/network\.md$/, '网络与账号规划', 'MD'],
  [/README\.md$/, '样例说明', 'MD'],
];

function describe(name) {
  for (const [re, label, fmt] of DESC) if (re.test(name)) return { label, fmt };
  return { label: name, fmt: name.split('.').pop()?.toUpperCase() ?? 'FILE' };
}

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

const SKIP = new Set(['交付清单.csv', 'SHA256SUMS', '目录结构说明.md']);
const files = walk(root).sort().filter((f) => !SKIP.has(relative(root, f).split('\\').join('/')));
const rows = [];
const sums = [];
for (const file of files) {
  const buf = readFileSync(file);
  const hash = createHash('sha256').update(buf).digest('hex');
  const rel = relative(root, file).split('\\').join('/');
  const { label, fmt } = describe(rel);
  rows.push({
    module: moduleCode,
    chapter,
    name: rel,
    deliverable: label,
    format: fmt,
    version,
    bytes: statSync(file).size,
    sha256: hash,
  });
  sums.push(`${hash}  ${rel}`);
}

const esc = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const csv = ['模块,章,文件,交付物,格式,版本,字节数,SHA-256']
  .concat(rows.map((r) => [r.module, r.chapter, r.name, r.deliverable, r.format, r.version, r.bytes, r.sha256].map(esc).join(',')))
  .join('\n');
writeFileSync(join(root, '交付清单.csv'), csv + '\n');
writeFileSync(join(root, 'SHA256SUMS'), sums.join('\n') + '\n');

const tree = ['# 目录结构说明', '', `模块：${moduleCode}　章：${chapter}　版本：${version}`, '', '```', `docs/gs2026/samples/`]
  .concat(rows.map((r) => `  ${r.name}  (${r.format}, ${(r.bytes / 1024).toFixed(0)} KB)`))
  .concat(['```', '', '校验：`sha256sum -c SHA256SUMS`；清单：`交付清单.csv`。'])
  .join('\n');
writeFileSync(join(root, '目录结构说明.md'), tree + '\n');

console.log(`[manifest] ${rows.length} files -> 交付清单.csv / SHA256SUMS / 目录结构说明.md`);
for (const r of rows) console.log(`  ${r.name}  ${r.format}  ${(r.bytes / 1024).toFixed(0)}KB`);
