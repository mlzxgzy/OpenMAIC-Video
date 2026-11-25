/**
 * 条目状态的推导：状态是算出来的，不是存出来的（概念稿 §4.3）。
 *
 * 优先级从高到低 —— 先看是否要人管（接管 / 失败），再看是否在跑，再看是否
 * 排队等资源，最后才看内容在不在、要不要重做：
 *
 *   1. needs_takeover  最近一 take 的录制停在接管点
 *   2. failed          录制失败，或 run 停了（paused/ended）却没产出
 *   3. producing       录制在跑，或 generation run 在跑
 *   4. queued          已确认排产，正在等并发位
 *   5. stale           有内容，但 brief 变了（产出没跟上需求）
 *   6. ready           有内容
 *   7. planned         还没有内容
 */
import { createHash } from 'node:crypto';

import {
  COURSE_DESK_ACTIVE_REC_PHASES,
  COURSE_DESK_ACTIVE_RUN_STATES,
  COURSE_DESK_FAILED_RUN_STATES,
  type CourseDeskCourseStats,
  type CourseDeskItemStatus,
  type CourseDeskRecPhase,
  type CourseDeskRunState,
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
  /** 该条目 take 最大的那次录制。 */
  latestRecJob: { take: number; phase: CourseDeskRecPhase } | null;
  /** 非空 = 已确认排产、等并发位（M1）。 */
  productionRequestedAt?: string | null;
  /** 本条的 generation run 状态（M1）；没有 run 为 null。 */
  runState?: CourseDeskRunState | null;
  /** 上一次排产失败的原因；派发失败时 run 根本不存在，靠它显形。 */
  lastError?: string | null;
}

export function deriveItemStatus(input: DeriveItemStatusInput): CourseDeskItemStatus {
  const phase = input.latestRecJob?.phase;
  if (phase === 'needs_takeover') return 'needs_takeover';
  if (phase === 'failed') return 'failed';

  const runState = input.runState ?? null;
  if (runState && COURSE_DESK_FAILED_RUN_STATES.includes(runState) && !input.contentId) {
    return 'failed';
  }
  if (runState === 'completed' && !input.contentId) return 'failed';

  if (runState && COURSE_DESK_ACTIVE_RUN_STATES.includes(runState)) return 'producing';
  if (phase && COURSE_DESK_ACTIVE_REC_PHASES.includes(phase)) return 'producing';
  if (input.productionRequestedAt) return 'queued';
  if (input.lastError && !input.contentId) return 'failed';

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
