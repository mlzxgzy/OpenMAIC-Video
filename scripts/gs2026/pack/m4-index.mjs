#!/usr/bin/env node
/**
 * M4 交付总清单：docs/gs2026/deliver/M4-总清单.md
 * 汇总 7 章：条目、视频、文档、缺项。
 * 用法：node scripts/gs2026/pack/m4-index.mjs
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const COURSE_ID = 'course-hJi404zu6I0T';
const COOKIE = process.env.COURSE_DESK_COOKIE || 'anonymous_id=b4b00be5-bdec-478f-8d14-3541262bf619';
const BASE = process.env.COURSE_BASE || 'http://127.0.0.1:3000';
const deliver = join(ROOT, 'docs/gs2026/deliver');

const course = await (await fetch(`${BASE}/api/courses/${COURSE_ID}`, { headers: { cookie: COOKIE } })).json();
// 防混包：接口返回的课程必须就是请求的这门课
const returnedCourseId = course?.course?.id ?? course?.id;
if (returnedCourseId !== COURSE_ID) throw new Error(`课程 id 不符：请求 ${COURSE_ID}，返回 ${returnedCourseId}（拒绝混包）`);
const items = course.items ?? [];
const chapterLabels = [...new Set(items.map((it) => it.groupLabel))].filter(Boolean);

// 操作视频到位情况：真题登记的 lab 条目数 vs 各包内 -VIDEO-LAB- 条数
const labItems = items.filter((it) => it.kind !== 'explain');
const labRegistered = labItems.filter((it) => it.videoFileName).length;
let labInPack = 0;
for (const n of [1, 2, 3, 4, 5, 6, 7]) {
  const dir = join(deliver, `M4-CH${String(n).padStart(2, '0')}`, '01-教学资源包/视频');
  if (existsSync(dir)) labInPack += readdirSync(dir).filter((f) => f.includes('-VIDEO-LAB-')).length;
}
const labNote =
  labItems.length && labInPack >= labItems.length
    ? `${labItems.length} 条操作视频已全部入包（EVE-NG 真机采集：AR1000V VRP 5.170 + CE6800 YunShan V300R025，1920×1080·30fps）`
    : `${labItems.length} 条操作视频：已登记 ${labRegistered} 条、已入包 ${labInPack} 条，未入包的在 lab 条目出片后重跑本清单即可`;

const lines = [];
lines.push('# 网络排错（华为 VRP）（M4 · 全 7 章）交付总清单');
lines.push('');
lines.push(`- 课程：${course.course?.title ?? COURSE_ID}（${COURSE_ID}）`);
lines.push(`- 生成时间：${new Date().toISOString()}`);
lines.push(`- 说明：视频按成片到位情况统计；手册当前为平台 AI 初稿，标注待扩写；${labNote}。`);
lines.push('');
lines.push('| 章 | 条目 | ready | 讲解视频 | 操作视频 | 文档 | 打包缺项 |');
lines.push('|---|---|---|---|---|---|---|');

const detail = [];
for (const label of chapterLabels) {
  const chapterItems = items.filter((it) => it.groupLabel === label);
  const explains = chapterItems.filter((it) => it.kind === 'explain');
  const no = Number((label.match(/^第(\d+)章/) ?? [])[1]);
  const tag = `M4-CH${String(no).padStart(2, '0')}`;
  const packDir = join(deliver, tag);
  const videoDir = join(packDir, '01-教学资源包/视频');
  const videos = existsSync(videoDir) ? readdirSync(videoDir).filter((f) => f.endsWith('.mp4')) : [];
  const explainVideos = videos.filter((f) => !f.includes('-VIDEO-LAB-'));
  const labVideos = videos.filter((f) => f.includes('-VIDEO-LAB-'));
  const docs = existsSync(packDir) ? ['01-教学资源包/手册', '02-实训资源包/任务书', '02-实训资源包/试题册', '02-实训资源包/题库', '02-实训资源包/评分细则'].flatMap((d) => (existsSync(join(packDir, d)) ? readdirSync(join(packDir, d)).map((f) => `${d}/${f}`) : [])) : [];
  const missing = existsSync(join(packDir, '00-清单与校验/目录结构说明.md'))
    ? (readFileSync(join(packDir, '00-清单与校验/目录结构说明.md'), 'utf8').match(/## 缺项\n([\s\S]*)$/)?.[1] ?? '').trim()
    : '未打包';
  const ready = chapterItems.filter((it) => it.status === 'ready').length;
  lines.push(`| ${label} | ${chapterItems.length} | ${ready}/${chapterItems.length} | ${explainVideos.length}/${explains.length} | ${labVideos.length}/${chapterItems.length - explains.length} | ${docs.length} | ${missing.replace(/\n- /g, '、').replace(/^- /, '').replace(/\n/g, '；').slice(0, 260)} |`);
  detail.push({ label, tag, chapterItems, explains, videos, docs, missing, ready, explainVideos, labVideos });
}
lines.push('');
lines.push('## 逐章明细');
for (const d of detail) {
  lines.push('');
  lines.push(`### ${d.label}（${d.tag}）`);
  for (const it of d.chapterItems) {
    const v = it.videoFileName ? `视频：${it.videoFileName}` : '视频：—';
    lines.push(`- ${it.title}（${it.kind === 'explain' ? '讲解' : '实操'}，${it.status}）：${v}`);
  }
  lines.push(`- 包内视频 ${d.videos.length} 条（讲解 ${d.explainVideos?.length ?? 0}、操作 ${d.labVideos?.length ?? 0}）、文档 ${d.docs.length} 份`);
  if (d.missing && d.missing !== '未打包') lines.push(`- 缺项：${d.missing.replace(/^- /, '').replace(/\n- /g, '；')}`);
}

// 防混包自检：各包视频文件名必须能由本课条目推导出来
for (const label of chapterLabels) {
  const no = Number((label.match(/^第(\d+)章/) ?? [])[1]);
  const tag = `M4-CH${String(no).padStart(2, '0')}`;
  const videoDir = join(deliver, tag, '01-教学资源包/视频');
  if (!existsSync(videoDir)) continue;
  const expected = new Set();
  for (const it of items.filter((x) => x.groupLabel === label && x.videoFileName)) {
    if (it.kind === 'explain') {
      const unit = (it.title.match(/^(\d+\.\d+)/) ?? [null, ''])[1];
      expected.add(`${tag}-VIDEO-${unit}-${String(it.title.replace(/^\d+\.\d+\s*/, '')).replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim()}.mp4`);
    } else {
      expected.add(`${tag}-VIDEO-LAB-${String(it.title.replace(/^实操：/, '')).replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim()}.mp4`);
    }
  }
  for (const f of readdirSync(videoDir).filter((f) => f.endsWith('.mp4'))) {
    if (!expected.has(f)) throw new Error(`包 ${tag} 出现不属于本课的视频：${f}`);
  }
}

const out = join(deliver, 'M4-总清单.md');
writeFileSync(out, lines.join('\n') + '\n');
console.log(`总清单 → ${out}`);
