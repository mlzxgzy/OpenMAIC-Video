#!/usr/bin/env node
/**
 * 把 docs/gs2026/deliver/M*-CH* 同步到 /data1 四模块章节目录，并重建根清单/校验。
 * 用法：node scripts/gs2026/pack/sync-data1.mjs [--dry]
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const DEST = '/data1/012工作/2611-网管课程内容';
const DRY = process.argv.includes('--dry');
const MODULES = [
  { key: 'M1', dir: 'Windows', label: 'Windows Server 系统管理（M1）' },
  { key: 'M2', dir: 'Linux', label: 'Linux 系统管理（M2）' },
  { key: 'M3', dir: '网络构建（Cisco）', label: '网络构建（Cisco）' },
  { key: 'M4', dir: '网络排错（华为）', label: '网络排错（华为 VRP）' },
];
const sha256 = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const fmt = (f) => { const e = extname(f).toLowerCase(); return e === '.mp4' ? 'MP4' : e === '.pdf' ? 'PDF' : e === '.pptx' ? 'PPTX' : e === '.docx' ? 'DOCX' : e === '.xlsx' ? 'XLSX' : e === '.csv' ? 'CSV' : e.slice(1).toUpperCase(); };
const walk = (dir) => { const out = []; for (const name of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, name.name); if (name.isDirectory()) out.push(...walk(p)); else out.push(p); } return out.sort(); };

if (!DRY) execFileSync('rsync', ['-a', `${DEST}/`, `${DEST}.bak-preview/`], { stdio: 'inherit' });

let total = 0;
for (const m of MODULES) {
  for (let n = 1; n <= 7; n += 1) {
    const nn = String(n).padStart(2, '0');
    const pack = join(ROOT, 'docs/gs2026/deliver', `${m.key}-CH${nn}`);
    if (!existsSync(pack)) continue;
    const chapters = readdirSync(join(DEST, m.dir)).filter((d) => d.startsWith(`第${n}章`));
    if (chapters.length !== 1) { console.error(`chapter dir mismatch ${m.dir} 第${n}章: ${chapters}`); process.exit(3); }
    const target = join(DEST, m.dir, chapters[0]);
    if (!DRY) execFileSync('rsync', ['-a', '--delete', `${pack}/`, `${target}/`], { stdio: 'inherit' });
    total += 1;
    console.log(`${DRY ? '[dry] ' : ''}${m.key}-CH${nn} -> ${relative(DEST, target)}`);
  }
}

if (DRY) process.exit(0);

// 根清单：模块目录下所有文件
const rows = [];
for (const m of MODULES) {
  const modRoot = join(DEST, m.dir);
  for (const f of walk(modRoot)) {
    const rel = relative(DEST, f);
    const parts = rel.split('/');
    rows.push([m.label, parts[1], rel, fmt(f), statSync(f).size, sha256(f)]);
  }
}
const header = '模块,章,文件,格式,字节数,SHA-256';
const csv = [header, ...rows.map((r) => r.join(','))].join('\n') + '\n';
writeFileSync(join(DEST, '00-交付清单.csv'), csv);
// SHA256SUMS：模块目录文件 + 根文件（不含 SHA256SUMS 自身）
const files = [...rows.map((r) => r[2])];
for (const name of ['00-交付清单.csv', '00-模块总览.md', '目录结构说明.md']) {
  if (existsSync(join(DEST, name))) files.push(name);
}
files.sort();
writeFileSync(join(DEST, 'SHA256SUMS'), files.map((f) => `${sha256(join(DEST, f))}  ${f}`).join('\n') + '\n');
console.log(`synced ${total} chapters; root rows ${rows.length}, sums ${files.length}`);
