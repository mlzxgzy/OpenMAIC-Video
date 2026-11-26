#!/usr/bin/env node
/**
 * M2 交付总清单：docs/gs2026/deliver/M2-总清单.md
 * 汇总 6 章：条目、视频、文档、缺项。
 * 用法：node scripts/gs2026/pack/m2-index.mjs
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const COURSE_ID = 'course-FLbg3DoAU2tV';
const COOKIE = process.env.COURSE_DESK_COOKIE || 'anonymous_id=b4b00be5-bdec-478f-8d14-3541262bf619';
const BASE = process.env.COURSE_BASE || 'http://127.0.0.1:3000';
const deliver = join(ROOT, 'docs/gs2026/deliver');

const course = await (await fetch(`${BASE}/api/courses/${COURSE_ID}`, { headers: { cookie: COOKIE } })).json();
const items = course.items ?? [];
const chapterLabels = [...new Set(items.map((it) => it.groupLabel))].filter(Boolean);

const lines = [];
lines.push('# Linux 系统管理（M2 · 全 6 章）交付总清单');
lines.push('');
lines.push(`- 课程：${course.course?.title ?? COURSE_ID}（${COURSE_ID}）`);
lines.push(`- 生成时间：${new Date().toISOString()}`);
lines.push(`- 说明：视频按成片到位情况统计；手册当前为平台 AI 初稿，标注待扩写；讲解视频为渲染修复版（Debian 13.6 课件，1080p）；操作视频为 t10 Debian 13 实机录制版（3–5 分钟、1080p）。`);
lines.push('');
lines.push('| 章 | 条目 | ready | 讲解视频 | 操作视频 | 文档 | 打包缺项 |');
lines.push('|---|---|---|---|---|---|---|');

const detail = [];
for (const label of chapterLabels) {
  const chapterItems = items.filter((it) => it.groupLabel === label);
  const explains = chapterItems.filter((it) => it.kind === 'explain');
  const no = Number((label.match(/^第(\d+)章/) ?? [])[1]);
  const tag = `M2-CH${String(no).padStart(2, '0')}`;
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
  let seq = 0;
  for (const it of d.chapterItems) {
    const v = it.videoFileName ? `视频：${it.videoFileName}` : '视频：—';
    let name = it.title;
    if (it.kind === 'explain') {
      seq += 1;
      const no = Number((d.label.match(/^第(\d+)章/) ?? [])[1]);
      if (!/^\d+\.\d+/.test(name)) name = `${no}.${seq} ${name}`;
    }
    lines.push(`- ${name}（${it.kind === 'explain' ? '讲解' : '实操'}，${it.status}）：${v}`);
  }
  lines.push(`- 包内视频 ${d.videos.length} 条（讲解 ${d.explainVideos?.length ?? 0}、操作 ${d.labVideos?.length ?? 0}）、文档 ${d.docs.length} 份`);
  if (d.missing && d.missing !== '未打包') lines.push(`- 缺项：${d.missing.replace(/^- /, '').replace(/\n- /g, '；')}`);
}

const out = join(deliver, 'M2-总清单.md');
writeFileSync(out, lines.join('\n') + '\n');
console.log(`总清单 → ${out}`);
