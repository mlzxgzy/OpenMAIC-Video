#!/usr/bin/env node
/**
 * 生成单章「交付包」：按标书目录结构组织 DOCX/PDF/MP4/XLSX/环境包 + 清单 + 校验。
 * 用法: node scripts/gs2026/pack/sample-pack.mjs [chapter]
 * 默认 chapter=2，产物在 docs/gs2026/deliver/。
 */
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const S = join(ROOT, 'docs/gs2026/samples');

const registry = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'chapters.json'), 'utf8'));
const chapters = registry.chapters;
const chaptersDir = join(ROOT, 'docs/gs2026/deliver');

if (process.argv.includes('--list')) {
  for (const [no, spec] of Object.entries(chapters)) console.log(`${no}\t${spec.id}\t${spec.title}\t${spec.docs.length} docs, ${spec.videos.length} videos`);
  process.exit(0);
}

const chapter = Number(process.argv[2] ?? 2);
const spec = chapters[String(chapter)];
if (!spec) {
  console.error(`unknown chapter ${chapter}; registered: ${Object.keys(chapters).join(', ')} (see scripts/gs2026/pack/chapters.json)`);
  process.exit(1);
}
const V = join(ROOT, '.course-media', spec.courseId ?? 'course-WPWyAH5eDjP_', 'videos');
const packDir = join(chaptersDir, `GS2026-${spec.id}-V1.0`);
rmSync(packDir, { recursive: true, force: true });
mkdirSync(packDir, { recursive: true });

const rows = [];
const copied = [];
function copy(src, relDest, category, version) {
  const dest = join(packDir, relDest);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
  copied.push(dest);
  const bytes = statSync(dest).size;
  const hash = createHash('sha256').update(readFileSync(dest)).digest('hex');
  rows.push({ module: 'Linux 系统管理', chapter: spec.title, category, file: relDest, version, bytes, sha256: hash });
}

for (const [src, dest] of spec.videos) copy(join(V, src), `01-教学资源包/视频/${dest}`, '教学视频', 'V1.0');
for (const [src, dest] of spec.docs) copy(join(S, src), dest, dest.includes('MANUAL') ? '培训手册' : dest.includes('TASKBOOK') ? '实训任务书' : dest.includes('EXAM') ? '试题册' : dest.includes('QUIZ') ? '题库' : '评分细则', 'V1.0');
for (const [src, dest] of spec.env) copy(join(S, src), dest, '在线实验环境', 'V1.0');
for (const [src, dest] of spec.envDocs) copy(join(ROOT, src), dest, '在线实验环境', 'V1.0');

// 清单 CSV
const csv = ['模块,章节,类别,文件,版本,字节数,SHA-256'];
for (const r of rows) csv.push([r.module, r.chapter, r.category, r.file, r.version, r.bytes, r.sha256].map((v) => String(v).replaceAll(',', '，')).join(','));
mkdirSync(join(packDir, '00-清单与校验'), { recursive: true });
writeFileSync(join(packDir, '00-清单与校验/交付清单.csv'), csv.join('\n') + '\n');

// SHA256SUMS（相对交付包根）
const sums = rows.map((r) => `${r.sha256}  ${r.file}`).join('\n') + '\n';
writeFileSync(join(packDir, '00-清单与校验/SHA256SUMS'), sums);

// 目录结构说明
const tree = [`# ${spec.id} 交付包目录结构`, '', '```', `GS2026-${spec.id}-V1.0/`];
const dirs = [...new Set(copied.map((p) => dirname(p).slice(packDir.length + 1)))].sort();
for (const d of dirs) tree.push(`├─ ${d}/`);
tree.push('└─ 00-清单与校验/（交付清单.csv、SHA256SUMS、目录结构说明.md）', '```', '', '校验方式：`sha256sum -c 00-清单与校验/SHA256SUMS`（在交付包根目录执行）。');
writeFileSync(join(packDir, '00-清单与校验/目录结构说明.md'), tree.join('\n') + '\n');

console.log(`packed ${rows.length} files -> ${packDir}`);
console.log(`total ${(rows.reduce((n, r) => n + r.bytes, 0) / 1048576).toFixed(1)} MB`);
