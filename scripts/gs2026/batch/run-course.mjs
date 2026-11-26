#!/usr/bin/env node
/**
 * 把一门课的讲解条目排产并盯到收尾：触发排产、保持队列有请求可 pump、失败自动重做。
 *
 * 生成在服务端跑，但队列由「有人请求课程」触发；脚本每轮 GET 一次课程详情，
 * 既看进度也顺带把队列推进。渲染成片另跑 export-course.mjs。
 *
 * 用法：
 *   node run-course.mjs --course course-… --start
 *   node run-course.mjs --course course-… --start --hours 10 --max-redo 3
 *   node run-course.mjs --course course-… --dry        # 只看会排哪些，不动
 */
import { api, cookieOf, parseArgs, log, sleep } from './lib.mjs';

const args = parseArgs();
const cookie = cookieOf(args);
const courseId = typeof args.course === 'string' ? args.course : null;
if (!courseId) {
  console.error('用法：node run-course.mjs --course course-… [--start] [--hours 8] [--max-redo 3]');
  process.exit(2);
}
const start = Boolean(args.start);
const dry = Boolean(args.dry);
const hours = Number(args.hours ?? 8);
const intervalMs = Number(args.interval ?? 20) * 1000;
const maxRedo = Number(args['max-redo'] ?? 3);
const deadline = Date.now() + hours * 3600_000;

let started = false;
const redoCount = new Map();
let lastLine = '';

function countsOf(items) {
  return items.reduce((acc, item) => {
    acc[item.status] = (acc[item.status] ?? 0) + 1;
    return acc;
  }, {});
}

while (Date.now() < deadline) {
  let detail = await api(`/api/courses/${courseId}`, { cookie });
  let items = detail.items ?? [];
  let counts = countsOf(items);
  let explainPlanned = items.filter((i) => i.kind === 'explain' && i.status === 'planned');
  const line = `ready ${counts.ready ?? 0} · queued ${counts.queued ?? 0} · producing ${counts.producing ?? 0} · failed ${counts.failed ?? 0} · planned ${counts.planned ?? 0}`;
  if (line !== lastLine) {
    log(line);
    lastLine = line;
  }

  if (start && !started) {
    if (dry) {
      log(`dry-run：会排产 ${explainPlanned.length} 条讲解条目，然后等它们跑完。`);
      process.exit(0);
    }
    const plan = await api(`/api/courses/${courseId}/plan`, {
      cookie,
      method: 'POST',
      body: { start: true },
    });
    log(
      `已触发排产：queued=${plan.queued ?? 0} dispatched=${plan.dispatched ?? 0}${plan.pumpError ? ` pumpError=${plan.pumpError}` : ''}`,
    );
    started = true;
    // 排产后立刻重读一次：否则本轮仍拿排产前的 counts 判定「已收尾」而提前退出。
    detail = await api(`/api/courses/${courseId}`, { cookie });
    items = detail.items ?? [];
    counts = countsOf(items);
    explainPlanned = items.filter((i) => i.kind === 'explain' && i.status === 'planned');
    const queuedLine = `ready ${counts.ready ?? 0} · queued ${counts.queued ?? 0} · producing ${counts.producing ?? 0} · failed ${counts.failed ?? 0} · planned ${counts.planned ?? 0}`;
    if (queuedLine !== lastLine) {
      log(queuedLine);
      lastLine = queuedLine;
    }
  }

  const failed = items.filter((item) => item.status === 'failed');
  for (const item of failed) {
    const attempt = redoCount.get(item.id) ?? 0;
    if (attempt >= maxRedo) {
      log(`跳过重做（已 ${attempt} 次）：${item.title}`);
      continue;
    }
    redoCount.set(item.id, attempt + 1);
    try {
      const result = await api(`/api/courses/${courseId}/items/${item.id}/redo`, {
        cookie,
        method: 'POST',
      });
      log(`重做：${item.title} → dispatched=${result.dispatched ?? 0}`);
    } catch (error) {
      log(`重做失败：${item.title} — ${error.message}`);
    }
  }

  const active = (counts.queued ?? 0) + (counts.producing ?? 0) + (counts.failed ?? 0);
  if (active === 0) {
    log(
      `收尾：${explainPlanned.length === 0 ? '讲解条目都已完成' : `还有 ${explainPlanned.length} 条未排产`}`,
    );
    break;
  }
  await sleep(intervalMs);
}
