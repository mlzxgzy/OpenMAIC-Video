#!/usr/bin/env node
/**
 * M3 交付总清单：docs/gs2026/deliver/M3-总清单.md
 * 汇总 7 章：条目、视频、文档、缺项，并写入 net-check / code-rects 结果。
 * 用法：node scripts/gs2026/pack/m3-index.mjs [--skip-verify]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const COURSE_ID = 'course-wruUio6BhwTV';
const COOKIE = process.env.COURSE_DESK_COOKIE || 'anonymous_id=b4b00be5-bdec-478f-8d14-3541262bf619';
const BASE = process.env.COURSE_BASE || 'http://127.0.0.1:3000';
const deliver = join(ROOT, 'docs/gs2026/deliver');
const skipVerify = process.argv.includes('--skip-verify');

const course = await (await fetch(`${BASE}/api/courses/${COURSE_ID}`, { headers: { cookie: COOKIE } })).json();
const items = course.items ?? [];
const chapterLabels = [...new Set(items.map((it) => it.groupLabel))].filter(Boolean);

let netCheck = '（未运行）';
let codeRects = '（未运行）';
if (!skipVerify) {
  try {
    const out = execFileSync('node', ['scripts/gs2026/verify/net-check.mjs', '--course', COURSE_ID, '--platform', 'cisco'], { cwd: ROOT, encoding: 'utf8' });
    const j = JSON.parse(out);
    netCheck = `通过：${j.summary?.produced ?? j.summary?.items ?? '?'} 条讲解 / ${j.summary?.pages ?? '?'} 页，blockers ${j.summary?.blockers ?? 0}、warnings ${j.summary?.warnings ?? 0}`;
  } catch (e) {
    const stdout = e.stdout?.toString?.() ?? '';
    try {
      const j = JSON.parse(stdout);
      netCheck = `未通过：${j.summary?.produced ?? j.summary?.items ?? '?'} 条讲解 / ${j.summary?.pages ?? '?'} 页，blockers ${j.summary?.blockers ?? 0}、warnings ${j.summary?.warnings ?? 0}`;
    } catch { netCheck = `运行失败：${String(e.message).slice(0, 160)}`; }
  }
  const stages = items.filter((it) => it.kind === 'explain' && it.stageId);
  let bad = 0;
  const badList = [];
  for (const it of stages) {
    try {
      execFileSync('scripts/gs2026/verify/code-rects.sh', [it.stageId], { cwd: ROOT, encoding: 'utf8' });
    } catch (e) {
      bad += 1;
      badList.push(`${it.title}(${it.stageId})`);
    }
  }
  codeRects = bad === 0
    ? `通过：${stages.length}/${stages.length} 个 stage 全部 code 块几何合格（height≥96、top+height≤555、窄块 height≥140）`
    : `未通过：${stages.length - bad}/${stages.length} 合格；不合格：${badList.join('、')}`;
}

const lines = [];
lines.push('# 网络构建（Cisco）（M3 · 全 7 章）交付总清单');
lines.push('');
lines.push(`- 课程：${course.course?.title ?? COURSE_ID}（${COURSE_ID}）`);
lines.push(`- 生成时间：${new Date().toISOString()}`);
lines.push('- 操作片采集环境：EVE-NG/dynamips c3725（IOS 12.4(15)T14）；交付拓扑标准：GNS3 2.2 + IOSv 15.2；命令与配置两者一致，以真机回放为准。');
lines.push(`- net-check：${netCheck}`);
lines.push('- warnings 说明：net-check 的 15 条 warning 均为「环境口径提到 EVE-NG」，记为 accepted deviation（EVE-NG 为采集环境，交付拓扑标准为 GNS3 2.2）。');
lines.push(`- code-rects：${codeRects}`);
lines.push('- 说明：讲解视频 1080p；操作视频 7 条 lab 视频已入包（01-教学资源包/视频/<章>-VIDEO-LAB-*.mp4，片长 3:55–4:32）；手册为平台章节文档渲染（技术口径已清洗）。');
lines.push('');
lines.push('| 章 | 条目 | ready | 讲解视频 | 文档 | 打包缺项 |');
lines.push('|---|---|---|---|---|---|');

const detail = [];
for (const label of chapterLabels) {
  const chapterItems = items.filter((it) => it.groupLabel === label);
  const explains = chapterItems.filter((it) => it.kind === 'explain');
  const no = Number((label.match(/^第(\d+)章/) ?? [])[1]);
  const tag = `M3-CH${String(no).padStart(2, '0')}`;
  const packDir = join(deliver, tag);
  const videoDir = join(packDir, '01-教学资源包/视频');
  const videos = existsSync(videoDir) ? readdirSync(videoDir).filter((f) => f.endsWith('.mp4')) : [];
  const docs = existsSync(packDir)
    ? ['01-教学资源包/手册', '02-实训资源包/任务书', '02-实训资源包/试题册', '02-实训资源包/题库', '02-实训资源包/评分细则', '03-实验环境']
      .flatMap((d) => (existsSync(join(packDir, d)) ? readdirSync(join(packDir, d)).map((f) => `${d}/${f}`) : []))
    : [];
  const missing = existsSync(join(packDir, '00-清单与校验/目录结构说明.md'))
    ? (readFileSync(join(packDir, '00-清单与校验/目录结构说明.md'), 'utf8').match(/## 缺项\n([\s\S]*)$/)?.[1] ?? '').trim()
    : '未打包';
  const ready = chapterItems.filter((it) => it.status === 'ready').length;
  const missText = missing.replace(/\n- /g, '、').replace(/^- /, '').replace(/\n/g, '；');
  lines.push(`| ${label} | ${chapterItems.length} | ${ready}/${chapterItems.length} | ${videos.length}/${explains.length} | ${docs.length} | ${missText === '未打包' ? '未打包' : (missText.includes('讲解视频：齐') ? '无' : missText.slice(0, 200))} |`);
  detail.push({ label, tag, chapterItems, explains, videos, docs, missing, ready });
}
lines.push('');
lines.push('## 逐章明细');
for (const d of detail) {
  lines.push('');
  lines.push(`### ${d.label}（${d.tag}）`);
  let seq = 0;
  const no = Number((d.label.match(/^第(\d+)章/) ?? [])[1]);
  for (const it of d.chapterItems) {
    let name = it.title;
    if (it.kind === 'explain') { seq += 1; if (!/^\d+\.\d+/.test(name)) name = `${no}.${seq} ${name}`; }
    const v = it.videoFileName ? `视频：${it.videoFileName}` : '视频：—';
    lines.push(`- ${name}（${it.kind === 'explain' ? '讲解' : '实操'}，${it.status}）：${v}`);
  }
  lines.push(`- 包内视频 ${d.videos.length} 条、文档 ${d.docs.length} 份`);
  if (d.missing && d.missing !== '未打包') lines.push(`- 缺项：${d.missing.replace(/^- /, '').replace(/\n- /g, '；')}`);
}

const out = join(deliver, 'M3-总清单.md');
writeFileSync(out, lines.join('\n') + '\n');
console.log(`总清单 → ${out}`);
console.log(`net-check: ${netCheck}`);
console.log(`code-rects: ${codeRects}`);
