#!/usr/bin/env node
/**
 * 无人值守出片：用 Playwright 打开课程页，反复点「出片 → 开始出片」，直到没有可出片条目。
 *
 * 出片必须跑在浏览器里（打包、渲染轮询、回传都在客户端的 worker 里），
 * 所以批量时由这个脚本托管一个常开页面，不需要人工盯着。
 *
 * 用法：
 *   node export-course.mjs --course course-… --cookie "anonymous_id=…"
 *   node export-course.mjs --course course-… --hours 6 --headed
 */
import { chromium } from '@playwright/test';
import { api, cookieOf, parseArgs, log, sleep, BASE } from './lib.mjs';

const args = parseArgs();
const cookie = cookieOf(args);
const courseId = typeof args.course === 'string' ? args.course : null;
if (!courseId) {
  console.error('用法：node export-course.mjs --course course-… --cookie "anonymous_id=…"');
  process.exit(2);
}
const hours = Number(args.hours ?? 6);
const deadline = Date.now() + hours * 3600_000;
const headless = !args.headed;

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome-stable',
  headless,
  args: ['--no-sandbox'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const [name, value] = cookie.split('=');
await context.addCookies([{ name, value, url: BASE }]);
const page = await context.newPage();
page.on('console', (msg) => {
  if (msg.type() === 'error') log(`浏览器错误：${msg.text().slice(0, 120)}`);
});

await page.goto(`${BASE}/courses/${courseId}`, { waitUntil: 'networkidle' });
await page.waitForTimeout(2500);
log(`已打开课程页：${courseId}`);

async function candidates() {
  const detail = await api(`/api/courses/${courseId}`, { cookie });
  const items = detail.items ?? [];
  const exportable = items.filter(
    (i) => i.kind === 'explain' && i.status === 'ready' && i.stageId && !i.videoFileName,
  );
  const itemsWithVideo = items.filter((i) => i.videoFileName).length;
  return { exportable: exportable.length, withVideo: itemsWithVideo, detail };
}

let last = '';
while (Date.now() < deadline) {
  const state = await candidates();
  const line = `可出片 ${state.exportable} · 已完成 ${state.withVideo}/${state.detail.items.length}`;
  if (line !== last) {
    log(line);
    last = line;
  }
  if (state.exportable === 0) {
    log('没有待出片的条目，收尾。');
    break;
  }

  const openButton = page.getByRole('button', { name: /^出片/ }).first();
  if ((await openButton.count()) === 0 || (await openButton.isDisabled())) {
    log('出片按钮不可用，等 30 秒再试');
    await sleep(30_000);
    continue;
  }
  await openButton.click();
  await page.waitForTimeout(800);
  const startButton = page.getByRole('button', { name: '开始出片' }).first();
  if ((await startButton.count()) > 0 && !(await startButton.isDisabled())) {
    await startButton.click();
    log('已触发一批出片');
    await page.waitForTimeout(1500);
  }
  const close = page.getByRole('button', { name: '关闭' }).first();
  if ((await close.count()) > 0) await close.click().catch(() => {});
  await sleep(20_000);
}

await browser.close();
