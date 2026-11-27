#!/usr/bin/env node
/**
 * M3（course-wruUio6BhwTV）七章培训手册：起草 → 技术口径清洗 → 保存 → 渲染 DOCX/PDF。
 *
 * 用法：
 *   node scripts/gs2026/pack/m3-handbooks.mjs              # 缺稿起草 + 清洗 + 渲染
 *   node scripts/gs2026/pack/m3-handbooks.mjs --force      # 全部重新起草
 *   node scripts/gs2026/pack/m3-handbooks.mjs --render-only
 *   node scripts/gs2026/pack/m3-handbooks.mjs --check      # 只做口径检查，不写平台
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const COURSE_ID = 'course-wruUio6BhwTV';
const COOKIE = process.env.COURSE_DESK_COOKIE || 'anonymous_id=b4b00be5-bdec-478f-8d14-3541262bf619';
const BASE = process.env.COURSE_BASE || 'http://127.0.0.1:3000';

const args = {};
for (let i = 2; i < process.argv.length; i += 1) {
  const a = process.argv[i];
  if (a.startsWith('--')) {
    const next = process.argv[i + 1];
    if (next && !next.startsWith('--')) { args[a.slice(2)] = next; i += 1; } else args[a.slice(2)] = true;
  }
}
const only = args.chapter ? Number(args.chapter) : 0;

async function api(path, init = {}) {
  const body = init.body !== undefined && typeof init.body !== 'string' ? JSON.stringify(init.body) : init.body;
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    body,
    headers: { cookie: COOKIE, 'content-type': 'application/json', ...(init.headers || {}) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${init.method || 'GET'} ${path} → ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : {};
}

/** 技术口径清洗：去掉 IOL/IOSv/Linux 等与实验室环境不符的表述。 */
function scrub(markdown) {
  let md = markdown;
  const fixes = [];
  const apply = (re, to, label) => {
    const before = md;
    md = md.replace(re, to);
    if (md !== before) fixes.push(label);
  };
  apply(/Cisco IOS Software, Linux Software \(I86BI_LINUXL2[^)]*\),\s*/g,
    'Cisco IOS Software, vIOS-L2 Software (VIOS-L2-ADVENTERPRISEK9-M), ', 'IOS 镜像名 Linux→vIOS-L2');
  apply(/ROM:\s*Bootstrap program is Linux/g, 'ROM: Bootstrap program is vIOS-L2', 'Bootstrap Linux→vIOS-L2');
  apply(/System image file is "[^"]*"/g, 'System image file is "vios_l2-adventerprisek9-m.bin"', '镜像文件名清洗');
  apply(/Cisco Virtual I\/O Switch \(vIOS\)/g, 'Cisco vIOS-L2 二层交换机', 'vIOS 说明');
  apply(/IOS-XE/gi, 'IOS', 'IOS-XE 去除');
  apply(/\bIOSv\b/gi, 'vIOS-L2', 'IOSv 去除');
  apply(/\bIOL\b/gi, 'vIOS-L2', 'IOL 去除');
  apply(/CSR1000v?/gi, 'c3725', 'CSR 去除');
  apply(/\bLinux\b/gi, 'IOS', 'Linux 残留');
  apply(/\bWindows\b/gi, 'Windows PC', 'Windows 残留（模拟终端）');
  apply(/\bDebian\b/gi, 'Debian', 'Debian 残留');
  // 统一版本口径写法
  md = md.replace(/GNS3\s*2\.\d+/g, 'GNS3 2.2');
  md = md.replace(/[Dd]ynamips\s*[Cc]3725（IOS 12\.4）/g, 'dynamips c3725（IOS 12.4）');
  return { md, fixes };
}

const BANNED = [
  [/\bIOL\b/i, 'IOL'], [/\bIOSv\b/i, 'IOSv'], [/IOS-XE/i, 'IOS-XE'], [/CSR1000v?/i, 'CSR'],
  [/I86BI/i, 'I86BI_LINUXL2'], [/\bDebian\b/i, 'Debian'], [/PowerShell/i, 'PowerShell'],
  [/systemctl/i, 'systemctl'], [/\bapt(-get)?\b/i, 'apt'], [/\/etc\//i, '/etc/'],
];

function check(md) {
  const hits = [];
  for (const [re, label] of BANNED) if (re.test(md)) hits.push(label);
  if (/Cisco IOS Software, Linux Software/.test(md)) hits.push('IOS 输出里的 Linux Software');
  return hits;
}

const { chapters } = await api(`/api/courses/${COURSE_ID}/chapter-docs`);
console.log(`共 ${chapters.length} 章，已起草 ${chapters.filter((c) => c.hasDoc).length} 章`);

const report = [];
for (const chapter of chapters) {
  const no = Number((chapter.groupLabel.match(/^第(\d+)章/) || [])[1]);
  if (only && no !== only) continue;
  const key = chapter.chapterKey; // 平台返回的 chapterKey 已经是 URL 编码串，不能再 encode 一次
  let doc;
  if (args['render-only']) {
    doc = (await api(`/api/courses/${COURSE_ID}/chapter-docs/${key}`)).doc ?? {};
  } else if (!chapter.hasDoc || args.force) {
    const draft = await api(`/api/courses/${COURSE_ID}/chapter-docs/${key}/draft`, { method: 'POST', body: {} });
    const { md, fixes } = scrub(draft.markdown);
    if (args.check) { console.log(`[检查] ${chapter.groupLabel} 清洗点：${fixes.join('、') || '无'}；残留：${check(md).join('、') || '无'}`); report.push({ no, fixed: fixes.length, hits: check(md) }); continue; }
    await api(`/api/courses/${COURSE_ID}/chapter-docs/${key}`, { method: 'PUT', body: { groupLabel: chapter.groupLabel, markdown: md } });
    doc = { markdown: md };
    console.log(`${chapter.groupLabel}：起草 ${draft.markdown.length} 字 → 清洗 ${fixes.length} 处（${fixes.join('、')}）→ 已保存`);
  } else {
    doc = (await api(`/api/courses/${COURSE_ID}/chapter-docs/${key}`)).doc ?? {};
    const { md, fixes } = scrub(doc.markdown || '');
    if (fixes.length && !args.check) {
      await api(`/api/courses/${COURSE_ID}/chapter-docs/${key}`, { method: 'PUT', body: { groupLabel: chapter.groupLabel, markdown: md } });
      doc = { markdown: md };
      console.log(`${chapter.groupLabel}：存量稿清洗 ${fixes.length} 处并保存`);
    }
  }
  if (args.check) { console.log(`[检查] ${chapter.groupLabel} 残留：${check(doc.markdown || '').join('、') || '无'}`); continue; }
  const rendered = await api(`/api/courses/${COURSE_ID}/chapter-docs/${key}/render`, { method: 'POST', body: {} });
  console.log(`  渲染：docx=${rendered.docxFileName} pdf=${rendered.pdfFileName}`);
  report.push({ no, label: chapter.groupLabel, docx: rendered.docxFileName, pdf: rendered.pdfFileName });
}

if (!args.check && !only) {
  const book = await api(`/api/courses/${COURSE_ID}/chapter-docs/render-book`, { method: 'POST', body: {} });
  console.log(`全课合订本：docx=${book.docxFileName ?? '—'} pdf=${book.pdfFileName ?? '—'}`);
}
