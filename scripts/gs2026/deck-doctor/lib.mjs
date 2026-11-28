#!/usr/bin/env node
/**
 * deck-doctor 共用：plan / stage API / 基础工具。
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export const BASE = process.env.COURSE_BASE || 'http://127.0.0.1:3000';
export const COOKIE =
  process.env.COURSE_DESK_COOKIE || 'anonymous_id=b4b00be5-bdec-478f-8d14-3541262bf619';
export const CHROME = '/usr/bin/google-chrome-stable';
export const CANVAS_W = 1000;
export const CANVAS_H = 562.5;

export function loadPlan() {
  const plan = JSON.parse(readFileSync(join(ROOT, '.course-slides/plan.json'), 'utf8'));
  return plan;
}

export async function getStage(stageId) {
  const res = await fetch(`${BASE}/api/stages/${stageId}`, { headers: { cookie: COOKIE } });
  if (!res.ok) throw new Error(`GET stage ${stageId}: ${res.status}`);
  return res.json();
}

export async function putStage(stageId, doc) {
  const body = JSON.stringify({
    stage: doc.stage,
    scenes: doc.scenes,
    ...(doc.outline ? { outline: doc.outline } : {}),
  });
  const res = await fetch(`${BASE}/api/stages/${stageId}`, {
    method: 'PUT',
    headers: { cookie: COOKIE, 'content-type': 'application/json' },
    body,
  });
  if (!res.ok)
    throw new Error(`PUT stage ${stageId}: ${res.status} ${(await res.text()).slice(0, 300)}`);
}

export const round1 = (n) => Math.round(n * 10) / 10;
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
