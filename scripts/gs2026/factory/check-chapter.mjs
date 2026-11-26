#!/usr/bin/env node
/**
 * 章节交付物覆盖检查：按章节列出「条目 / 操作片 / 手册 / 任务书 / 题库 / 评分 / 试题册 / 环境 / 交付包」是否齐备。
 * 用法: node scripts/gs2026/factory/check-chapter.mjs [--json]
 * 只读检查，不触发生成。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const SPEC = join(ROOT, 'scripts/gs2026/chapters/linux-m2.json');
const SAMPLES = join(ROOT, 'docs/gs2026/samples');
const IMPORT = join(ROOT, 'docs/gs2026/import');
const LABSPEC = join(ROOT, 'scripts/gs2026/terminal-video');
const DELIVER = join(ROOT, 'docs/gs2026/deliver');
const ENV = join(SAMPLES, 'env');

const spec = JSON.parse(readFileSync(SPEC, 'utf8'));
const samples = existsSync(SAMPLES) ? readdirSync(SAMPLES) : [];
const has = (p) => existsSync(p);
const sampleOf = (n, suffix) => samples.some((f) => f.startsWith(`${n}-`) && f.endsWith(suffix));

function chapterRow(ch) {
  const n = Number(ch.code.split('-')[1]);
  const pad = String(n).padStart(2, '0');
  const checks = {
    条目: [`chapter${n}.json`, `M2-${n}.json`, `M2-M2-${n}.json`].some((f) => has(join(IMPORT, f))),
    操作片: samples.some((f) => f.endsWith('.mp4') && (f.startsWith(`${n}.`) || f.startsWith(`M2-${n}`))),
    操作spec: has(join(LABSPEC, `chapter${n}-lab.json`)),
    手册: sampleOf(n, '-培训手册.docx') && sampleOf(n, '-培训手册.pdf'),
    任务书: sampleOf(n, '-实训任务书.docx') && sampleOf(n, '-实训任务书.pdf'),
    试题册: sampleOf(n, '-试题册.docx') && sampleOf(n, '-试题册.pdf'),
    题库: sampleOf(n, '-题库.xlsx'),
    评分: sampleOf(n, '-评分细则.xlsx'),
    环境: has(ENV) && readdirSync(ENV).some((f) => f.endsWith('.tar.gz')), // 六章共用同一 Linux 实验镜像
    交付包: has(join(DELIVER, `GS2026-LINUX-M2-CH${pad}-V1.0`))
  };
  return { chapter: ch.code, title: ch.title, units: ch.units.length, ...checks };
}

const rows = spec.chapters.map(chapterRow);
if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ module: spec.name, rows }, null, 2));
  process.exit(0);
}

const cols = ['chapter', 'units', '条目', '操作片', '操作spec', '手册', '任务书', '试题册', '题库', '评分', '环境', '交付包'];
const mark = (v) => (typeof v === 'boolean' ? (v ? '✅' : '—') : String(v));
console.log('| ' + cols.join(' | ') + ' |\n|' + cols.map(() => '---').join('|') + '|');
for (const r of rows) console.log('| ' + cols.map((c) => mark(r[c])).join(' | ') + ' |');

const done = rows.filter((r) => r['交付包']).length;
const full = rows.filter((r) => ['条目', '操作片', '手册', '任务书', '试题册', '题库', '评分', '交付包'].every((k) => r[k])).length;
console.log(`\n共 ${rows.length} 章：${full} 章齐套，${done} 章已打包含`)
