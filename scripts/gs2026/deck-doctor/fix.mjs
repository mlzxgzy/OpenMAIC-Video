#!/usr/bin/env node
/** deck-doctor fix v2：只改几何/字号（墨水盒口径），写回 /api/stages。 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { mkdirSync as mkdir2, writeFileSync as write2 } from 'node:fs';
import { CANVAS_H, CANVAS_W, ROOT, getStage, putStage, round1 } from './lib.mjs';

const argv = process.argv.slice(2);
const scanPath = argv.includes('--scan')
  ? argv[argv.indexOf('--scan') + 1]
  : '.tmp/doctor/scan.json';
const dry = argv.includes('--dry');
const margin = 18;
const scan = JSON.parse(readFileSync(join(ROOT, scanPath), 'utf8'));
const stats = { decks: 0, scenes: 0, fixed: 0, unresolved: 0, details: [] };
const unresolved = [];

function setFont(html, newPx) {
  if (typeof html !== 'string') return null;
  let hit = false;
  const out = html.replace(/font-size:\s*([\d.]+)px/g, () => {
    hit = true;
    return `font-size:${newPx}px`;
  });
  return hit ? out : null;
}
function clampGeom(el) {
  el.width = round1(Math.min(el.width, CANVAS_W - margin * 2));
  el.height = round1(Math.min(el.height, CANVAS_H - margin * 2));
  el.left = round1(Math.min(Math.max(el.left, margin), CANVAS_W - margin - el.width));
  el.top = round1(Math.min(Math.max(el.top, margin), CANVAS_H - margin - el.height));
}
function ratio(a, b) {
  const ix = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
  const iy = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
  if (ix <= 0 || iy <= 0) return 0;
  return (ix * iy) / Math.min(a.width * a.height, b.width * b.height);
}
function cardOf(elements, el) {
  let best = null;
  let bestRatio = 0;
  for (const sh of elements) {
    if (sh.type !== 'shape') continue;
    const r = ratio(el, sh);
    if (r > bestRatio) {
      bestRatio = r;
      best = sh;
    }
  }
  return bestRatio > 0.35 ? best : null;
}
function roomBelow(elements, el) {
  let next = CANVAS_H - margin;
  for (const other of elements) {
    if (other === el || other.type === 'shape') continue;
    const horizontal = other.left < el.left + el.width && other.left + other.width > el.left;
    if (horizontal && other.top > el.top + el.height - 2) next = Math.min(next, other.top - 8);
  }
  return Math.max(24, next - el.top);
}

for (const deck of scan.decks) {
  stats.decks += 1;
  let doc;
  try {
    doc = await getStage(deck.stageId);
  } catch (err) {
    unresolved.push({ unit: deck.unit, reason: `load failed ${String(err).slice(0, 100)}` });
    continue;
  }
  const scenes = doc.scenes || [];
  let changed = false;
  for (const page of deck.pages) {
    const scene = scenes[page.sceneIndex];
    const elements = scene?.content?.canvas?.elements;
    if (!Array.isArray(elements)) continue;
    stats.scenes += 1;
    const byId = new Map(elements.map((e) => [e.id, e]));
    const measured = new Map(page.elements.map((e) => [e.id, e]));

    for (const issue of page.issues) {
      const el = byId.get(issue.elementId);
      const m = measured.get(issue.elementId);
      if (!el || !m || el.rotate) continue;
      if (issue.kind === 'out-of-page') {
        clampGeom(el);
        changed = true;
        stats.fixed += 1;
        stats.details.push({
          stageId: deck.stageId,
          scene: page.sceneIndex,
          id: el.id,
          fix: 'clamp-geom',
        });
        continue;
      }
      if (issue.kind === 'text-spill-box') {
        const spill = Math.max(
          0,
          m.ink.top + m.ink.height - (m.top + m.height),
          m.ink.left + m.ink.width - (m.left + m.width),
        );
        const need = round1(el.height + spill + 4);
        const card = cardOf(elements, el);
        const cardRoom = card ? Math.max(24, card.top + card.height - 8 - el.top) : Infinity;
        const room = Math.min(roomBelow(elements, el), cardRoom);
        if (need <= room) {
          el.height = need;
          clampGeom(el);
          changed = true;
          stats.fixed += 1;
          stats.details.push({
            stageId: deck.stageId,
            scene: page.sceneIndex,
            id: el.id,
            fix: 'grow-height',
            to: need,
          });
        } else {
          const fs = Number(m.fontSize || 0) || 16;
          const factor = Math.max(0.7, Math.min(room / (m.ink.height + spill), 1));
          const newFs = Math.max(14, Math.floor(fs * factor));
          const html = setFont(el.content, newFs);
          if (html) {
            el.content = html;
            el.height = Math.min(el.height, room);
            clampGeom(el);
            changed = true;
            stats.fixed += 1;
            stats.details.push({
              stageId: deck.stageId,
              scene: page.sceneIndex,
              id: el.id,
              fix: 'shrink-font',
              from: fs,
              to: newFs,
            });
          } else {
            stats.unresolved += 1;
            unresolved.push({
              unit: deck.unit,
              scene: page.sceneIndex,
              id: el.id,
              kind: issue.kind,
              reason: 'no inline font-size',
            });
          }
        }
        continue;
      }
      if (issue.kind === 'text-spill-card') {
        const cardId = issue.detail.match(/card=(\S+)/)?.[1];
        const card = byId.get(cardId);
        if (!card) continue;
        const inkBottom = m.ink.top + m.ink.height;
        const inkRight = m.ink.left + m.ink.width;
        const needH = round1(Math.max(card.height, inkBottom - card.top + 12));
        const needW = round1(Math.max(card.width, inkRight - card.left + 14));
        if (needH <= CANVAS_H - margin - card.top) {
          card.height = needH;
          if (needW <= CANVAS_W - margin - card.left) card.width = needW;
          clampGeom(card);
          changed = true;
          stats.fixed += 1;
          stats.details.push({
            stageId: deck.stageId,
            scene: page.sceneIndex,
            id: card.id,
            fix: 'grow-card',
            to: needH,
          });
        } else {
          const fs = Number(m.fontSize || 0) || 16;
          const newFs = Math.max(14, Math.floor(fs * 0.92));
          const html = setFont(el.content, newFs);
          if (html) {
            el.content = html;
            changed = true;
            stats.fixed += 1;
            stats.details.push({
              stageId: deck.stageId,
              scene: page.sceneIndex,
              id: el.id,
              fix: 'shrink-font',
              from: fs,
              to: newFs,
            });
          } else {
            stats.unresolved += 1;
            unresolved.push({
              unit: deck.unit,
              scene: page.sceneIndex,
              id: el.id,
              kind: issue.kind,
              reason: 'no room & no font',
            });
          }
        }
        continue;
      }
      if (issue.kind === 'loose-box' && el.type === 'text') {
        const target = round1(Math.max(32, m.ink.height + 18));
        if (target < el.height * 0.85) {
          el.height = target;
          clampGeom(el);
          changed = true;
          stats.fixed += 1;
          stats.details.push({
            stageId: deck.stageId,
            scene: page.sceneIndex,
            id: el.id,
            fix: 'shrink-box',
            to: target,
          });
        }
        continue;
      }
      if (issue.kind === 'code-clip-y') {
        const dl = Math.max(0, (m.codeScrollH || 0) - (m.codeClientH || 0));
        const need = round1(el.height + dl + 8);
        const room = roomBelow(elements, el);
        if (need <= room) {
          el.height = need;
          clampGeom(el);
          changed = true;
          stats.fixed += 1;
          stats.details.push({
            stageId: deck.stageId,
            scene: page.sceneIndex,
            id: el.id,
            fix: 'grow-code',
            to: need,
          });
        } else {
          const fs = Number(el.fontSize || m.fontSize || 12) || 12;
          const newFs = Math.max(10, Math.floor(fs * 0.85));
          if (newFs < fs) {
            el.fontSize = newFs;
            el.height = Math.min(el.height, room);
            clampGeom(el);
            changed = true;
            stats.fixed += 1;
            stats.details.push({
              stageId: deck.stageId,
              scene: page.sceneIndex,
              id: el.id,
              fix: 'shrink-code-font',
              from: fs,
              to: newFs,
            });
          } else {
            stats.unresolved += 1;
            unresolved.push({
              unit: deck.unit,
              scene: page.sceneIndex,
              id: el.id,
              kind: issue.kind,
              reason: 'font floor',
            });
          }
        }
        continue;
      }
      if (issue.kind === 'code-clip-x') {
        const dw = Math.max(0, (m.codeScrollW || 0) - (m.codeClientW || 0));
        const fs = Number(el.fontSize || m.fontSize || 12) || 12;
        const usable = Math.max(80, el.width - 36);
        const factor = Math.max(0.7, usable / (usable + dw));
        const newFs = Math.max(10, Math.floor(fs * factor));
        if (newFs < fs) {
          el.fontSize = newFs;
          clampGeom(el);
          changed = true;
          stats.fixed += 1;
          stats.details.push({
            stageId: deck.stageId,
            scene: page.sceneIndex,
            id: el.id,
            fix: 'narrow-code-font',
            from: fs,
            to: newFs,
          });
        } else {
          stats.unresolved += 1;
          unresolved.push({
            unit: deck.unit,
            scene: page.sceneIndex,
            id: el.id,
            kind: issue.kind,
            reason: 'font floor',
          });
        }
      }
    }

    // 墨水盒重叠：只处理两个文本元素的实质覆盖
    const texts = elements.filter((e) => e.type === 'text' && !e.rotate);
    const inkMap = new Map(page.elements.map((e) => [e.id, e.ink]));
    for (let i = 0; i < texts.length; i += 1) {
      for (let j = i + 1; j < texts.length; j += 1) {
        const a = texts[i];
        const b = texts[j];
        const ia = inkMap.get(a.id);
        const ib = inkMap.get(b.id);
        if (!ia || !ib) continue;
        const inkA = { ...ia };
        const inkB = { ...ib };
        const r = ratio(inkA, inkB);
        if (r < 0.3) continue;
        const lower = a.top >= b.top ? a : b;
        const upper = lower === a ? b : a;
        const target = round1(upper.top + upper.height + 10);
        if (target + lower.height <= CANVAS_H - margin) {
          lower.top = target;
          changed = true;
          stats.fixed += 1;
          stats.details.push({
            stageId: deck.stageId,
            scene: page.sceneIndex,
            id: lower.id,
            fix: 'nudge-apart',
            to: target,
          });
        } else {
          stats.unresolved += 1;
          unresolved.push({
            unit: deck.unit,
            scene: page.sceneIndex,
            id: lower.id,
            kind: 'ink-overlap',
            reason: `ratio=${r.toFixed(2)}`,
          });
        }
      }
    }
  }
  if (changed && !dry) {
    try {
      mkdir2(join(ROOT, '.tmp/doctor/backup'), { recursive: true });
      write2(join(ROOT, '.tmp/doctor/backup', `${deck.stageId}.json`), JSON.stringify(doc));
      await putStage(deck.stageId, doc);
      stats.details.push({ stageId: deck.stageId, unit: deck.unit, saved: true });
    } catch (err) {
      unresolved.push({ unit: deck.unit, reason: `save failed ${String(err).slice(0, 200)}` });
    }
  }
}

mkdirSync(join(ROOT, '.tmp/doctor'), { recursive: true });
writeFileSync(
  join(ROOT, '.tmp/doctor/fix.json'),
  JSON.stringify({ generatedAt: new Date().toISOString(), dry, stats, unresolved }, null, 1),
);
console.log(
  `decks=${stats.decks} scenes=${stats.scenes} fixed=${stats.fixed} unresolved=${stats.unresolved}${dry ? ' (dry)' : ''}`,
);
