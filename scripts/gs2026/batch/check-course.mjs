#!/usr/bin/env node
/**
 * 出一份课程体检表：条目状态、课件/成片、时长、生产队列，并列出需要处理的行。
 * 只读，不改任何数据；有异常时退出码 1，适合在批量前后各跑一次。
 */
import { api, cookieOf, parseArgs, log } from './lib.mjs';

const args = parseArgs();
const cookie = cookieOf(args);
const courseId = typeof args.course === 'string' ? args.course : null;
if (!courseId) {
  console.error('用法：node check-course.mjs --course course-… [--cookie "anonymous_id=…"]');
  process.exit(2);
}

const detail = await api(`/api/courses/${courseId}`, { cookie });
const items = detail.items ?? [];
const byStatus = items.reduce((acc, item) => {
  acc[item.status] = (acc[item.status] ?? 0) + 1;
  return acc;
}, {});

log(`课程：${detail.course.title}`);
log(`统计：${JSON.stringify(detail.stats)}  状态：${JSON.stringify(byStatus)}`);
console.log('');
console.log('状态      类型  时长   课件  成片  标题');
const problems = [];
for (const item of items) {
  const duration = item.durationSeconds ? `${item.durationSeconds}s` : '—';
  const stage = item.stageId ? '✓' : '—';
  const video = item.videoFileName ? '✓' : '—';
  const production = item.production?.state ? ` (${item.production.state})` : '';
  const line = `${item.status.padEnd(9)} ${item.kind.padEnd(5)} ${duration.padEnd(6)} ${stage.padEnd(5)} ${video.padEnd(5)} ${item.title}${production}`;
  console.log(line);

  if (item.status === 'failed' && item.lastError)
    problems.push(`失败：${item.title} — ${item.lastError.slice(0, 80)}`);
  if (item.status === 'ready' && item.kind === 'explain' && !item.stageId)
    problems.push(`缺课件：${item.title}`);
  if (item.status === 'ready' && !item.videoFileName) problems.push(`缺成片：${item.title}`);
  if (item.status === 'planned' && item.kind === 'explain') problems.push(`未排产：${item.title}`);
}

const counts = {
  ready: byStatus.ready ?? 0,
  planned: byStatus.planned ?? 0,
  queued: byStatus.queued ?? 0,
  producing: byStatus.producing ?? 0,
  failed: byStatus.failed ?? 0,
  stale: byStatus.stale ?? 0,
  needs_takeover: byStatus.needs_takeover ?? 0,
};

console.log('');
if (problems.length) {
  console.log(`需要处理 ${problems.length} 项：`);
  for (const line of problems) console.log(`  - ${line}`);
} else {
  console.log('没有发现需要处理的条目。');
}

const done = counts.ready === items.length;
process.exit(problems.length === 0 && done ? 0 : 1);
