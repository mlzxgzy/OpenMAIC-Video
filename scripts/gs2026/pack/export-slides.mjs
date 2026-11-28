#!/usr/bin/env node
/**
 * 导出四门课程全部讲解课件的 PPTX 到 .course-slides/<courseId>/<stageId>.pptx
 * 用法：node scripts/gs2026/pack/export-slides.mjs [--only M1,M2] [--force]
 */
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const BASE = process.env.COURSE_BASE || 'http://127.0.0.1:3000';
const COOKIE = process.env.COURSE_DESK_COOKIE || 'anonymous_id=b4b00be5-bdec-478f-8d14-3541262bf619';
const COURSES = {
  M1: 'course-SIL5iQWNkhjF',
  M2: 'course-FLbg3DoAU2tV',
  M3: 'course-wruUio6BhwTV',
  M4: 'course-hJi404zu6I0T',
};
const argv = process.argv.slice(2);
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1].split(',') : Object.keys(COURSES);
const force = argv.includes('--force');
const OUT_ROOT = join(ROOT, '.course-slides');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable', args: ['--no-sandbox'] });
const plan = [];

for (const module of only) {
  const courseId = COURSES[module];
  if (!courseId) throw new Error(`unknown module ${module}`);
  const course = await (await fetch(`${BASE}/api/courses/${courseId}`, { headers: { cookie: COOKIE } })).json();
  const explains = course.items.filter((it) => it.kind === 'explain' && it.stageId);
  console.log(`[${module}] ${courseId} explains=${explains.length}`);
  const dir = join(OUT_ROOT, courseId);
  mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  await ctx.addCookies([{ name: 'anonymous_id', value: COOKIE.split('=')[1], url: BASE }]);
  const page = await ctx.newPage();
  for (const [idx, item] of explains.entries()) {
    const out = join(dir, `${item.stageId}.pptx`);
    const unit = (item.title.match(/^(\d+\.\d+)/) ?? [null, '?'])[1];
    plan.push({ module, courseId, stageId: item.stageId, unit, title: item.title, groupLabel: item.groupLabel, out });
    if (existsSync(out) && !force) { console.log(`  [${idx + 1}/${explains.length}] skip ${unit} ${item.stageId}`); continue; }
    let ok = false;
    for (let attempt = 1; attempt <= 3 && !ok; attempt += 1) {
      try {
        await page.goto(`${BASE}/classroom/${item.stageId}`, { waitUntil: 'networkidle', timeout: 90000 });
        await page.waitForTimeout(2200);
        await page.getByRole('button', { name: /导出 PPTX/ }).first().click();
        await page.waitForTimeout(600);
        const trigger = page.getByRole('menuitem', { name: /^导出 PPTX/ }).first();
        await trigger.hover();
        await page.waitForTimeout(700);
        const dl = page.waitForEvent('download', { timeout: 180000 });
        await page.getByRole('menuitem', { name: /含占位页/ }).first().click();
        const d = await dl;
        await d.saveAs(out);
        ok = true;
      } catch (err) {
        console.log(`  ! attempt ${attempt} failed ${unit}: ${String(err).slice(0, 160)}`);
        await page.waitForTimeout(1500);
      }
    }
    console.log(`  [${idx + 1}/${explains.length}] ${ok ? 'ok' : 'FAIL'} ${unit} ${item.stageId}`);
  }
  await ctx.close();
}
writeFileSync(join(OUT_ROOT, 'plan.json'), JSON.stringify(plan, null, 2));
await browser.close();
const failed = plan.filter((p) => !existsSync(p.out));
console.log(`done: ${plan.length} decks, missing ${failed.length}`);
if (failed.length) process.exitCode = 1;
