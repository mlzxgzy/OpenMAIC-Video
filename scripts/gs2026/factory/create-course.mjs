#!/usr/bin/env node
// 建课 → 导入条目 → 设音色 → 排产。跨平台通用（M1/M2/M3/M4 同一套接口）。
//
// 用法：
//   node scripts/gs2026/factory/create-course.mjs \
//     --title "网络构建（Cisco）" --goal "…Cisco IOS…" \
//     --items docs/gs2026/import/M3-explain12.json \
//     --voice qwen-tts:Ethan:1 --start
//
// 只走课程台公开接口；Cookie 取 --cookie 或 COURSE_DESK_COOKIE。
import fs from 'node:fs';

import { api, cookieOf, parseArgs } from '../batch/lib.mjs';

const args = parseArgs();
const cookie = cookieOf(args);
const title = args.title;
const goal = typeof args.goal === 'string' ? args.goal : null;
const itemsPath = args.items;
if (!title || !itemsPath) {
  console.error(
    '用法: create-course.mjs --title <课程名> [--goal <目标>] --items <import.json> [--voice provider:voice:speed] [--start]',
  );
  process.exit(1);
}

const doc = JSON.parse(fs.readFileSync(itemsPath, 'utf8'));
const items = Array.isArray(doc.items) ? doc.items : doc;
if (!Array.isArray(items) || items.length === 0) {
  console.error('import 文件里没有 items');
  process.exit(1);
}

function voiceOf(spec) {
  if (!spec) return undefined;
  const [providerId, voiceId, speed] = String(spec).split(':');
  if (!providerId || !voiceId) throw new Error(`音色格式应为 provider:voice:speed，收到 ${spec}`);
  return { providerId, voiceId, speed: speed ? Number(speed) : 1 };
}

const created = await api('/api/courses', {
  cookie,
  method: 'POST',
  body: { title, goal, ...(voiceOf(args.voice) ? { narrationVoice: voiceOf(args.voice) } : {}) },
});
const courseId = created.course.id;
console.log(`课程已建：${courseId}  ${created.course.title}`);

const payload = items.map((item) => ({
  title: item.title,
  kind: item.kind ?? 'explain',
  brief: item.brief ?? null,
  groupLabel: item.groupLabel ?? null,
}));
const added = await api(`/api/courses/${courseId}/items`, {
  cookie,
  method: 'POST',
  body: { items: payload },
});
console.log(`已导入 ${added.items.length} 条（${payload.filter((i) => i.kind === 'explain').length} 讲解 / ${payload.filter((i) => i.kind === 'lab').length} 实操）`);

if (args.voice) {
  await api(`/api/courses/${courseId}`, {
    cookie,
    method: 'PATCH',
    body: { narrationVoice: voiceOf(args.voice) },
  });
  console.log(`音色已设：${args.voice}`);
}

if (args.start) {
  const planned = await api(`/api/courses/${courseId}/plan`, {
    cookie,
    method: 'POST',
    body: { start: true },
  });
  console.log(`已排产并启动：${JSON.stringify(planned).slice(0, 200)}`);
}

console.log(`COURSE_ID=${courseId}`);
