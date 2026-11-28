#!/usr/bin/env node
/**
 * deck-doctor scan v2：真实渲染测量（墨水盒 ink / 卡片 contain / 代码裁切 / 页外），输出 JSON+报告+截图。
 * 用法：node scripts/gs2026/deck-doctor/scan.mjs [--only M1,M2] [--out .tmp/doctor/scan.json]
 */
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BASE,
  CANVAS_H,
  CANVAS_W,
  CHROME,
  COOKIE,
  ROOT,
  getStage,
  loadPlan,
  round1,
} from './lib.mjs';

const argv = process.argv.slice(2);
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1].split(',') : null;
const outPath = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : '.tmp/doctor/scan.json';
const stagesArg = argv.includes('--stages') ? argv[argv.indexOf('--stages') + 1].split(',') : null;
mkdirSync(join(ROOT, '.tmp/doctor'), { recursive: true });
mkdirSync(join(ROOT, '.tmp/doctor/shots'), { recursive: true });

const plan = loadPlan().filter(
  (p) => (!only || only.includes(p.module)) && (!stagesArg || stagesArg.includes(p.stageId)),
);
console.log(`scan ${plan.length} decks`);

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addCookies([{ name: 'anonymous_id', value: COOKIE.split('=')[1], url: BASE }]);

const decks = [];
let totalPages = 0;
let shotCount = 0;

for (let i = 0; i < plan.length; i += 1) {
  const deck = plan[i];
  const page = await ctx.newPage();
  let sceneCount = 9;
  try {
    const doc = await getStage(deck.stageId);
    sceneCount = Array.isArray(doc.scenes) ? doc.scenes.length : 9;
  } catch {
    /* default */
  }
  const pages = [];
  try {
    await page.goto(`${BASE}/classroom/${deck.stageId}`, {
      waitUntil: 'domcontentloaded',
      timeout: 120000,
    });
    await page.waitForTimeout(2200);
    let prevSig = '';
    for (let s = 0; s < sceneCount; s += 1) {
      const measured = await page.evaluate(() => {
        const nodes = [...document.querySelectorAll('[data-maic-element-id]')];
        if (!nodes.length) return null;
        const canvasRect = nodes[0].parentElement.getBoundingClientRect();
        const scale = canvasRect.width / 1000;
        const toLocal = (r) => ({
          left: (r.left - canvasRect.left) / scale,
          top: (r.top - canvasRect.top) / scale,
          width: r.width / scale,
          height: r.height / scale,
        });
        const union = (a, b) => ({
          left: Math.min(a.left, b.left),
          top: Math.min(a.top, b.top),
          right: Math.max(a.right, b.right),
          bottom: Math.max(a.bottom, b.bottom),
          width: 0,
          height: 0,
        });
        const inkOf = (root) => {
          const range = document.createRange();
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          let box = null;
          while (walker.nextNode()) {
            const t = walker.currentNode;
            if (!t.nodeValue || !t.nodeValue.trim()) continue;
            range.selectNodeContents(t);
            const r = range.getBoundingClientRect();
            if (!r.width && !r.height) continue;
            box = box
              ? union(box, r)
              : { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: 0, height: 0 };
          }
          if (!box) return null;
          return { left: box.left, top: box.top, right: box.right, bottom: box.bottom };
        };
        const elements = [];
        for (const node of nodes) {
          const id = node.getAttribute('data-maic-element-id');
          const inner = node.querySelector('[class*="base-element-"]');
          if (!inner) continue;
          const cls = String(inner.className);
          const type = (cls.match(/base-element-([a-z]+)/) || [])[1] || 'unknown';
          const content = inner.querySelector('.element-content');
          const codeBody = inner.querySelector('.element-content .overflow-auto');
          const rect = toLocal(inner.getBoundingClientRect());
          const inkRaw = type === 'text' && content ? inkOf(content) : null;
          const ink = inkRaw
            ? toLocal({
                left: inkRaw.left,
                top: inkRaw.top,
                width: inkRaw.right - inkRaw.left,
                height: inkRaw.bottom - inkRaw.top,
              })
            : null;
          elements.push({
            id,
            type,
            ...rect,
            ink,
            fontSize: content ? parseFloat(getComputedStyle(content).fontSize) : null,
            codeScrollH: codeBody ? codeBody.scrollHeight : null,
            codeClientH: codeBody ? codeBody.clientHeight : null,
            codeScrollW: codeBody ? codeBody.scrollWidth : null,
            codeClientW: codeBody ? codeBody.clientWidth : null,
          });
        }
        return { scale, elements };
      });
      if (!measured) break;
      const sig = measured.elements.map((e) => e.id).join(',');
      if (sig && sig === prevSig) break;
      prevSig = sig;
      const els = measured.elements.map((e) => ({
        ...e,
        left: round1(e.left),
        top: round1(e.top),
        width: round1(e.width),
        height: round1(e.height),
        ink: e.ink
          ? {
              left: round1(e.ink.left),
              top: round1(e.ink.top),
              width: round1(e.ink.width),
              height: round1(e.ink.height),
            }
          : null,
      }));
      const issues = [];
      const shapes = els.filter((e) => e.type === 'shape');
      for (const el of els) {
        const out =
          el.left < -1 ||
          el.top < -1 ||
          el.left + el.width > CANVAS_W + 1 ||
          el.top + el.height > CANVAS_H + 1;
        if (out)
          issues.push({
            elementId: el.id,
            type: el.type,
            kind: 'out-of-page',
            detail: `${el.left},${el.top} ${el.width}x${el.height}`,
          });
        if (el.type === 'text' && el.ink) {
          const spillBottom = el.ink.top + el.ink.height - (el.top + el.height);
          const spillRight = el.ink.left + el.ink.width - (el.left + el.width);
          if (spillBottom > 3 || spillRight > 3) {
            issues.push({
              elementId: el.id,
              type: 'text',
              kind: 'text-spill-box',
              detail: `+${Math.max(0, round1(spillBottom))}y +${Math.max(0, round1(spillRight))}x`,
            });
          }
          let best = null;
          let bestRatio = 0;
          for (const sh of shapes) {
            const ix =
              Math.min(el.left + el.width, sh.left + sh.width) - Math.max(el.left, sh.left);
            const iy = Math.min(el.top + el.height, sh.top + sh.height) - Math.max(el.top, sh.top);
            if (ix <= 0 || iy <= 0) continue;
            const ratio = (ix * iy) / (el.width * el.height);
            if (ratio > bestRatio) {
              bestRatio = ratio;
              best = sh;
            }
          }
          if (best && bestRatio > 0.35) {
            const spill = Math.max(
              el.ink.left + el.ink.width - (best.left + best.width),
              el.ink.top + el.ink.height - (best.top + best.height),
            );
            const spillLeft = best.left - el.ink.left;
            const spillTop = best.top - el.ink.top;
            const worst = Math.max(spill, spillLeft, spillTop);
            if (worst > 8)
              issues.push({
                elementId: el.id,
                type: 'text',
                kind: 'text-spill-card',
                detail: `+${round1(worst)}px card=${best.id}`,
              });
          }
          if (el.height - el.ink.height > 24 && el.ink.height > 0 && el.height > 60) {
            issues.push({
              elementId: el.id,
              type: 'text',
              kind: 'loose-box',
              detail: `box=${el.height} ink=${round1(el.ink.height)}`,
            });
          }
        }
        if (el.type === 'code') {
          const dl = (el.codeScrollH ?? 0) - (el.codeClientH ?? 0);
          const dw = (el.codeScrollW ?? 0) - (el.codeClientW ?? 0);
          if (dl > 2)
            issues.push({
              elementId: el.id,
              type: 'code',
              kind: 'code-clip-y',
              detail: `+${dl}px h=${el.height}`,
            });
          if (dw > 2)
            issues.push({
              elementId: el.id,
              type: 'code',
              kind: 'code-clip-x',
              detail: `+${dw}px w=${el.width}`,
            });
        }
      }
      pages.push({ sceneIndex: s, issues, elements: els });
      totalPages += 1;
      if (issues.length && shotCount < 40) {
        await page.screenshot({
          path: join(ROOT, '.tmp/doctor/shots', `${deck.module}-${deck.unit}-p${s + 1}.png`),
        });
        shotCount += 1;
      }
      const next = page.locator('button[aria-label="Next scene"]').first();
      if ((await next.count()) === 0) break;
      if (await next.isDisabled().catch(() => false)) break;
      await next.click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(500);
    }
  } catch (err) {
    console.log(`  ! ${deck.module} ${deck.unit} ${deck.stageId}: ${String(err).slice(0, 160)}`);
  } finally {
    await page.close().catch(() => {});
  }
  const counts = {
    'out-of-page': 0,
    'text-spill-box': 0,
    'text-spill-card': 0,
    'loose-box': 0,
    'code-clip-y': 0,
    'code-clip-x': 0,
  };
  for (const p of pages) for (const it of p.issues) counts[it.kind] = (counts[it.kind] || 0) + 1;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  decks.push({ ...deck, sceneCount, pageCount: pages.length, counts, total, pages });
  console.log(
    `[${i + 1}/${plan.length}] ${deck.module} ${deck.unit} pages=${pages.length} issues=${total} ${JSON.stringify(counts)}`,
  );
}

await browser.close();
writeFileSync(
  join(ROOT, outPath),
  JSON.stringify({ generatedAt: new Date().toISOString(), decks }, null, 1),
);

const sum = (k) => decks.reduce((a, d) => a + (d.counts[k] || 0), 0);
const KINDS = [
  'out-of-page',
  'text-spill-box',
  'text-spill-card',
  'loose-box',
  'code-clip-y',
  'code-clip-x',
];
const lines = [];
lines.push('# PPT Doctor 扫描报告（渲染级 v2）');
lines.push('');
lines.push(`- 时间：${new Date().toISOString()}`);
lines.push(`- deck：${decks.length}，页：${totalPages}`);
lines.push(`- 问题：${KINDS.map((k) => `${k} ${sum(k)}`).join('，')}`);
lines.push('');
lines.push(
  '| 模块 | 单元 | 标题 | 页 | 越界 | 文字出框 | 文字出卡 | 空框 | 代码Y | 代码X | 合计 |',
);
lines.push('|---|---|---|---|---|---|---|---|---|---|---|');
for (const d of decks.sort((a, b) => b.total - a.total)) {
  lines.push(
    `| ${d.module} | ${d.unit} | ${String(d.title).replace(/\|/g, '/').slice(0, 20)} | ${d.pageCount} | ${d.counts['out-of-page']} | ${d.counts['text-spill-box']} | ${d.counts['text-spill-card']} | ${d.counts['loose-box']} | ${d.counts['code-clip-y']} | ${d.counts['code-clip-x']} | ${d.total} |`,
  );
}
mkdirSync(join(ROOT, 'docs/gs2026/deck-doctor'), { recursive: true });
writeFileSync(join(ROOT, 'docs/gs2026/deck-doctor/report-scan.md'), lines.join('\n') + '\n');
console.log(`wrote ${outPath}; screenshots=${shotCount}`);
