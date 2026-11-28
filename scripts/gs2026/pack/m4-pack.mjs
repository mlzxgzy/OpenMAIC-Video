#!/usr/bin/env node
/**
 * M4 逐章交付包：docs/gs2026/deliver/M4-CH<NN>/
 *  00-清单与校验/（交付清单.csv、SHA256SUMS、目录结构说明.md）
 *  01-教学资源包/视频/ + 01-教学资源包/手册/
 *  02-实训资源包/{任务书,试题册,题库,评分细则}/
 *
 * 用法：node scripts/gs2026/pack/m4-pack.mjs --chapter 1 [--allow-missing-videos]
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const COURSE_ID = 'course-hJi404zu6I0T';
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
if (!no || no < 1 || no > 7) { console.error('用法：node m4-pack.mjs --chapter <1-7> [--allow-missing-videos]'); process.exit(2); }
const nn = String(no).padStart(2, '0');
const tag = `M4-CH${nn}`;
const stage = join(ROOT, 'docs/gs2026/samples', tag);
const pack = join(ROOT, 'docs/gs2026/deliver', tag);
const docRoot = join(ROOT, '.course-docs', COURSE_ID);
const mediaRoot = join(ROOT, '.course-media', COURSE_ID, 'videos');
const slidesRoot = join(ROOT, '.course-slides', COURSE_ID);
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const slug = (s) => s.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim();

const course = await (await fetch(`${BASE}/api/courses/${COURSE_ID}`, { headers: { cookie: COOKIE } })).json();
// 防混包：接口返回的课程必须就是请求的这门课
const returnedCourseId = course?.course?.id ?? course?.id;
if (returnedCourseId !== COURSE_ID) throw new Error(`课程 id 不符：请求 ${COURSE_ID}，返回 ${returnedCourseId}（拒绝混包）`);
const allowedVideoNames = new Set((course.items ?? []).map((it) => it.videoFileName).filter(Boolean));
const chapterLabel = (course.items.find((it) => String(it.groupLabel || '').startsWith(`第${no}章`)) ?? {}).groupLabel;
if (!chapterLabel) throw new Error(`第${no}章不存在`);
const chapterItems = course.items.filter((it) => it.groupLabel === chapterLabel);
const explains = chapterItems.filter((it) => it.kind === 'explain');

rmSync(pack, { recursive: true, force: true });
mkdirSync(pack, { recursive: true });
mkdirSync(join(pack, '00-清单与校验'), { recursive: true });
mkdirSync(join(pack, '01-教学资源包/视频'), { recursive: true });

const rows = [];
const copied = [];
function copy(src, rel, category, note = '', durationSeconds = '') {
  const dest = join(pack, rel);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
  copied.push(rel);
  rows.push({ rel, category, note, durationSeconds });
  return dest;
}

// 视频
const missingVideos = [];
for (const it of explains) {
  const unit = (it.title.match(/^(\d+\.\d+)/) ?? [null, ''])[1];
  const title = it.title.replace(/^\d+\.\d+\s*/, '');
  const destName = `${tag}-VIDEO-${unit}-${slug(title)}.mp4`;
  const src = it.videoFileName ? join(mediaRoot, it.videoFileName) : null;
  if (src && !allowedVideoNames.has(basename(src))) throw new Error(`视频不属于本课 ${COURSE_ID}：${it.videoFileName}`);
  if (src && existsSync(src)) copy(src, join('01-教学资源包/视频', destName), '教学视频', '', it.durationSeconds ?? '');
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
for (const lab of labs) {
  const src = lab.videoFileName ? join(mediaRoot, lab.videoFileName) : null;
  if (src && !allowedVideoNames.has(basename(src))) throw new Error(`操作视频不属于本课 ${COURSE_ID}：${lab.videoFileName}`);
  if (src && existsSync(src)) {
    copy(src, join('01-教学资源包/视频', `${tag}-VIDEO-LAB-${slug(lab.title.replace(/^实操：/, ''))}.mp4`), '教学视频', '', lab.durationSeconds ?? '');
  }
}

// 防混包自检：包内每个 mp4 都必须能在本课条目里找到来源，且来源文件存在
const expectedVideoNames = new Set();
for (const it of chapterItems) {
  if (!it.videoFileName) continue;
  if (it.kind === 'explain') {
    const unit = (it.title.match(/^(\d+\.\d+)/) ?? [null, ''])[1];
    expectedVideoNames.add(`${tag}-VIDEO-${unit}-${slug(it.title.replace(/^\d+\.\d+\s*/, ''))}.mp4`);
  } else {
    expectedVideoNames.add(`${tag}-VIDEO-LAB-${slug(it.title.replace(/^实操：/, ''))}.mp4`);
  }
}
const packedVideos = existsSync(join(pack, '01-教学资源包/视频')) ? readdirSync(join(pack, '01-教学资源包/视频')) : [];
for (const f of packedVideos) {
  if (!expectedVideoNames.has(f)) throw new Error(`包内出现不属于 ${COURSE_ID} 的视频：${f}`);
}
for (const it of chapterItems) {
  if (!it.videoFileName) continue;
  const unit = it.kind === 'explain' ? (it.title.match(/^(\d+\.\d+)/) ?? [null, ''])[1] : '';
  const name = it.kind === 'explain'
    ? `${tag}-VIDEO-${unit}-${slug(it.title.replace(/^\d+\.\d+\s*/, ''))}.mp4`
    : `${tag}-VIDEO-LAB-${slug(it.title.replace(/^实操：/, ''))}.mp4`;
  if (it.videoFileName && existsSync(join(mediaRoot, it.videoFileName)) && !packedVideos.includes(name)) {
    throw new Error(`本课视频未入包：${it.videoFileName}（应复制为 ${name}）`);
  }
}

// 手册
const chapterDocs = existsSync(docRoot) ? readdirSync(docRoot).filter((f) => f.includes(`第${no}章`) && f.includes('培训手册')) : [];
for (const ext of ['docx', 'pdf']) {
  const src = chapterDocs.find((f) => f.endsWith(`.${ext}`));
  if (src) copy(join(docRoot, src), join('01-教学资源包/手册', `${tag}-MANUAL-V1.0.${ext}`), '培训手册', '平台 AI 初稿，待扩写');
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
const missingDocs = [];
for (const [file, dir, category] of docs) {
  const src = join(stage, file);
  if (existsSync(src)) copy(src, join(dir, file), category);
  else missingDocs.push(file);
}
if (missingDocs.length) {
  console.error(`[${tag}] 缺文档（先跑 m4-docs.mjs）：\n- ${missingDocs.join('\n- ')}`);
  process.exit(4);
}

// 清单
const header = '模块,章节,类别,文件,版本,时长(秒),字节数,SHA-256,备注';
const lines = [header];
for (const r of rows) {
  const abs = join(pack, r.rel);
  lines.push(['网络排错（华为 VRP）', chapterLabel, r.category, r.rel, 'V1.0', r.durationSeconds ?? '', statSync(abs).size, sha256(abs), r.note ?? ''].join(','));
}
writeFileSync(join(pack, '00-清单与校验/交付清单.csv'), lines.join('\n') + '\n');

const sums = [];
for (const rel of copied) sums.push(`${sha256(join(pack, rel))}  ${rel}`);
writeFileSync(join(pack, '00-清单与校验/SHA256SUMS'), sums.join('\n') + '\n');

const missingLines = [];
if (missingVideos.length) missingLines.push(...missingVideos.map((m) => `- 讲解视频：${m}`));
else missingLines.push(`- 讲解视频：齐（${explains.length}/${explains.length}）`);
if (labs.length) {
  for (const lab of labs) {
    missingLines.push(`- 操作视频：${lab.title}（${lab.videoFileName ? '已入包' : lab.status === 'ready' ? '平台就绪、未入包' : `未录制（${lab.status}），随 t25 补齐`}）`);
  }
}
missingLines.push('- 文档：齐（手册 DOCX+PDF、任务书 DOCX+PDF、试题册 DOCX+PDF、题库 XLSX、评分细则 XLSX）');

const structure = `# ${tag} 交付包目录结构

\`\`\`
${tag}/
├─ 01-教学资源包/视频/（本章讲解视频 ${explains.length - missingVideos.length}/${explains.length} 条）
├─ 01-教学资源包/手册/（培训手册 DOCX + PDF）
├─ 02-实训资源包/任务书/（实训任务书 DOCX + PDF）
├─ 02-实训资源包/试题册/（试题册 DOCX + PDF）
├─ 02-实训资源包/题库/（题库 XLSX）
├─ 02-实训资源包/评分细则/（评分细则 XLSX）
└─ 00-清单与校验/（交付清单.csv、SHA256SUMS、目录结构说明.md）
\`\`\`

说明：手册为平台 AI 初稿（待扩写），任务书/试题册/题库/评分细则为本轮生成；视频按出片到位情况入包，缺项见下。

交付清单.csv 列：模块、章节、类别、文件、版本、时长(秒)、字节数、SHA-256、备注；时长取平台条目登记的 durationSeconds（秒），非视频文件留空。

校验方式：\`sha256sum -c 00-清单与校验/SHA256SUMS\`（在交付包根目录执行）。

## 本章条目

${chapterItems.map((it) => `- ${it.title}（${it.kind === 'explain' ? '讲解' : '实操'}，${it.status}）`).join('\n')}

## 缺项

${missingLines.join('\n')}
`;
writeFileSync(join(pack, '00-清单与校验/目录结构说明.md'), structure);

console.log(`[${tag}] 打包完成：${copied.length} 个文件 → ${pack}`);
if (missingVideos.length) console.log(`  缺视频：${missingVideos.join('；')}`);
