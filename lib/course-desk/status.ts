/**
 * 条目状态的推导：状态是算出来的，不是存出来的（概念稿 §4.3）。
 *
 * 优先级从高到低 —— 先看是否要人管（接管 / 失败），再看是否在跑，最后才看
 * 内容在不在、要不要重做：
 *
 *   1. needs_takeover  最近一 take 的录制停在接管点
 *   2. failed          最近一 take 的录制失败
 *   3. producing       最近一 take 的录制还在跑
 *   4. stale           有内容，但 brief 变了（产出没跟上需求）
 *   5. ready           有内容
 *   6. planned         还没有内容
 */
import { createHash } from 'node:crypto';

import {
  COURSE_DESK_ACTIVE_REC_PHASES,
  type CourseDeskCourseStats,
  type CourseDeskItemStatus,
  type CourseDeskRecPhase,
} from './types';

/** 冻结 brief 的指纹；没有 brief 就没有"过期"这回事，返回 null。 */
export function hashBrief(brief: string | null): string | null {
  const trimmed = brief?.trim();
  if (!trimmed) return null;
  return createHash('sha256').update(trimmed, 'utf8').digest('hex');
}

export interface DeriveItemStatusInput {
  contentId: string | null;
  brief: string | null;
  briefHash: string | null;
  /** 该条目 take 最大的那次录制；M1 起还要并入最近一次 generation run 的状态。 */
  latestRecJob: { take: number; phase: CourseDeskRecPhase } | null;
}

export function deriveItemStatus(input: DeriveItemStatusInput): CourseDeskItemStatus {
  const phase = input.latestRecJob?.phase;
  if (phase === 'needs_takeover') return 'needs_takeover';
  if (phase === 'failed') return 'failed';
  if (phase && COURSE_DESK_ACTIVE_REC_PHASES.includes(phase)) return 'producing';

  if (input.contentId) {
    const expected = hashBrief(input.brief);
    if (expected !== null && expected !== input.briefHash) return 'stale';
    return 'ready';
  }
  return 'planned';
}

/** 课程进度：完成数 = ready；异常数 = 需要人看的三种状态。 */
export function computeCourseStats(
  items: Array<{ status: CourseDeskItemStatus; durationSeconds: number | null }>,
): CourseDeskCourseStats {
  let ready = 0;
  let attention = 0;
  let totalDurationSeconds = 0;
  for (const item of items) {
    if (item.status === 'ready') {
      ready += 1;
      totalDurationSeconds += item.durationSeconds ?? 0;
    } else if (
      item.status === 'failed' ||
      item.status === 'needs_takeover' ||
      item.status === 'stale'
    ) {
      attention += 1;
    }
  }
  const total = items.length;
  return {
    total,
    ready,
    attention,
    totalDurationSeconds,
    percent: total === 0 ? 0 : Math.round((ready / total) * 100),
  };
}
