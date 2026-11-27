/**
 * 排产泵：把队列里的讲解条目交给生成管线，并守住 owner 的并发上限。
 *
 * 为什么要有这一层：生成器自己的上限是"每个 owner 同时 2 条"，但它不知道
 * 课程台还有多少条在等。课程台自己排队（`production_requested_at`），每次
 * 页面轮询、确认大纲、重做时调一次泵，按容量派发；关掉页面就暂停推进——M1
 * 不做常驻 worker，这是刻意的取舍（计划 §2）。
 *
 * 泵从不抛错：单条派发失败写回条目（`last_error`），调用方照常返回课程详情。
 */
import type { OwnerPrincipal } from '@/lib/server/identity';
import { generationRunConfig } from '@/lib/server/generation/run/config';
import { ActiveRunLimitError } from '@/lib/server/generation/run/store';
import { startGenerationRun } from '@/lib/server/generation/run/start';
import { buildExplainRequirement, detectRequirementPlatform } from '@/lib/course-desk/requirement';
import { buildTaskDeckDesign } from '@/lib/course-desk/deck';
import { hashBrief } from '@/lib/course-desk/status';
import { COURSE_DESK_ACTIVE_RUN_STATES, type CourseDeskRunState } from '@/lib/course-desk/types';
import {
  getCourseDeskProvider,
  getQueuedProductionItems,
  markProductionDispatchFailed,
  markProductionStarted,
  type QueuedProductionItem,
} from '@/lib/server/course-desk/store';

export interface CourseProductionPumpInput {
  ownerId: string;
  principal: OwnerPrincipal;
  /** 触发本次泵的请求：生成器用它做同源/权限校验与取消传播。 */
  request: Request;
  /** 只推进这一门课（确认大纲时用）；不传则推进 owner 的全部课程。 */
  courseId?: string;
}

export interface CourseProductionPumpResult {
  dispatched: number;
  /** 最后一条派发失败的原因；成功或没活干时为 null。 */
  error: string | null;
}

/** 课程台自己派发的条目此刻有多少条 run 还在跑。 */
async function countActiveOwnRuns(ownerId: string): Promise<number> {
  const { pool } = await getCourseDeskProvider();
  const result = await pool.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count
       FROM course_desk_item i
       JOIN generation_runs r ON r.id = i.production_run_id AND r.owner_id = i.owner_id
      WHERE i.owner_id = $1 AND r.state = ANY($2::text[])`,
    [ownerId, [...COURSE_DESK_ACTIVE_RUN_STATES] as CourseDeskRunState[]],
  );
  return result.rows[0]?.count ?? 0;
}

function explainRequirement(item: QueuedProductionItem): string {
  return buildExplainRequirement({
    course: { title: item.courseTitle, goal: item.courseGoal },
    item: {
      title: item.title,
      brief: item.brief,
      groupLabel: item.groupLabel,
      kind: 'explain',
    },
    materialCount: item.materialIds.length,
  });
}

/** 条目所属平台的判定输入：requirement 与 deckDesign 必须用同一个平台，否则命令与口径会打架。 */
function platformOf(item: QueuedProductionItem) {
  return detectRequirementPlatform({
    course: { title: item.courseTitle, goal: item.courseGoal },
    item: { title: item.title, brief: item.brief, groupLabel: item.groupLabel, kind: 'explain' },
  });
}

/**
 * 派发一条：先建 run，再在事务里认领条目。认领失败说明条目被删/被别的
 * 请求抢先派发，run 已经建出来——M1 不回收它，记日志了事。
 */
async function dispatchOne(
  input: CourseProductionPumpInput,
  item: QueuedProductionItem,
): Promise<void> {
  const { withTransaction } = await getCourseDeskProvider();
  const run = await startGenerationRun(
    input.ownerId,
    {
      requirement: explainRequirement(item),
      deckDesign: buildTaskDeckDesign({
        courseTitle: item.courseTitle,
        chapterLabel: item.groupLabel,
        title: item.title,
        brief: item.brief,
        platform: platformOf(item),
      }),
      materialIds: item.materialIds,
      interactive: false,
      taskEngine: false,
      sceneTypes: ['slide'],
      agents: { mode: 'auto' },
      outlineReview: 'auto',
      ...(item.narrationVoice
        ? {
            voice: {
              providerId: item.narrationVoice.providerId,
              voiceId: item.narrationVoice.voiceId,
              speed: item.narrationVoice.speed,
            },
          }
        : {}),
    },
    { principal: input.principal, request: input.request, origin: 'course-desk' },
  );

  const claimed = await withTransaction((tx) =>
    markProductionStarted(tx, input.ownerId, item.id, run.id, hashBrief(item.brief)),
  );
  if (!claimed) {
    console.warn(
      `[CourseDesk] Run ${run.id} started for an item that was already claimed or gone (${item.id})`,
    );
  }
}

async function failDispatch(
  ownerId: string,
  item: QueuedProductionItem,
  message: string,
  keepQueued: boolean,
): Promise<void> {
  const { withTransaction } = await getCourseDeskProvider();
  await withTransaction((tx) =>
    markProductionDispatchFailed(tx, ownerId, item.id, message, keepQueued),
  );
}

/**
 * 按容量把队列往前推一格。返回派发了几条，以及最后一条失败原因。
 */
export async function pumpCourseProduction(
  input: CourseProductionPumpInput,
): Promise<CourseProductionPumpResult> {
  const { ownerId } = input;
  let dispatched = 0;
  let lastError: string | null = null;

  try {
    const capacity =
      generationRunConfig().maxActiveRunsPerOwner - (await countActiveOwnRuns(ownerId));
    if (capacity <= 0) return { dispatched, error: null };

    const queued = await getQueuedProductionItems(
      (await getCourseDeskProvider()).pool,
      ownerId,
      capacity,
      input.courseId,
    );

    for (const item of queued) {
      try {
        await dispatchOne(input, item);
        dispatched += 1;
      } catch (error) {
        if (error instanceof ActiveRunLimitError) {
          // 生成器那边也满了：留着排队，下一轮再来。
          break;
        }
        const message = error instanceof Error ? error.message : '排产失败';
        lastError = message;
        console.error(
          `[CourseDesk] Failed to start production [owner=${ownerId}, item=${item.id}]:`,
          error,
        );
        // 派发失败不进死循环：清掉排队记号，条目靠 last_error 显示"失败"，
        // 用户点"重做"才会再排。
        await failDispatch(ownerId, item, message, false).catch((writeError) => {
          console.error(`[CourseDesk] Failed to record dispatch failure (${item.id}):`, writeError);
        });
      }
    }
  } catch (error) {
    lastError = error instanceof Error ? error.message : '排产失败';
    console.error(`[CourseDesk] Production pump failed [owner=${ownerId}]:`, error);
  }

  return { dispatched, error: lastError };
}
