#!/usr/bin/env node
/**
 * 交付包验收器：按标书要求核查一个已打好的交付包目录。
 * 用法: node scripts/gs2026/pack/verify-pack.mjs [packDir] [--report out.md]
 * 默认检查 docs/gs2026/deliver/GS2026-LINUX-M2-CH02-V1.0。
 *
 * 检查项：
 *  1. 00-清单与校验/{交付清单.csv,SHA256SUMS,目录结构说明.md} 存在，SHA256SUMS 自校验通过
 *  2. 视频：MP4 均为 1920x1080、h264、有音轨
 *  3. 文档：DOCX 为合法 zip、PDF 以 %PDF 开头、XLSX 为合法 zip
 *  4. 双格式：每份 DOCX 有同名 PDF；题库/评分各一份 XLSX
 *  5. 目录与命名符合 GS2026-<ID>-V1.0 约定
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const argv = process.argv.slice(2);
let packArg = null;
let reportPath = null;
for (let i = 0; i < argv.length; i += 1) {
  if (argv[i] === '--report') { reportPath = resolve(argv[i + 1]); i += 1; }
  else if (!argv[i].startsWith('--') && !packArg) packArg = argv[i];
}
const packDir = resolve(packArg ?? join(ROOT, 'docs/gs2026/deliver/GS2026-LINUX-M2-CH02-V1.0'));

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
const files = existsSync(packDir) ? walk(packDir) : [];
const rel = (p) => relative(packDir, p);
const has = (p) => files.includes(join(packDir, p));
const hasDir = (p) => { const d = join(packDir, p); return existsSync(d) && statSync(d).isDirectory(); };
const results = [];
const add = (ok, name, detail) => results.push({ ok, name, detail });

// 1. 清单与校验
const manifestDir = '00-清单与校验';
const sumsPath = join(packDir, manifestDir, 'SHA256SUMS');
let sumsOk = false;
let sumsDetail = 'missing';
if (existsSync(sumsPath)) {
  try {
    execFileSync('sha256sum', ['-c', `${manifestDir}/SHA256SUMS`], { cwd: packDir, stdio: 'pipe' });
    sumsOk = true;
    sumsDetail = 'all entries verified';
  } catch (error) {
    sumsDetail = String(error.stdout ?? error.message).trim().split('\n').slice(-3).join(' | ');
  }
}
add(existsSync(packDir), 'pack 目录存在', packDir);
add(has(`${manifestDir}/交付清单.csv`), '交付清单.csv', '');
add(sumsOk, 'SHA256SUMS 校验', sumsDetail);
add(has(`${manifestDir}/目录结构说明.md`), '目录结构说明.md', '');

// 2. 视频
const videos = files.filter((f) => f.endsWith('.mp4'));
add(videos.length > 0, '包含视频', `${videos.length} 条`);
for (const video of videos) {
  let ok = false;
  let detail = '';
  try {
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', video], { encoding: 'utf8' }));
    const v = probe.streams.find((s) => s.codec_type === 'video');
    const a = probe.streams.find((s) => s.codec_type === 'audio');
    ok = Boolean(v && v.width === 1920 && v.height === 1080 && v.codec_name === 'h264' && a);
    detail = v ? `${v.width}x${v.height} ${v.codec_name}${a ? ' + ' + a.codec_name : ' 无音轨'}` : 'no video stream';
  } catch (error) {
    detail = String(error.message).split('\n')[0];
  }
  add(ok, `视频规格 ${rel(video)}`, detail);
}

// 3/4. 文档格式与双格式
const docx = files.filter((f) => f.endsWith('.docx'));
const pdf = files.filter((f) => f.endsWith('.pdf'));
const xlsx = files.filter((f) => f.endsWith('.xlsx'));
add(docx.length >= 3, 'DOCX 数量', `${docx.length} 份`);
add(pdf.length >= 3, 'PDF 数量', `${pdf.length} 份`);
add(xlsx.length >= 2, 'XLSX 数量', `${xlsx.length} 份`);
for (const d of docx) {
  const bytes = readFileSync(d);
  add(bytes[0] === 0x50 && bytes[1] === 0x4b, `DOCX 合法 ${rel(d)}`, 'PK zip header');
  add(pdf.includes(d.replace(/\.docx$/, '.pdf')), `DOCX 有同名 PDF ${rel(d)}`, '');
}
for (const x of xlsx) {
  const bytes = readFileSync(x);
  add(bytes[0] === 0x50 && bytes[1] === 0x4b, `XLSX 合法 ${rel(x)}`, 'PK zip header');
}
for (const p of pdf) add(readFileSync(p).subarray(0, 5).toString() === '%PDF-', `PDF 合法 ${rel(p)}`, '');

// 5. 命名与目录约定
const packName = packDir.split('/').pop();
add(/^GS2026-.+-V1\.0$/.test(packName), '包目录命名', packName);
add(hasDir('01-教学资源包'), '一级目录 01-教学资源包', '');
add(hasDir('02-实训资源包'), '一级目录 02-实训资源包', '');
add(hasDir('03-在线实验环境'), '一级目录 03-在线实验环境', '');
const envPack = files.filter((f) => f.endsWith('.tar.gz'));
add(envPack.length > 0, '环境包', envPack.map(rel).join(', ') || 'missing');
add(files.some((f) => f.endsWith('.tar.gz.sha256')), '环境包 SHA-256', '');

const failed = results.filter((r) => !r.ok);
const lines = [
  `# ${packName} 验收报告`,
  '',
  `- 生成时间：${new Date().toISOString()}`,
  `- 检查项：${results.length}，通过 ${results.length - failed.length}，失败 ${failed.length}`,
  '',
  '| 结果 | 检查项 | 说明 |',
  '|---|---|---|',
  ...results.map((r) => `| ${r.ok ? '✅' : '❌'} | ${r.name} | ${String(r.detail).replaceAll('|', '/')} |`)
];
const report = lines.join('\n') + '\n';
console.log(report);
if (reportPath) writeFileSync(reportPath, report);
process.exit(failed.length ? 1 : 0);
