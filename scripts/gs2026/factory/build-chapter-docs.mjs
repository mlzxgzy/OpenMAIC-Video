#!/usr/bin/env node
/**
 * 单章文档工厂：按章号生成「培训手册 / 实训任务书 / 题库 / 试题册 / 评分细则」，
 * DOCX 用生成器产出，PDF 用 LibreOffice headless 同源转换。
 *
 * 用法：
 *   node scripts/gs2026/factory/build-chapter-docs.mjs --chapter 2
 *   node scripts/gs2026/factory/build-chapter-docs.mjs --all    # 只报告每章缺哪些内容 JSON
 *
 * 约定（换章只改 JSON）：
 *   scripts/gs2026/handbook/chapter<N>.json
 *   scripts/gs2026/taskbook/chapter<N>.json
 *   scripts/gs2026/quiz/chapter<N>.json
 *   scripts/gs2026/scoring/chapter<N>.json
 * 产物写入 docs/gs2026/samples/<N>-<章标题>-<类别>.{docx,pdf,xlsx}
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const SAMPLES = join(ROOT, 'docs/gs2026/samples');
const spec = JSON.parse(readFileSync(join(ROOT, 'scripts/gs2026/chapters/linux-m2.json'), 'utf8'));

const kinds = [
  { key: 'handbook', label: '培训手册', content: 'handbook', ext: 'docx', pdf: true, script: 'scripts/gs2026/handbook/build.mjs', node: true },
  { key: 'taskbook', label: '实训任务书', content: 'taskbook', ext: 'docx', pdf: true, script: 'scripts/gs2026/taskbook/build.mjs', node: true },
  { key: 'quiz', label: '题库', content: 'quiz', ext: 'xlsx', pdf: false, script: 'scripts/gs2026/quiz/build.py', node: false, arg: '--data' },
  { key: 'scoring', label: '评分细则', content: 'scoring', ext: 'xlsx', pdf: false, script: 'scripts/gs2026/scoring/build.py', node: false, arg: '--content' },
  { key: 'exam', label: '试题册', content: 'quiz', ext: 'docx', pdf: true, script: 'scripts/gs2026/exam/build.mjs', node: true }
];

function chapterByNo(n) {
  const ch = spec.chapters.find((c) => Number(c.code.split('-')[1]) === n);
  if (!ch) throw new Error(`unknown chapter ${n} (module ${spec.name})`);
  return ch;
}

function slugOf(n) {
  // 章标题去掉「第N章 」前缀，作为文件名主干
  return chapterByNo(n).title.replace(/^第\d+章\s*/, '');
}

function contentPath(kind, n) {
  return join(ROOT, `scripts/gs2026/${kind}/chapter${n}.json`);
}

function run(cmd, args) {
  execFileSync(cmd, args, { cwd: ROOT, stdio: 'inherit' });
}

function convertPdf(docx) {
  // 独立 LibreOffice profile，避免上一次转换的锁让 soffice 启动失败
  const profile = join(ROOT, '.tmp/lo-profile');
  mkdirSync(profile, { recursive: true });
  run('soffice', [`-env:UserInstallation=file://${profile}`, '--headless', '--convert-to', 'pdf', '--outdir', SAMPLES, docx]);
  return docx.replace(/\.docx$/, '.pdf');
}

function buildChapter(n) {
  const slug = slugOf(n);
  const results = [];
  for (const kind of kinds) {
    const content = contentPath(kind.content, n);
    const out = join(SAMPLES, `${n}-${slug}-${kind.label}.${kind.ext}`);
    if (!existsSync(content)) {
      results.push({ kind: kind.label, status: 'missing-content', content: content.slice(ROOT.length + 1) });
      continue;
    }
    const script = join(ROOT, kind.script);
    if (kind.node) run(process.execPath, [script, '--content', content, '--out', out]);
    else run('python3', [script, kind.arg ?? '--content', content, '--out', out]);
    let bytes = existsSync(out) ? statSync(out).size : 0;
    let pdfBytes = null;
    if (kind.pdf && existsSync(out)) {
      const pdf = convertPdf(out);
      pdfBytes = existsSync(pdf) ? statSync(pdf).size : 0;
    }
    results.push({ kind: kind.label, status: 'ok', out: out.slice(ROOT.length + 1), bytes, pdfBytes });
  }
  return { n, title: chapterByNo(n).title, results };
}

const argv = process.argv.slice(2);
const get = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };

if (argv.includes('--all')) {
  for (const ch of spec.chapters) {
    const n = Number(ch.code.split('-')[1]);
    const missing = kinds.filter((k) => !existsSync(contentPath(k.content, n))).map((k) => k.label);
    console.log(`${ch.code}\t${ch.title}\t${missing.length ? '缺: ' + missing.join('/') : '内容 JSON 齐全'}`);
  }
  process.exit(0);
}

const chapter = Number(get('--chapter') ?? 2);
const { title, results } = buildChapter(chapter);
console.log(`\n${title}`);
for (const r of results) {
  if (r.status === 'ok') console.log(`  ✅ ${r.kind}\t${r.out}\t${r.bytes} B${r.pdfBytes ? ` / PDF ${r.pdfBytes} B` : ''}`);
  else console.log(`  — ${r.kind}\t缺内容 JSON: ${r.content}`);
}
const missing = results.filter((r) => r.status !== 'ok').length;
if (missing) console.log(`\n${missing} 类内容 JSON 尚未编写；补齐后可重复执行本命令。`);
