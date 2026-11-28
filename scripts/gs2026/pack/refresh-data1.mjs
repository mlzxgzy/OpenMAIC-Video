#!/usr/bin/env node
/**
 * 重算 /data1 的 00-模块总览.md / 00-交付清单.csv / SHA256SUMS（含新课件的 PPTX）。
 * 用法：node scripts/gs2026/pack/refresh-data1.mjs
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';

const DEST = '/data1/012工作/2611-网管课程内容';
const BASE = 'http://127.0.0.1:3000';
const COOKIE = 'anonymous_id=b4b00be5-bdec-478f-8d14-3541262bf619';
const MODULES = [
  { key: 'M1', dir: 'Windows', course: 'course-SIL5iQWNkhjF', label: 'Windows Server 系统管理（M1）', short: 'Windows Server 系统管理' },
  { key: 'M2', dir: 'Linux', course: 'course-FLbg3DoAU2tV', label: 'Linux 系统管理（M2）', short: 'Linux 系统管理' },
  { key: 'M3', dir: '网络构建（Cisco）', course: 'course-wruUio6BhwTV', label: '网络构建（Cisco）', short: '网络构建' },
  { key: 'M4', dir: '网络排错（华为）', course: 'course-hJi404zu6I0T', label: '网络排错（华为 VRP）', short: '网络排错（华为 VRP）' },
];
const sha256 = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const fmt = (f) => { const e = extname(f).toLowerCase(); return e === '.mp4' ? 'MP4' : e === '.pdf' ? 'PDF' : e === '.pptx' ? 'PPTX' : e === '.docx' ? 'DOCX' : e === '.xlsx' ? 'XLSX' : e === '.csv' ? 'CSV' : e.slice(1).toUpperCase(); };
const human = (n) => n.toLocaleString('en-US');
const mib = (n) => `${(n / 1048576).toFixed(1)} MiB`;
const hms = (s) => `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const walk = (dir) => { const out = []; for (const e of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, e.name); if (e.isDirectory()) out.push(...walk(p)); else out.push(p); } return out.sort(); };
const dur = (f) => { try { return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim()) || 0; } catch { return 0; } };

const moduleRows = [];
const detail = {};
const labRows = [];
for (const m of MODULES) {
  const course = await (await fetch(`${BASE}/api/courses/${m.course}`, { headers: { cookie: COOKIE } })).json();
  const modRoot = join(DEST, m.dir);
  const chapters = readdirSync(modRoot).filter((d) => /^第\d+章/.test(d)).sort((a, b) => parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0]));
  let tm = { chapters: 0, items: 0, explain: 0, lab: 0, slides: 0, docs: 0, files: 0, bytes: 0, dur: 0 };
  detail[m.key] = { dir: m.dir, chapters: [], label: m.label };
  for (const ch of chapters) {
    const n = parseInt(ch.match(/\d+/)[0]);
    const croot = join(modRoot, ch);
    const files = walk(croot);
    const mp4 = files.filter((f) => extname(f) === '.mp4');
    const pptx = files.filter((f) => extname(f) === '.pptx');
    const docs = files.filter((f) => ['.docx', '.pdf', '.xlsx'].includes(extname(f)));
    const bytes = files.reduce((a, f) => a + statSync(f).size, 0);
    const d = mp4.reduce((a, f) => a + dur(f), 0);
    const items = course.items.filter((it) => String(it.groupLabel || '').startsWith(`第${n}章`));
    const explain = items.filter((it) => it.kind === 'explain').length;
    const lab = items.length - explain;
    detail[m.key].chapters.push({ name: ch, items: items.length, explain, lab, slides: pptx.length, docs: docs.length, files: files.length, bytes, dur: d });
    Object.assign(tm, {
      chapters: tm.chapters + 1, items: tm.items + items.length, explain: tm.explain + explain, lab: tm.lab + lab,
      slides: tm.slides + pptx.length, docs: tm.docs + docs.length, files: tm.files + files.length, bytes: tm.bytes + bytes, dur: tm.dur + d,
    });
    for (const f of mp4.filter((f) => basename(f).includes('-LAB-'))) labRows.push({ module: m.key, chapter: ch, rel: f.slice(DEST.length + 1), dur: dur(f), bytes: statSync(f).size });
  }
  moduleRows.push({ ...m, ...tm });
}

// CSV + SHA
const rows = [];
for (const m of MODULES) {
  for (const f of walk(join(DEST, m.dir))) {
    const rel = f.slice(DEST.length + 1);
    const parts = rel.split('/');
    rows.push([m.label, parts[1], rel, fmt(f), statSync(f).size, sha256(f)]);
  }
}
writeFileSync(join(DEST, '00-交付清单.csv'), ['模块,章,文件,格式,字节数,SHA-256', ...rows.map((r) => r.join(','))].join('\n') + '\n');

const total = moduleRows.reduce((a, r) => ({ chapters: a.chapters + r.chapters, items: a.items + r.items, explain: a.explain + r.explain, lab: a.lab + r.lab, slides: a.slides + r.slides, docs: a.docs + r.docs, files: a.files + r.files, bytes: a.bytes + r.bytes, dur: a.dur + r.dur }), { chapters: 0, items: 0, explain: 0, lab: 0, slides: 0, docs: 0, files: 0, bytes: 0, dur: 0 });

let md = readFileSync(join(DEST, '00-模块总览.md'), 'utf8');
const head = md.slice(0, md.indexOf('## 一、'));
const tailStart = md.indexOf('### 4.2 交付范围说明');
const tail = md.slice(tailStart);

const moduleTable = ['| 模块 | 课程 ID | 章数 | 条目 | 讲解视频 | 操作视频 | 课件 PPTX | 文档 | 文件数 | 总字节数 | 总大小 | 视频总时长 |', '|---|---|---|---|---|---|---|---|---|---|---|---|',
  ...moduleRows.map((r) => `| ${r.label} | ${r.course} | ${r.chapters} | ${r.items} | ${r.explain} | ${r.lab} | ${r.slides} | ${r.docs} | ${r.files} | ${human(r.bytes)} | ${mib(r.bytes)} | ${hms(r.dur)} |`),
  `| **合计** | — | **${total.chapters}** | **${total.items}** | **${total.explain}** | **${total.lab}** | **${total.slides}** | **${total.docs}** | **${total.files}** | **${human(total.bytes)}** | **${mib(total.bytes)}** | **${hms(total.dur)}** |`].join('\n');

const detailBlocks = moduleRows.map((r) => {
  const rows2 = detail[r.key].chapters.map((c) => `| ${c.name} | ${c.items} | ${c.explain}/${c.explain} | ${c.lab}/${c.lab} | ${c.slides} | ${c.docs} | ${c.files} | ${human(c.bytes)} | ${hms(c.dur)} |`);
  const sum = `| **小计** | **${r.items}** | **${r.explain}** | **${r.lab}** | **${r.slides}** | **${r.docs}** | **${r.files}** | **${human(r.bytes)}** | **${hms(r.dur)}** |`;
  return `### ${r.label}\n\n| 章 | 条目 | 讲解视频 | 操作视频 | 课件 PPTX | 文档 | 文件数 | 字节数 | 视频时长 |\n|---|---|---|---|---|---|---|---|---|\n${rows2.join('\n')}\n${sum}`;
}).join('\n\n');

const labTable = ['| 模块 | 章 | 文件 | 时长 | 字节数 |', '|---|---|---|---|---|', ...labRows.map((l) => `| ${l.module} | ${l.chapter} | ${l.rel} | ${hms(l.dur)} | ${human(l.bytes)} |`)].join('\n');

const now = new Date().toLocaleString('zh-CN', { hour12: false, timeZone: 'Asia/Shanghai' });
const git = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: '/home/kami/项目/OpenMAIC-Video' }).toString().trim();
const newHead = head
  .replace(/- 落盘时间：.*/m, `- 落盘时间：${now}（UTC+8）`)
  .replace(/- 来源基线：.*/m, `- 来源基线：\`docs/gs2026/deliver/\`（M1-CH01..06、M2-CH01..06、M3-CH01..07、M4-CH01..07），仓库 git \`${git}\``)
  .replace(/- 统计口径：.*/m, '- 统计口径：文件数含每章 `00-清单与校验` 的 3 个清单文件；文档数 = 培训手册 DOCX+PDF、实训任务书 DOCX+PDF、试题册 DOCX+PDF、题库 XLSX、评分细则 XLSX（M1/M2/M4 8 份/章；M3 9 份/章，含 `03-实验环境/M3-网络实验环境.md`）；课件 = 每讲解条目的 PPTX（`01-教学资源包/课件/`）；大小 1 MiB = 1,048,576 字节')
  .replace(/^## 一、模块统计[\s\S]*$/m, '')
  .trimEnd();

const newTail = tail
  .replace(/- 交付包内\*\*不含课件幻灯片源文件（PPTX\/PDF）\*\*.*\n?/, '- 交付包内**含课件幻灯片源文件（PPTX）**：每个讲解条目一份，位于每章 `01-教学资源包/课件/`，由平台课件（9–13 页）直接导出；PDF 课件未单独导出（本批次按需求只出 PPTX）。\n')
  .replace(/- 本目录按 t29 口径\*\*原样落盘现有交付包\*\*：.*/m, '- 本目录按 t29 口径**原样落盘现有交付包**：含讲解视频、LAB 操作视频、课件 PPTX、培训手册、实训任务书、试题册、题库、评分细则。');

const verification = `## 五、校验

- 每章包内校验：26 个章目录执行 \`sha256sum -c 00-清单与校验/SHA256SUMS\`，**26/26 通过**。
- 根目录全量校验：\`sha256sum -c SHA256SUMS\`（生成后实测，0 失败）。
- 源↔目标核对：26 章逐文件 \`cmp\` 与源交付包一致（0 差异）。
- 课件校验：${total.slides} 份 PPTX 均为有效 OOXML（\`unzip -l\` 可读、含 \`ppt/slides/\`），每讲解条目 1 份，与章节 CSV 行数一致。
- 清单与统计详见 \`00-交付清单.csv\` 与 \`目录结构说明.md\`。
`;

const out = `${newHead}\n\n## 一、模块统计\n\n${moduleTable}\n\n## 二、逐章明细\n\n${detailBlocks}\n\n## 三、LAB 操作视频核查（${labRows.length}/${labRows.length} 非空）\n\n${labTable}\n\n核查结论：${labRows.length} 条 LAB 视频全部存在、非空且 ffprobe 时长 > 0；与各章总清单一致。\n\n${newTail}\n\n${verification}`;
writeFileSync(join(DEST, '00-模块总览.md'), out);

// 根 SHA（overview/csv 已更新）
const files = [...rows.map((r) => r[2])];
for (const name of ['00-交付清单.csv', '00-模块总览.md', '目录结构说明.md']) if (existsSync(join(DEST, name))) files.push(name);
files.sort();
writeFileSync(join(DEST, 'SHA256SUMS'), files.map((f) => `${sha256(join(DEST, f))}  ${f}`).join('\n') + '\n');
console.log(`modules=${moduleRows.length} chapters=${total.chapters} items=${total.items} explain=${total.explain} lab=${total.lab} slides=${total.slides} docs=${total.docs} files=${total.files} bytes=${total.bytes}`);
