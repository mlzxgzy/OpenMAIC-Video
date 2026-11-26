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
const V = join(ROOT, '.course-media/course-WPWyAH5eDjP_/videos');
const OUT = join(ROOT, 'docs/gs2026/deliver');

const chapters = {
  2: {
    id: 'LINUX-M2-CH02',
    title: '第2章 用户、权限与文件访问控制',
    videos: [
      ['2.1 用户与组管理.mp4', 'LINUX-M2-CH02-VIDEO-2.1-用户与组管理.mp4'],
      ['2.2 文件权限、ACL 与特殊权限.mp4', 'LINUX-M2-CH02-VIDEO-2.2-文件权限、ACL 与特殊权限.mp4'],
      ['2.3 sudo 细粒度授权与 PAM AppArmor.mp4', 'LINUX-M2-CH02-VIDEO-2.3-sudo与PAM-AppArmor.mp4'],
      ['2.4-用户权限与sudo实操.mp4', 'LINUX-M2-CH02-LAB-2.4-用户权限与sudo实操.mp4'],
    ],
    docs: [
      ['2-用户权限与文件访问控制-培训手册.docx', '01-教学资源包/手册/LINUX-M2-CH02-MANUAL-V1.0.docx'],
      ['2-用户权限与文件访问控制-培训手册.pdf', '01-教学资源包/手册/LINUX-M2-CH02-MANUAL-V1.0.pdf'],
      ['2-用户权限与文件访问控制-实训任务书.docx', '02-实训资源包/任务书/LINUX-M2-CH02-TASKBOOK-V1.0.docx'],
      ['2-用户权限与文件访问控制-实训任务书.pdf', '02-实训资源包/任务书/LINUX-M2-CH02-TASKBOOK-V1.0.pdf'],
      ['2-用户权限与文件访问控制-试题册.docx', '02-实训资源包/试题册/LINUX-M2-CH02-EXAM-V1.0.docx'],
      ['2-用户权限与文件访问控制-试题册.pdf', '02-实训资源包/试题册/LINUX-M2-CH02-EXAM-V1.0.pdf'],
      ['2-用户权限与文件访问控制-题库.xlsx', '02-实训资源包/题库/LINUX-M2-CH02-QUIZ-V1.0.xlsx'],
      ['2-用户权限与文件访问控制-评分细则.xlsx', '02-实训资源包/评分细则/LINUX-M2-CH02-SCORING-V1.0.xlsx'],
    ],
    env: [
      ['env/gs2026-linux-lab-V1.0.tar.gz', '03-在线实验环境/LINUX-M2-CH02-LAB-ENV-V1.0.tar.gz'],
      ['env/gs2026-linux-lab-V1.0.tar.gz.sha256', '03-在线实验环境/LINUX-M2-CH02-LAB-ENV-V1.0.tar.gz.sha256'],
    ],
    envDocs: [
      ['scripts/gs2026/env/deploy.md', '03-在线实验环境/deploy.md'],
      ['scripts/gs2026/env/network.md', '03-在线实验环境/network.md'],
      ['scripts/gs2026/env/reset.sh', '03-在线实验环境/reset.sh'],
    ],
  },
};

const chapter = Number(process.argv[2] ?? 2);
const spec = chapters[chapter];
if (!spec) { console.error(`unknown chapter ${chapter}`); process.exit(1); }
const packDir = join(OUT, `GS2026-${spec.id}-V1.0`);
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
