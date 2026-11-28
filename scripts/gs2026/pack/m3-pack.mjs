#!/usr/bin/env node
/**
 * M3 逐章交付包：docs/gs2026/deliver/M3-CH<NN>/
 *  00-清单与校验/（交付清单.csv、SHA256SUMS、目录结构说明.md）
 *  01-教学资源包/{视频,手册}
 *  02-实训资源包/{任务书,试题册,题库,评分细则}
 *  03-实验环境/（M3-网络实验环境.md）
 * 用法：node scripts/gs2026/pack/m3-pack.mjs --chapter 1 [--allow-missing-videos]
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const COURSE_ID = 'course-wruUio6BhwTV';
const COOKIE = process.env.COURSE_DESK_COOKIE || 'anonymous_id=b4b00be5-bdec-478f-8d14-3541262bf619';
const BASE = process.env.COURSE_BASE || 'http://127.0.0.1:3000';
const args = {};
for (let i = 2; i < process.argv.length; i += 1) {
  const a = process.argv[i];
  if (a.startsWith('--')) {
    const n = process.argv[i + 1];
    if (n && !n.startsWith('--')) { args[a.slice(2)] = n; i += 1; } else args[a.slice(2)] = true;
  }
}
const no = Number(args.chapter);
if (!no) { console.error('用法：node m3-pack.mjs --chapter <1-7> [--allow-missing-videos]'); process.exit(2); }
const nn = String(no).padStart(2, '0');
const tag = `M3-CH${nn}`;
const stage = join(ROOT, 'docs/gs2026/samples', tag);
const deliverRoot = join(ROOT, 'docs/gs2026/deliver');
const pack = join(deliverRoot, tag);
const docRoot = join(ROOT, '.course-docs', COURSE_ID);
const mediaRoot = join(ROOT, '.course-media', COURSE_ID, 'videos');
const slidesRoot = join(ROOT, '.course-slides', COURSE_ID);
const envDoc = join(ROOT, 'docs/gs2026/11-网络实验环境.md');
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const slug = (s) => s.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim();
const durationOf = (file) => {
  try { return Math.round(Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim())); } catch { return 0; }
};
const hms = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

const course = await (await fetch(`${BASE}/api/courses/${COURSE_ID}`, { headers: { cookie: COOKIE } })).json();
const chapterLabel = (course.items.find((it) => String(it.groupLabel || '').startsWith(`第${no}章`)) ?? {}).groupLabel;
if (!chapterLabel) throw new Error(`第${no}章不存在`);
const chapterItems = course.items.filter((it) => it.groupLabel === chapterLabel);
const explains = chapterItems.filter((it) => it.kind === 'explain');

rmSync(pack, { recursive: true, force: true });
mkdirSync(pack, { recursive: true });
for (const d of ['00-清单与校验', '01-教学资源包/视频', '01-教学资源包/手册', '02-实训资源包/任务书', '02-实训资源包/试题册', '02-实训资源包/题库', '02-实训资源包/评分细则', '03-实验环境']) mkdirSync(join(pack, d), { recursive: true });

const rows = [];
const copied = [];
function copy(src, rel, category, note = '') {
  const dest = join(pack, rel);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
  copied.push(rel);
  const duration = rel.endsWith('.mp4') ? durationOf(src) : 0;
  rows.push({ rel, category, note, duration });
  return dest;
}

// 讲解视频
const missingVideos = [];
for (const [idx, it] of explains.entries()) {
  const unit = (it.title.match(/^(\d+\.\d+)/) ?? [null, `${no}.${idx + 1}`])[1];
  const title = it.title.replace(/^\d+\.\d+\s*/, '');
  const destName = `${tag}-VIDEO-${unit}-${slug(title)}.mp4`;
  const src = it.videoFileName ? join(mediaRoot, it.videoFileName) : null;
  if (src && existsSync(src)) copy(src, join('01-教学资源包/视频', destName), '教学视频');
  else missingVideos.push(`${it.title}${it.videoFileName ? `（登记 ${it.videoFileName} 但文件不存在）` : '（未出片）'}`);
  const slideSrc = it.stageId ? join(slidesRoot, `${it.stageId}.pptx`) : null;
  if (slideSrc && existsSync(slideSrc)) copy(slideSrc, join('01-教学资源包/课件', `${tag}-SLIDES-${unit}-${slug(title)}.pptx`), '课件 PPTX');
}
if (missingVideos.length && !args['allow-missing-videos']) {
  console.error(`[${tag}] 缺讲解视频，先不要打包：\n- ${missingVideos.join('\n- ')}`);
  process.exit(3);
}

// 实操视频（lab）
const labs = chapterItems.filter((it) => it.kind !== 'explain');
let labVideosInPack = 0;
const missingLabVideos = [];
for (const lab of labs) {
  const src = lab.videoFileName ? join(mediaRoot, lab.videoFileName) : null;
  if (src && existsSync(src)) {
    copy(src, join('01-教学资源包/视频', `${tag}-VIDEO-LAB-${slug(lab.title.replace(/^实操：/, ''))}.mp4`), '教学视频', 'CLI 操作片（EVE-NG 真机回放）');
    labVideosInPack += 1;
  } else {
    missingLabVideos.push(`${lab.title}${lab.videoFileName ? `（登记 ${lab.videoFileName} 但文件不存在）` : '（未录制）'}`);
  }
}

// 手册（平台渲染的 DOCX/PDF）
const chapterDocs = existsSync(docRoot)
  ? readdirSync(docRoot).filter((f) => new RegExp(`第${no}章`).test(f) && f.includes('培训手册'))
  : [];
const missingDocs = [];
for (const ext of ['docx', 'pdf']) {
  const src = chapterDocs.find((f) => f.endsWith(`.${ext}`));
  if (src) copy(join(docRoot, src), join('01-教学资源包/手册', `${tag}-MANUAL-V1.0.${ext}`), '培训手册', '平台章节文档渲染，技术口径已清洗');
  else missingDocs.push(`手册 ${ext}`);
}

// 任务书 / 试题册 / 题库 / 评分细则
const docs = [
  [`${tag}-TASKBOOK-V1.0.docx`, '02-实训资源包/任务书', '实训任务书'],
  [`${tag}-TASKBOOK-V1.0.pdf`, '02-实训资源包/任务书', '实训任务书'],
  [`${tag}-EXAM-V1.0.docx`, '02-实训资源包/试题册', '试题册'],
  [`${tag}-EXAM-V1.0.pdf`, '02-实训资源包/试题册', '试题册'],
  [`${tag}-QUIZ-V1.0.xlsx`, '02-实训资源包/题库', '题库'],
  [`${tag}-SCORING-V1.0.xlsx`, '02-实训资源包/评分细则', '评分细则'],
];
for (const [file, dir, category] of docs) {
  const src = join(stage, file);
  if (existsSync(src)) copy(src, join(dir, file), category);
  else missingDocs.push(file);
}
if (missingDocs.length) {
  console.error(`[${tag}] 缺文档（先跑 m3-docs.mjs / m3-handbooks.mjs）：\n- ${missingDocs.join('\n- ')}`);
  process.exit(4);
}

// 实验环境文档（t20）
if (existsSync(envDoc)) copy(envDoc, '03-实验环境/M3-网络实验环境.md', '实验环境', '来自 t20 网络实验环境文档');
else missingDocs.push('实验环境文档');

// 全模块总清单快照（交付方在包根直接查看；与 00-清单与校验 的 CSV/SHA 一起登记）
const indexFile = join(deliverRoot, 'M3-总清单.md');
if (existsSync(indexFile)) copy(indexFile, 'M3-总清单.md', '交付清单', '全模块总清单快照');

// 清单
const header = '模块,章节,类别,文件,版本,时长,字节数,SHA-256,备注';
const lines = [header];
for (const r of rows) {
  const abs = join(pack, r.rel);
  const dur = r.duration ? hms(r.duration) : '';
  lines.push(['网络构建（Cisco）', chapterLabel, r.category, r.rel, 'V1.0', dur, statSync(abs).size, sha256(abs), r.note ?? ''].join(','));
}
writeFileSync(join(pack, '00-清单与校验/交付清单.csv'), lines.join('\n') + '\n');

const sums = [];
for (const rel of copied) sums.push(`${sha256(join(pack, rel))}  ${rel}`);
writeFileSync(join(pack, '00-清单与校验/SHA256SUMS'), sums.join('\n') + '\n');

const missingLines = [];
if (missingVideos.length) missingLines.push(...missingVideos.map((m) => `- 讲解视频：${m}`));
else missingLines.push(`- 讲解视频：齐（${explains.length}/${explains.length}）`);
missingLines.push('- 文档：齐（手册 DOCX+PDF、任务书 DOCX+PDF、试题册 DOCX+PDF、题库 XLSX、评分细则 XLSX）');
if (missingLabVideos.length) missingLines.push(...missingLabVideos.map((m) => `- 操作视频：${m}`));
else if (labs.length) missingLines.push(`- 操作视频：齐（${labs.length}/${labs.length}）`);
else missingLines.push('- 操作视频：本章无实操条目');;
missingLines.push('- 实验环境：03-实验环境/M3-网络实验环境.md（t20 文档）');

const structure = `# ${tag} 交付包目录结构

\`\`\`
${tag}/
├─ 00-清单与校验/（交付清单.csv、SHA256SUMS、目录结构说明.md）
├─ 01-教学资源包/视频/（讲解 ${explains.length - missingVideos.length}/${explains.length} 条，操作 ${labVideosInPack}/${labs.length} 条，1080p）
├─ 01-教学资源包/手册/（培训手册 DOCX + PDF）
├─ 02-实训资源包/任务书/（实训任务书 DOCX + PDF）
├─ 02-实训资源包/试题册/（试题册 DOCX + PDF）
├─ 02-实训资源包/题库/（题库 XLSX）
├─ 02-实训资源包/评分细则/（评分细则 XLSX）
└─ 03-实验环境/（M3-网络实验环境.md）
\`\`\`

操作片采集环境：EVE-NG/dynamips c3725（IOS 12.4(15)T14）；交付拓扑标准：GNS3 2.2 + IOSv 15.2；命令与配置两者一致，以真机回放为准。判分点对应 show 命令输出。

校验方式：在交付包根目录执行 \`sha256sum -c 00-清单与校验/SHA256SUMS\`。

## 本章条目

${chapterItems.map((it) => `- ${it.title}（${it.kind === 'explain' ? '讲解' : '实操'}，${it.status}${it.videoFileName && existsSync(join(mediaRoot, it.videoFileName)) ? `，视频 ${hms(durationOf(join(mediaRoot, it.videoFileName)))}` : '，无视频'}）`).join('\n')}

## 缺项

${missingLines.join('\n')}
`;
writeFileSync(join(pack, '00-清单与校验/目录结构说明.md'), structure);

console.log(`[${tag}] 打包完成：${copied.length} 个文件 → ${pack}`);
if (missingVideos.length) console.log(`  缺视频：${missingVideos.join('；')}`);
