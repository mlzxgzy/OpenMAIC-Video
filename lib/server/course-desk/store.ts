/**
 * 课程台 store：owner 作用域下的课程 / 条目读写。
 *
 * 图层分工与其它 store 一致 —— 本模块只接收已经解析好的 `ownerId` 和事务句柄，
 * 身份解析与写围栏（`withRequestOwner` + `fenceOwnerWrite`）留在 route 层。
 * 状态一律读时推导（`lib/course-desk/status.ts`），表里没有 state 列。
 *
 * 内容库（`document_stages`）不复制：条目只挂 `stage_id`，`course_desk_content`
 * 按 `(owner_id, stage_id)` 去重，一门 stage 在课程台里只有一个内容指针。
 */
import { randomBytes } from 'node:crypto';

import type { Queryable } from '@openmaic/storage/document/pg';
import type { ConnectableQueryable } from '@openmaic/storage/server/reference';

import type { ParsedNewItem, ParsedItemPatch } from '@/lib/course-desk/validation';
import { ensureCourseDeskSchema } from '@/lib/persistence/course-desk';
import { withSchemaBootstrapLock } from '@/lib/persistence/schema-bootstrap-lock';
import { getServerPersistenceProvider } from '@/lib/persistence/server-provider';
import { computeCourseStats, deriveItemStatus, hashBrief } from '@/lib/course-desk/status';
import type {
  CourseDeskChapterDocRecord,
  CourseDeskContentRecord,
  CourseDeskCourseDetail,
  CourseDeskCourseRecord,
  CourseDeskVoice,
  CourseDeskCourseStats,
  CourseDeskCourseSummary,
  CourseDeskExportJobRecord,
  CourseDeskExportJobStatus,
  CourseDeskItemRecord,
  CourseDeskItemView,
  CourseDeskRecJobRecord,
  CourseDeskRunState,
} from '@/lib/course-desk/types';

export class CourseDeskNotFoundError extends Error {
  constructor(message = '课程或条目不存在') {
    super(message);
    this.name = 'CourseDeskNotFoundError';
  }
}

/** 挂载的 stage 不存在，或不属于当前 owner。 */
export class CourseDeskUnknownStageError extends Error {
  readonly stageId: string;

  constructor(stageId: string) {
    super(`stage 不存在或不属于当前用户：${stageId}`);
    this.name = 'CourseDeskUnknownStageError';
    this.stageId = stageId;
  }
}

/** 重排的 id 集合与课程现有条目不一致（漏传、多传或跨课）。 */
export class CourseDeskReorderMismatchError extends Error {
  constructor() {
    super('itemIds 必须是该课程全部条目的一个排列');
    this.name = 'CourseDeskReorderMismatchError';
  }
}

const SCHEMA_STATE_KEY = Symbol.for('openmaic.course-desk.schema');
const schemaState = globalThis as typeof globalThis & {
  [SCHEMA_STATE_KEY]?: { connectionString: string; ready: Promise<void> };
};

/** 持久层 provider + 每连接串一次的惰性建表。 */
export async function getCourseDeskProvider() {
  const connectionString = process.env.DATABASE_URL ?? '';
  const persistence = await getServerPersistenceProvider(connectionString);
  const cached = schemaState[SCHEMA_STATE_KEY];
  if (!cached || cached.connectionString !== connectionString) {
    const ready = withSchemaBootstrapLock(
      persistence.pool as unknown as ConnectableQueryable,
      ensureCourseDeskSchema,
    );
    schemaState[SCHEMA_STATE_KEY] = { connectionString, ready };
    ready.catch(() => {
      if (schemaState[SCHEMA_STATE_KEY]?.ready === ready) delete schemaState[SCHEMA_STATE_KEY];
    });
  }
  await schemaState[SCHEMA_STATE_KEY]!.ready;
  return persistence;
}

/** 测试用：drop 表后忘掉本进程已建表的标记。 */
export function resetCourseDeskSchemaForTests(): void {
  delete schemaState[SCHEMA_STATE_KEY];
}

function createId(prefix: string): string {
  return `${prefix}-${randomBytes(9).toString('base64url')}`;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toIsoOrNull(value: Date | string | null): string | null {
  return value === null ? null : toIso(value);
}

interface CourseRow extends Record<string, unknown> {
  id: string;
  title: string;
  goal: string | null;
  material_ids: string[] | null;
  narration_voice: unknown;
  outline_confirmed_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface ItemRow extends Record<string, unknown> {
  id: string;
  course_id: string;
  position: number;
  group_label: string | null;
  title: string;
  brief: string | null;
  brief_hash: string | null;
  kind: 'explain' | 'lab';
  content_id: string | null;
  stage_id: string | null;
  production_run_id: string | null;
  production_requested_at: Date | string | null;
  production_brief_hash?: string | null;
  last_error: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface ContentRow extends Record<string, unknown> {
  id: string;
  kind: 'classroom' | 'video';
  stage_id: string | null;
  asset_id: string | null;
  title: string;
  duration_seconds: number | null;
}

interface RunRow extends Record<string, unknown> {
  id: string;
  state: string;
  stage_id: string | null;
  /** jsonb：可能是字符串，也可能是 { message, errorCode, step } 对象。 */
  error: unknown;
}

/** 把 generation_runs.error（jsonb）压成一句给人看的原因。 */
function runErrorMessage(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value.trim() || null;
  if (typeof value === 'object') {
    const message = (value as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) return message.trim();
    try {
      return JSON.stringify(value).slice(0, 500);
    } catch {
      return null;
    }
  }
  return String(value);
}

interface PendingProductionRow extends Record<string, unknown> {
  id: string;
  title: string;
  content_id: string | null;
  content_stage_id: string | null;
  content_kind: string | null;
  production_run_id: string;
}

interface QueuedProductionRow extends Record<string, unknown> {
  id: string;
  course_id: string;
  title: string;
  brief: string | null;
  group_label: string | null;
  course_title: string;
  course_goal: string | null;
  material_ids: string[] | null;
  narration_voice: unknown;
}

interface RecJobRow extends Record<string, unknown> {
  item_id: string;
  id: string;
  take: number;
  phase: CourseDeskRecJobRecord['phase'];
}

const COURSE_COLUMNS = `id, title, goal, material_ids, narration_voice, outline_confirmed_at,
       created_at, updated_at`;
const ITEM_COLUMNS = `id, course_id, position, group_label, title, brief, brief_hash, kind,
       content_id, stage_id, production_run_id, production_requested_at, last_error,
       created_at, updated_at`;
const CONTENT_COLUMNS = `id, kind, stage_id, asset_id, title, duration_seconds`;

/** jsonb → 音色；形状不对就当作没配（旧数据、手改库都不该让详情 500）。 */
function mapVoice(value: unknown): CourseDeskVoice | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const { providerId, voiceId, speed } = record;
  if (typeof providerId !== 'string' || !providerId.trim()) return null;
  if (typeof voiceId !== 'string' || !voiceId.trim()) return null;
  return {
    providerId: providerId.trim(),
    voiceId: voiceId.trim(),
    speed: typeof speed === 'number' && Number.isFinite(speed) && speed > 0 ? speed : 1,
  };
}

function mapCourse(row: CourseRow): CourseDeskCourseRecord {
  return {
    id: row.id,
    title: row.title,
    goal: row.goal,
    materialIds: Array.isArray(row.material_ids)
      ? row.material_ids.filter((id): id is string => typeof id === 'string')
      : [],
    narrationVoice: mapVoice(row.narration_voice),
    outlineConfirmedAt: toIsoOrNull(row.outline_confirmed_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapItem(row: ItemRow): CourseDeskItemRecord {
  return {
    id: row.id,
    courseId: row.course_id,
    position: row.position,
    groupLabel: row.group_label,
    title: row.title,
    brief: row.brief,
    briefHash: row.brief_hash,
    kind: row.kind,
    contentId: row.content_id,
    stageId: row.stage_id,
    productionRunId: row.production_run_id,
    productionRequestedAt: toIsoOrNull(row.production_requested_at),
    lastError: row.last_error,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapContent(row: ContentRow): CourseDeskContentRecord {
  return {
    id: row.id,
    kind: row.kind,
    stageId: row.stage_id,
    assetId: row.asset_id,
    title: row.title,
    durationSeconds: row.duration_seconds,
  };
}

/** 排产 run 的状态（只在条目挂了 run 时才需要）。 */
export interface CourseDeskRunInfo {
  state: CourseDeskRunState;
  stageId: string | null;
  error: string | null;
}

export type CourseDeskRunInfoMap = Map<string, CourseDeskRunInfo>;

function runOf(
  item: CourseDeskItemRecord,
  runs: CourseDeskRunInfoMap,
): CourseDeskRunInfo | undefined {
  return item.productionRunId ? runs.get(item.productionRunId) : undefined;
}

/** 把条目、内容指针、最近一次录制与排产 run 拼成界面视图。 */
function toItemView(
  item: CourseDeskItemRecord,
  contents: Map<string, CourseDeskContentRecord>,
  latestRecJobs: Map<string, RecJobRow>,
  runs: CourseDeskRunInfoMap = new Map(),
): CourseDeskItemView {
  const content = item.contentId ? contents.get(item.contentId) : undefined;
  const recJob = latestRecJobs.get(item.id);
  const run = runOf(item, runs);
  return {
    ...item,
    status: deriveItemStatus({
      contentId: item.contentId,
      brief: item.brief,
      briefHash: item.briefHash,
      latestRecJob: recJob ? { take: recJob.take, phase: recJob.phase } : null,
      productionRequestedAt: item.productionRequestedAt,
      runState: run?.state ?? null,
      lastError: item.lastError,
    }),
    durationSeconds: content?.durationSeconds ?? null,
    stageId: item.stageId ?? content?.stageId ?? null,
    videoFileName:
      content?.kind === 'video' && content.assetId
        ? content.assetId.replace(/^videos\//, '')
        : null,
    recJob: recJob ? { id: recJob.id, take: recJob.take, phase: recJob.phase } : null,
    production:
      item.productionRunId && run
        ? { runId: item.productionRunId, state: run.state, requestedAt: item.productionRequestedAt }
        : null,
  };
}

function itemStatus(
  item: CourseDeskItemRecord,
  latestRecJobs: Map<string, RecJobRow>,
  runs: CourseDeskRunInfoMap = new Map(),
): CourseDeskItemView['status'] {
  const job = latestRecJobs.get(item.id);
  const run = runOf(item, runs);
  return deriveItemStatus({
    contentId: item.contentId,
    brief: item.brief,
    briefHash: item.briefHash,
    latestRecJob: job ? { take: job.take, phase: job.phase } : null,
    productionRequestedAt: item.productionRequestedAt,
    runState: run?.state ?? null,
    lastError: item.lastError,
  });
}

function statsOf(
  items: CourseDeskItemRecord[],
  contents: Map<string, CourseDeskContentRecord>,
  latestRecJobs: Map<string, RecJobRow>,
  runs: CourseDeskRunInfoMap = new Map(),
): CourseDeskCourseStats {
  return computeCourseStats(
    items.map((item) => ({
      status: itemStatus(item, latestRecJobs, runs),
      durationSeconds: item.contentId
        ? (contents.get(item.contentId)?.durationSeconds ?? null)
        : null,
    })),
  );
}

async function loadContents(queryable: Queryable, ownerId: string) {
  const result = await queryable.query<ContentRow>(
    `SELECT ${CONTENT_COLUMNS} FROM course_desk_content WHERE owner_id = $1`,
    [ownerId],
  );
  const contents = new Map<string, CourseDeskContentRecord>();
  for (const row of result.rows) contents.set(row.id, mapContent(row));
  return contents;
}

async function loadLatestRecJobs(
  queryable: Queryable,
  ownerId: string,
  itemIds: string[],
): Promise<Map<string, RecJobRow>> {
  const latest = new Map<string, RecJobRow>();
  if (itemIds.length === 0) return latest;
  const result = await queryable.query<RecJobRow>(
    `SELECT DISTINCT ON (item_id) item_id, id, take, phase
       FROM course_desk_rec_job
      WHERE owner_id = $1 AND item_id = ANY($2::text[])
      ORDER BY item_id, take DESC`,
    [ownerId, itemIds],
  );
  for (const row of result.rows) latest.set(row.item_id, row);
  return latest;
}

async function loadItems(
  queryable: Queryable,
  ownerId: string,
  courseId: string,
): Promise<CourseDeskItemRecord[]> {
  const result = await queryable.query<ItemRow>(
    `SELECT ${ITEM_COLUMNS} FROM course_desk_item
      WHERE owner_id = $1 AND course_id = $2
      ORDER BY position, created_at`,
    [ownerId, courseId],
  );
  return result.rows.map(mapItem);
}

async function requireCourse(
  queryable: Queryable,
  ownerId: string,
  courseId: string,
): Promise<CourseRow> {
  const result = await queryable.query<CourseRow>(
    `SELECT ${COURSE_COLUMNS} FROM course_desk_course WHERE id = $1 AND owner_id = $2`,
    [courseId, ownerId],
  );
  const row = result.rows[0];
  if (!row) throw new CourseDeskNotFoundError();
  return row;
}

/** 条目变动要让课程浮到列表顶部（列表按 updated_at 排序）。 */
async function touchCourse(tx: Queryable, ownerId: string, courseId: string): Promise<void> {
  await tx.query(
    `UPDATE course_desk_course SET updated_at = now() WHERE id = $1 AND owner_id = $2`,
    [courseId, ownerId],
  );
}

/** 课程列表：聚合每门课的进度与最后一条条目名。 */
export async function listCourseSummaries(
  queryable: Queryable,
  ownerId: string,
): Promise<CourseDeskCourseSummary[]> {
  const courses = await queryable.query<CourseRow>(
    `SELECT ${COURSE_COLUMNS} FROM course_desk_course WHERE owner_id = $1 ORDER BY updated_at DESC`,
    [ownerId],
  );
  if (courses.rows.length === 0) return [];

  // 先把已完成的 run 回填成内容指针（读路径顺手对账），再算状态。
  const runs = await reconcileOwnerProduction(queryable, ownerId);
  const [items, contents] = await Promise.all([
    queryable.query<ItemRow>(
      `SELECT ${ITEM_COLUMNS} FROM course_desk_item WHERE owner_id = $1 ORDER BY position, created_at`,
      [ownerId],
    ),
    loadContents(queryable, ownerId),
  ]);

  const itemsByCourse = new Map<string, CourseDeskItemRecord[]>();
  for (const row of items.rows) {
    const item = mapItem(row);
    const list = itemsByCourse.get(item.courseId);
    if (list) list.push(item);
    else itemsByCourse.set(item.courseId, [item]);
  }
  const latestRecJobs = await loadLatestRecJobs(
    queryable,
    ownerId,
    [...itemsByCourse.values()].flat().map((item) => item.id),
  );

  return courses.rows.map((row) => {
    const course = mapCourse(row);
    const courseItems = itemsByCourse.get(course.id) ?? [];
    return {
      ...course,
      stats: statsOf(courseItems, contents, latestRecJobs, runs),
      lastItemTitle: courseItems.at(-1)?.title ?? null,
    };
  });
}

/** 单门课详情：条目视图 + 进度。 */
export async function getCourseDetail(
  queryable: Queryable,
  ownerId: string,
  courseId: string,
): Promise<CourseDeskCourseDetail | null> {
  let courseRow: CourseRow;
  try {
    courseRow = await requireCourse(queryable, ownerId, courseId);
  } catch {
    return null;
  }
  const runs = await reconcileCourseProduction(queryable, ownerId, courseId);
  const items = await loadItems(queryable, ownerId, courseId);
  const [contents, latestRecJobs] = await Promise.all([
    loadContents(queryable, ownerId),
    loadLatestRecJobs(
      queryable,
      ownerId,
      items.map((item) => item.id),
    ),
  ]);
  return {
    course: mapCourse(courseRow),
    items: items.map((item) => toItemView(item, contents, latestRecJobs, runs)),
    stats: statsOf(items, contents, latestRecJobs, runs),
  };
}

export interface CourseDeskCourseInput {
  title: string;
  goal: string | null;
  materialIds?: string[];
  narrationVoice?: CourseDeskVoice | null;
}

export async function createCourse(
  tx: Queryable,
  ownerId: string,
  input: CourseDeskCourseInput,
): Promise<CourseDeskCourseRecord> {
  const result = await tx.query<CourseRow>(
    `INSERT INTO course_desk_course (id, owner_id, title, goal, material_ids, narration_voice)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)
     RETURNING ${COURSE_COLUMNS}`,
    [
      createId('course'),
      ownerId,
      input.title,
      input.goal,
      JSON.stringify(input.materialIds ?? []),
      input.narrationVoice ? JSON.stringify(input.narrationVoice) : null,
    ],
  );
  return mapCourse(result.rows[0]!);
}

export interface CourseDeskCoursePatch {
  title?: string;
  goal?: string | null;
  materialIds?: string[];
  /** null 表示清掉课程音色、回到 provider 默认；字段缺省表示不动。 */
  narrationVoice?: CourseDeskVoice | null;
}

export async function updateCourse(
  tx: Queryable,
  ownerId: string,
  courseId: string,
  patch: CourseDeskCoursePatch,
): Promise<CourseDeskCourseRecord> {
  const hasGoal = 'goal' in patch;
  const hasVoice = 'narrationVoice' in patch;
  const result = await tx.query<CourseRow>(
    `UPDATE course_desk_course
        SET title = COALESCE($3, title),
            goal = CASE WHEN $4 THEN $5 ELSE goal END,
            material_ids = COALESCE($6::jsonb, material_ids),
            narration_voice = CASE WHEN $7 THEN $8::jsonb ELSE narration_voice END,
            updated_at = now()
      WHERE id = $1 AND owner_id = $2
      RETURNING ${COURSE_COLUMNS}`,
    [
      courseId,
      ownerId,
      patch.title ?? null,
      hasGoal,
      patch.goal ?? null,
      patch.materialIds === undefined ? null : JSON.stringify(patch.materialIds),
      hasVoice,
      hasVoice && patch.narrationVoice ? JSON.stringify(patch.narrationVoice) : null,
    ],
  );
  const row = result.rows[0];
  if (!row) throw new CourseDeskNotFoundError();
  return mapCourse(row);
}

export async function deleteCourse(
  tx: Queryable,
  ownerId: string,
  courseId: string,
): Promise<boolean> {
  const result = await tx.query<{ id: string }>(
    `DELETE FROM course_desk_course WHERE id = $1 AND owner_id = $2 RETURNING id`,
    [courseId, ownerId],
  );
  return result.rows.length > 0;
}

/** 校验 stage 属于该 owner；跨 owner 的引用一律当作不存在。 */
async function requireOwnedStage(tx: Queryable, ownerId: string, stageId: string): Promise<void> {
  const result = await tx.query<{ stage_id: string }>(
    `SELECT stage_id FROM stage_meta
      WHERE stage_id = $1 AND owner_id = $2 AND deleted_at IS NULL`,
    [stageId, ownerId],
  );
  if (result.rows.length === 0) throw new CourseDeskUnknownStageError(stageId);
}

/** 按 (owner, stage) 拿到内容指针，没有就建一条 classroom 内容。 */
async function upsertStageContent(
  tx: Queryable,
  ownerId: string,
  stageId: string,
  title: string,
  durationSeconds: number | null,
): Promise<string> {
  const result = await tx.query<{ id: string }>(
    `INSERT INTO course_desk_content (id, owner_id, kind, stage_id, title, duration_seconds)
     VALUES ($1, $2, 'classroom', $3, $4, $5)
     ON CONFLICT (owner_id, stage_id) WHERE stage_id IS NOT NULL
     DO UPDATE SET title = EXCLUDED.title,
                   duration_seconds = COALESCE(EXCLUDED.duration_seconds,
                                               course_desk_content.duration_seconds),
                   updated_at = now()
     RETURNING id`,
    [createId('content'), ownerId, stageId, title, durationSeconds],
  );
  return result.rows[0]!.id;
}

/** 追加若干条目；带 stageId 的条目顺带把内容指针建好。 */
export async function addCourseItems(
  tx: Queryable,
  ownerId: string,
  courseId: string,
  inputs: ParsedNewItem[],
): Promise<CourseDeskItemView[]> {
  await requireCourse(tx, ownerId, courseId);
  const maxResult = await tx.query<{ position: number | null }>(
    `SELECT MAX(position) AS position FROM course_desk_item WHERE owner_id = $1 AND course_id = $2`,
    [ownerId, courseId],
  );
  let position = (maxResult.rows[0]?.position ?? -1) + 1;

  for (const input of inputs) {
    let contentId: string | null = null;
    if (input.stageId) {
      await requireOwnedStage(tx, ownerId, input.stageId);
      contentId = await upsertStageContent(
        tx,
        ownerId,
        input.stageId,
        input.title,
        input.durationSeconds,
      );
    }
    await tx.query(
      `INSERT INTO course_desk_item
         (id, owner_id, course_id, position, group_label, title, brief, brief_hash, kind, content_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        createId('item'),
        ownerId,
        courseId,
        position,
        input.groupLabel,
        input.title,
        input.brief,
        hashBrief(input.brief),
        input.kind,
        contentId,
      ],
    );
    position += 1;
  }
  await touchCourse(tx, ownerId, courseId);
  return getCourseItemsView(tx, ownerId, courseId);
}

/** 课程全部条目的视图（含推导状态），写操作之后复用。 */
export async function getCourseItemsView(
  queryable: Queryable,
  ownerId: string,
  courseId: string,
): Promise<CourseDeskItemView[]> {
  const runs = await reconcileCourseProduction(queryable, ownerId, courseId);
  const items = await loadItems(queryable, ownerId, courseId);
  const [contents, latestRecJobs] = await Promise.all([
    loadContents(queryable, ownerId),
    loadLatestRecJobs(
      queryable,
      ownerId,
      items.map((item) => item.id),
    ),
  ]);
  return items.map((item) => toItemView(item, contents, latestRecJobs, runs));
}

/** 单条条目的视图；PATCH 之后返回给界面。 */
export async function getCourseItemView(
  queryable: Queryable,
  ownerId: string,
  courseId: string,
  itemId: string,
): Promise<CourseDeskItemView | null> {
  const items = await getCourseItemsView(queryable, ownerId, courseId);
  return items.find((item) => item.id === itemId) ?? null;
}

export async function reorderCourseItems(
  tx: Queryable,
  ownerId: string,
  courseId: string,
  itemIds: string[],
): Promise<void> {
  await requireCourse(tx, ownerId, courseId);
  const existing = await loadItems(tx, ownerId, courseId);
  if (existing.length !== itemIds.length) throw new CourseDeskReorderMismatchError();
  const known = new Set(existing.map((item) => item.id));
  if (!itemIds.every((id) => known.has(id))) throw new CourseDeskReorderMismatchError();

  for (const [position, itemId] of itemIds.entries()) {
    await tx.query(
      `UPDATE course_desk_item SET position = $3
        WHERE id = $1 AND owner_id = $2 AND course_id = $4`,
      [itemId, ownerId, position, courseId],
    );
  }
  await touchCourse(tx, ownerId, courseId);
}

export async function updateCourseItem(
  tx: Queryable,
  ownerId: string,
  courseId: string,
  itemId: string,
  patch: ParsedItemPatch,
): Promise<CourseDeskItemRecord> {
  const hasBrief = 'brief' in patch;
  // `brief_hash` 故意不动：它记录的是"内容产出时"冻结的意图指纹，改 brief
  // 后仍留着旧指纹，状态推导才会把已挂内容的条目判成 stale（产出没跟上需求）。
  const result = await tx.query<ItemRow>(
    `UPDATE course_desk_item
        SET title = COALESCE($4, title),
            group_label = CASE WHEN $5 THEN $6 ELSE group_label END,
            kind = COALESCE($7, kind),
            brief = CASE WHEN $8 THEN $9 ELSE brief END,
            updated_at = now()
      WHERE id = $1 AND owner_id = $2 AND course_id = $3
      RETURNING ${ITEM_COLUMNS}`,
    [
      itemId,
      ownerId,
      courseId,
      patch.title ?? null,
      'groupLabel' in patch,
      patch.groupLabel ?? null,
      patch.kind ?? null,
      hasBrief,
      patch.brief ?? null,
    ],
  );
  const row = result.rows[0];
  if (!row) throw new CourseDeskNotFoundError();
  await touchCourse(tx, ownerId, courseId);
  return mapItem(row);
}

export async function deleteCourseItem(
  tx: Queryable,
  ownerId: string,
  courseId: string,
  itemId: string,
): Promise<boolean> {
  const result = await tx.query<{ id: string }>(
    `DELETE FROM course_desk_item
      WHERE id = $1 AND owner_id = $2 AND course_id = $3
      RETURNING id`,
    [itemId, ownerId, courseId],
  );
  if (result.rows.length === 0) return false;
  await touchCourse(tx, ownerId, courseId);
  return true;
}

// ---------------------------------------------------------------------------
// 排产：run 对账、队列与开始/失败标记。
//
// 状态仍然不落表：`production_run_id` 指向 `generation_runs`，每次读课程时顺手
// 对账一次 —— run 完成就把 `stage_id` 变成内容指针，run 停掉就写 `last_error`。
// 队列只有 `production_requested_at` 一个记号，派发时按先来后到取。
// ---------------------------------------------------------------------------

/** 一次取出多条 run 的状态；generation_runs 在启动时建表，可以直接查。 */
async function loadRunInfos(
  queryable: Queryable,
  ownerId: string,
  runIds: string[],
): Promise<CourseDeskRunInfoMap> {
  const runs: CourseDeskRunInfoMap = new Map();
  if (runIds.length === 0) return runs;
  const result = await queryable.query<RunRow>(
    `SELECT id, state, stage_id, error FROM generation_runs
      WHERE owner_id = $1 AND id = ANY($2::text[])`,
    [ownerId, runIds],
  );
  for (const row of result.rows) {
    runs.set(row.id, {
      state: row.state as CourseDeskRunState,
      stageId: row.stage_id,
      error: runErrorMessage(row.error),
    });
  }
  return runs;
}

/** 生成已经停下但没有内容：把原因留在条目上，重做按钮才有的放矢。 */
async function markItemProductionFailed(
  tx: Queryable,
  ownerId: string,
  itemId: string,
  message: string,
  keepRequested: boolean,
): Promise<void> {
  await tx.query(
    `UPDATE course_desk_item
        SET last_error = $3,
            production_brief_hash = NULL,
            production_requested_at = CASE WHEN $4 THEN production_requested_at ELSE NULL END,
            updated_at = now()
      WHERE id = $1 AND owner_id = $2`,
    [itemId, ownerId, message, keepRequested],
  );
}

/** run 成功回填后把排队记号与旧错误清干净（重复读不会反复写）。 */
async function clearItemProductionNotice(
  queryable: Queryable,
  ownerId: string,
  itemId: string,
): Promise<void> {
  await queryable.query(
    `UPDATE course_desk_item
        SET production_requested_at = NULL, last_error = NULL,
            production_brief_hash = NULL, updated_at = now()
      WHERE id = $1 AND owner_id = $2
        AND (production_requested_at IS NOT NULL OR last_error IS NOT NULL)`,
    [itemId, ownerId],
  );
}

/** 把已完成的 run 变成内容指针；停掉的 run 写失败原因。返回本次读到的 run 状态。 */
async function reconcileProduction(
  queryable: Queryable,
  ownerId: string,
  courseId: string | null,
): Promise<CourseDeskRunInfoMap> {
  const pending = await queryable.query<PendingProductionRow>(
    `SELECT i.id, i.title, i.brief, i.content_id, i.production_run_id,
            i.production_brief_hash, c.stage_id AS content_stage_id,
            c.kind AS content_kind
       FROM course_desk_item i
       LEFT JOIN course_desk_content c ON c.id = i.content_id
      WHERE i.owner_id = $1 AND i.production_run_id IS NOT NULL
        AND ($2::text IS NULL OR i.course_id = $2)`,
    [ownerId, courseId],
  );
  if (pending.rows.length === 0) return new Map();

  const runs = await loadRunInfos(queryable, ownerId, [
    ...new Set(pending.rows.map((row) => row.production_run_id)),
  ]);
  for (const row of pending.rows) {
    const run = runs.get(row.production_run_id);
    if (!run) continue;
    if (run.state === 'completed') {
      if (!run.stageId) {
        await markItemProductionFailed(
          queryable,
          ownerId,
          row.id,
          '生成已结束，但没有产出课件',
          false,
        );
        continue;
      }
      // 重做会产出新的 stage。条目已经挂了成片（kind='video'）时，成片是当前
      // 交付物，内容指针不能动；只更新 stage_id，让「打开课件」指向最新的课件。
      if (row.content_kind === 'video') {
        await queryable.query(
          `UPDATE course_desk_item
              SET stage_id = $3,
                  brief_hash = COALESCE($4, brief_hash),
                  production_brief_hash = NULL,
                  production_requested_at = NULL, last_error = NULL,
                  updated_at = now()
            WHERE id = $1 AND owner_id = $2`,
          [row.id, ownerId, run.stageId, row.production_brief_hash ?? null],
        );
      } else if (row.content_id === null || row.content_stage_id !== run.stageId) {
        const contentId = await upsertStageContent(
          queryable,
          ownerId,
          run.stageId,
          row.title,
          null,
        );
        await queryable.query(
          `UPDATE course_desk_item
              SET content_id = $3,
                  stage_id = $5,
                  brief_hash = COALESCE($4, brief_hash),
                  production_brief_hash = NULL,
                  production_requested_at = NULL, last_error = NULL,
                  updated_at = now()
            WHERE id = $1 AND owner_id = $2`,
          [row.id, ownerId, contentId, row.production_brief_hash ?? null, run.stageId],
        );
      } else {
        await clearItemProductionNotice(queryable, ownerId, row.id);
      }
    } else if (run.state === 'paused' || run.state === 'ended') {
      await markItemProductionFailed(
        queryable,
        ownerId,
        row.id,
        run.error?.trim() || (run.state === 'paused' ? '生成已暂停' : '生成已停止'),
        false,
      );
    }
  }
  return runs;
}

export function reconcileOwnerProduction(
  queryable: Queryable,
  ownerId: string,
): Promise<CourseDeskRunInfoMap> {
  return reconcileProduction(queryable, ownerId, null);
}

export function reconcileCourseProduction(
  queryable: Queryable,
  ownerId: string,
  courseId: string,
): Promise<CourseDeskRunInfoMap> {
  return reconcileProduction(queryable, ownerId, courseId);
}

/** 确认大纲后，把还没有产出的讲解条目排进队列（可重复调用，只补新条目）。 */
export async function enqueueCourseProduction(
  tx: Queryable,
  ownerId: string,
  courseId: string,
): Promise<number> {
  await requireCourse(tx, ownerId, courseId);
  const result = await tx.query<{ id: string }>(
    `UPDATE course_desk_item
        SET production_requested_at = now(), updated_at = now()
      WHERE owner_id = $1 AND course_id = $2
        AND kind = 'explain'
        AND content_id IS NULL
        AND production_run_id IS NULL
        AND production_requested_at IS NULL
      RETURNING id`,
    [ownerId, courseId],
  );
  await touchCourse(tx, ownerId, courseId);
  return result.rows.length;
}

export interface QueuedProductionItem {
  id: string;
  courseId: string;
  courseTitle: string;
  courseGoal: string | null;
  materialIds: string[];
  narrationVoice: CourseDeskVoice | null;
  title: string;
  brief: string | null;
  groupLabel: string | null;
}

/** 队列里最早的讲解条目；派发器一次取一条。 */
export async function getQueuedProductionItems(
  queryable: Queryable,
  ownerId: string,
  limit: number,
  courseId?: string,
): Promise<QueuedProductionItem[]> {
  const result = await queryable.query<QueuedProductionRow>(
    `SELECT i.id, i.course_id, i.title, i.brief, i.group_label,
            c.title AS course_title, c.goal AS course_goal, c.material_ids,
            c.narration_voice
       FROM course_desk_item i
       JOIN course_desk_course c ON c.id = i.course_id
      WHERE i.owner_id = $1
        AND i.kind = 'explain'
        AND i.production_run_id IS NULL
        AND i.production_requested_at IS NOT NULL
        AND ($2::text IS NULL OR i.course_id = $2)
      ORDER BY i.production_requested_at, i.position
      LIMIT $3`,
    [ownerId, courseId ?? null, limit],
  );
  return result.rows.map((row) => ({
    id: row.id,
    courseId: row.course_id,
    courseTitle: row.course_title,
    courseGoal: row.course_goal,
    materialIds: Array.isArray(row.material_ids)
      ? row.material_ids.filter((id): id is string => typeof id === 'string')
      : [],
    narrationVoice: mapVoice(
      (row as QueuedProductionRow & { narration_voice?: unknown }).narration_voice,
    ),
    title: row.title,
    brief: row.brief,
    groupLabel: row.group_label,
  }));
}

/** 认领一条排队条目：只有还没被派出、也还没有内容时才成功（防并发重复派发）。 */
export async function markProductionStarted(
  tx: Queryable,
  ownerId: string,
  itemId: string,
  runId: string,
  briefHash: string | null,
): Promise<boolean> {
  // 重做的条目已经有旧内容：这里只看 production_run_id，一次只挂一个 run。
  // brief_hash 描述"当前内容来自哪版需求"，不能在这里改写；本次 run 用的指纹
  // 暂存在 production_brief_hash，等内容回填时再搬进 brief_hash。
  const result = await tx.query<{ id: string }>(
    `UPDATE course_desk_item
        SET production_run_id = $3, production_brief_hash = $4,
            production_requested_at = NULL, last_error = NULL, updated_at = now()
      WHERE id = $1 AND owner_id = $2 AND production_run_id IS NULL
      RETURNING id`,
    [itemId, ownerId, runId, briefHash],
  );
  return result.rows.length > 0;
}

/** 派发失败（run 没建起来）：留在队列里并记原因，下一轮重试。 */
export async function markProductionDispatchFailed(
  tx: Queryable,
  ownerId: string,
  itemId: string,
  message: string,
  keepQueued: boolean,
): Promise<void> {
  await markItemProductionFailed(tx, ownerId, itemId, message, keepQueued);
}

/** 重做：清掉旧 run 并在同一条目上重新排队（旧内容保留到新产出写回为止）。 */
export async function resetItemForRedo(
  tx: Queryable,
  ownerId: string,
  courseId: string,
  itemId: string,
): Promise<CourseDeskItemRecord> {
  const result = await tx.query<ItemRow>(
    `UPDATE course_desk_item
        SET production_run_id = NULL,
            production_requested_at = now(),
            production_brief_hash = NULL,
            last_error = NULL,
            updated_at = now()
      WHERE id = $1 AND owner_id = $2 AND course_id = $3
      RETURNING ${ITEM_COLUMNS}`,
    [itemId, ownerId, courseId],
  );
  const row = result.rows[0];
  if (!row) throw new CourseDeskNotFoundError();
  await touchCourse(tx, ownerId, courseId);
  return mapItem(row);
}

/** 大纲确认时间：产品上"确认并排产"只允许点一次，之后只能重做单条。 */
export async function setCourseOutlineConfirmed(
  tx: Queryable,
  ownerId: string,
  courseId: string,
): Promise<void> {
  const result = await tx.query<{ id: string }>(
    `UPDATE course_desk_course
        SET outline_confirmed_at = COALESCE(outline_confirmed_at, now()), updated_at = now()
      WHERE id = $1 AND owner_id = $2
      RETURNING id`,
    [courseId, ownerId],
  );
  if (result.rows.length === 0) throw new CourseDeskNotFoundError();
}

/** 校验课程存在且属于该 owner；route 层用它把 404 与文件缺失分开。 */
export async function assertCourseOwned(
  queryable: Queryable,
  ownerId: string,
  courseId: string,
): Promise<void> {
  await requireCourse(queryable, ownerId, courseId);
}

interface VideoContentRow extends Record<string, unknown> {
  asset_id: string;
  item_id: string;
}

/** 课程里已登记的成片：`videos/<文件名>` → itemId。 */
export async function listVideoContentItems(
  queryable: Queryable,
  ownerId: string,
  courseId: string,
): Promise<Map<string, string>> {
  const result = await queryable.query<VideoContentRow>(
    `SELECT c.asset_id AS asset_id, i.id AS item_id
       FROM course_desk_content c
       JOIN course_desk_item i ON i.content_id = c.id AND i.owner_id = c.owner_id
      WHERE c.owner_id = $1 AND c.kind = 'video' AND i.course_id = $2
        AND c.asset_id IS NOT NULL`,
    [ownerId, courseId],
  );
  const byAsset = new Map<string, string>();
  for (const row of result.rows) byAsset.set(row.asset_id, row.item_id);
  return byAsset;
}

export interface RegisterCourseVideoInput {
  fileName: string;
  durationSeconds: number | null;
}

/**
 * 把一段已经落盘的成片登记到条目上。
 *
 * 同一 item 只保留一条 video 内容：已有 video 内容就原地换 `asset_id`；原来挂的是
 * classroom 内容就新建一条并改指针（旧 content 行留着，内容库可能还有别的条目引用）。
 * 登记时把 `brief_hash` 对齐当前 brief —— 成片是按这版 brief 做的；重做链路的临时
 * 指纹（`production_brief_hash`）一并清掉。
 */
export async function registerCourseVideo(
  tx: Queryable,
  ownerId: string,
  courseId: string,
  itemId: string,
  input: RegisterCourseVideoInput,
): Promise<CourseDeskItemView> {
  const itemResult = await tx.query<ItemRow>(
    `SELECT ${ITEM_COLUMNS} FROM course_desk_item
      WHERE id = $1 AND owner_id = $2 AND course_id = $3
      FOR UPDATE`,
    [itemId, ownerId, courseId],
  );
  const row = itemResult.rows[0];
  if (!row) throw new CourseDeskNotFoundError();
  const item = mapItem(row);
  const assetId = `videos/${input.fileName}`;

  let contentId: string | null = null;
  if (item.contentId) {
    const existing = await tx.query<ContentRow>(
      `SELECT ${CONTENT_COLUMNS} FROM course_desk_content WHERE id = $1 AND owner_id = $2`,
      [item.contentId, ownerId],
    );
    const contentRow = existing.rows[0];
    if (contentRow && contentRow.kind === 'video') {
      await tx.query(
        `UPDATE course_desk_content
            SET asset_id = $3,
                title = $4,
                duration_seconds = COALESCE($5, duration_seconds),
                updated_at = now()
          WHERE id = $1 AND owner_id = $2`,
        [contentRow.id, ownerId, assetId, item.title, input.durationSeconds],
      );
      contentId = contentRow.id;
    }
  }

  if (!contentId) {
    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO course_desk_content (id, owner_id, kind, asset_id, title, duration_seconds)
       VALUES ($1, $2, 'video', $3, $4, $5)
       RETURNING id`,
      [createId('content'), ownerId, assetId, item.title, input.durationSeconds],
    );
    contentId = inserted.rows[0]!.id;
  }

  await tx.query(
    `UPDATE course_desk_item
        SET content_id = $4,
            brief_hash = COALESCE($5, brief_hash),
            production_run_id = NULL,
            production_requested_at = NULL,
            production_brief_hash = NULL,
            last_error = NULL,
            updated_at = now()
      WHERE id = $1 AND owner_id = $2 AND course_id = $3`,
    [itemId, ownerId, courseId, contentId, hashBrief(item.brief)],
  );
  await touchCourse(tx, ownerId, courseId);
  const view = await getCourseItemView(tx, ownerId, courseId, itemId);
  if (!view) throw new CourseDeskNotFoundError();
  return view;
}

// ── B6：批量出片队列 ────────────────────────────────────────────────────────

interface ExportJobRow extends Record<string, unknown> {
  id: string;
  course_id: string;
  item_id: string;
  stage_id: string;
  title: string;
  status: string;
  progress: number | string;
  render_job_id: string | null;
  error: string | null;
  attempts: number | string;
  video_file_name: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

const EXPORT_JOB_COLUMNS = `id, course_id, item_id, stage_id, title, status, progress,
  render_job_id, error, attempts, video_file_name, created_at, updated_at`;

const EXPORT_TERMINAL_STATUSES = ['succeeded', 'failed', 'cancelled'] as const;

function mapExportJob(row: ExportJobRow): CourseDeskExportJobRecord {
  return {
    id: row.id,
    courseId: row.course_id,
    itemId: row.item_id,
    stageId: row.stage_id,
    title: row.title,
    status: row.status as CourseDeskExportJobStatus,
    progress: Number(row.progress),
    renderJobId: row.render_job_id,
    error: row.error,
    attempts: Number(row.attempts),
    videoFileName: row.video_file_name,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export interface EnqueueExportItem {
  itemId: string;
  stageId: string;
  title: string;
}

/**
 * 给「已就绪、还没有成片」的讲解条目排队出片。
 *
 * 同一条目已经有活跃任务时插入会被部分唯一索引静默跳过（`ON CONFLICT DO
 * NOTHING`），所以重复点「批量出片」是安全的；已经出过片的条目由调用方过滤。
 */
export async function enqueueCourseExports(
  tx: Queryable,
  ownerId: string,
  courseId: string,
  items: EnqueueExportItem[],
): Promise<CourseDeskExportJobRecord[]> {
  if (items.length === 0) return [];
  await requireCourse(tx, ownerId, courseId);
  const created: CourseDeskExportJobRecord[] = [];
  for (const item of items) {
    const result = await tx.query<ExportJobRow>(
      `INSERT INTO course_desk_export_job (id, owner_id, course_id, item_id, stage_id, title)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT DO NOTHING
       RETURNING ${EXPORT_JOB_COLUMNS}`,
      [createId('export'), ownerId, courseId, item.itemId, item.stageId, item.title],
    );
    const row = result.rows[0];
    if (row) created.push(mapExportJob(row));
  }
  if (created.length > 0) await touchCourse(tx, ownerId, courseId);
  return created;
}

export async function listCourseExports(
  queryable: Queryable,
  ownerId: string,
  courseId: string,
  limit = 100,
): Promise<CourseDeskExportJobRecord[]> {
  const result = await queryable.query<ExportJobRow>(
    `SELECT ${EXPORT_JOB_COLUMNS}
       FROM course_desk_export_job
      WHERE owner_id = $1 AND course_id = $2
      ORDER BY created_at DESC, id
      LIMIT $3`,
    [ownerId, courseId, limit],
  );
  return result.rows.map(mapExportJob);
}

export async function getCourseExport(
  queryable: Queryable,
  ownerId: string,
  jobId: string,
): Promise<CourseDeskExportJobRecord | null> {
  const result = await queryable.query<ExportJobRow>(
    `SELECT ${EXPORT_JOB_COLUMNS}
       FROM course_desk_export_job
      WHERE owner_id = $1 AND id = $2`,
    [ownerId, jobId],
  );
  const row = result.rows[0];
  return row ? mapExportJob(row) : null;
}

/**
 * 回收浏览器断线留下的僵尸任务：渲染/打包中的任务超过 15 分钟没有任何进度更新，
 * 说明认领它的标签页已经不在了。标记失败后，队列里的下一条才能被认领。
 */
export async function reclaimStaleExports(
  tx: Queryable,
  ownerId: string,
  courseId: string,
): Promise<number> {
  const result = await tx.query<{ id: string }>(
    `UPDATE course_desk_export_job
        SET status = 'failed',
            error = '导出中断（浏览器标签页已关闭），已自动回收',
            updated_at = now()
      WHERE owner_id = $1 AND course_id = $2
        AND status IN ('building', 'uploading', 'rendering')
        AND updated_at < now() - interval '15 minutes'
      RETURNING id`,
    [ownerId, courseId],
  );
  return result.rows.length;
}

/** 认领本课程最早的一条排队任务（`SKIP LOCKED` 防两个标签页抢同一条）。 */
export async function claimCourseExport(
  tx: Queryable,
  ownerId: string,
  courseId: string,
): Promise<CourseDeskExportJobRecord | null> {
  await reclaimStaleExports(tx, ownerId, courseId);
  const result = await tx.query<ExportJobRow>(
    `UPDATE course_desk_export_job
        SET status = 'building', attempts = attempts + 1, progress = 0.05, updated_at = now()
      WHERE id = (
        SELECT id FROM course_desk_export_job
         WHERE owner_id = $1 AND course_id = $2 AND status = 'queued'
         ORDER BY created_at, id
         LIMIT 1
         FOR UPDATE SKIP LOCKED
      )
      RETURNING ${EXPORT_JOB_COLUMNS}`,
    [ownerId, courseId],
  );
  const row = result.rows[0];
  return row ? mapExportJob(row) : null;
}

export async function attachExportRenderJob(
  tx: Queryable,
  ownerId: string,
  jobId: string,
  renderJobId: string,
): Promise<CourseDeskExportJobRecord | null> {
  const result = await tx.query<ExportJobRow>(
    `UPDATE course_desk_export_job
        SET status = 'rendering', render_job_id = $3, progress = 0.5, updated_at = now()
      WHERE owner_id = $1 AND id = $2 AND status IN ('building', 'uploading')
      RETURNING ${EXPORT_JOB_COLUMNS}`,
    [ownerId, jobId, renderJobId],
  );
  const row = result.rows[0];
  return row ? mapExportJob(row) : null;
}

export async function updateExportProgress(
  tx: Queryable,
  ownerId: string,
  jobId: string,
  progress: number,
): Promise<void> {
  await tx.query(
    `UPDATE course_desk_export_job
        SET progress = GREATEST(progress, LEAST($3::double precision, 0.99)), updated_at = now()
      WHERE owner_id = $1 AND id = $2 AND status <> ALL($4::text[])`,
    [ownerId, jobId, progress, [...EXPORT_TERMINAL_STATUSES]],
  );
}

export async function completeExportJob(
  tx: Queryable,
  ownerId: string,
  jobId: string,
  videoFileName: string,
): Promise<CourseDeskExportJobRecord | null> {
  const result = await tx.query<ExportJobRow>(
    `UPDATE course_desk_export_job
        SET status = 'succeeded', progress = 1, video_file_name = $3,
            error = NULL, updated_at = now()
      WHERE owner_id = $1 AND id = $2 AND status <> ALL($4::text[])
      RETURNING ${EXPORT_JOB_COLUMNS}`,
    [ownerId, jobId, videoFileName, [...EXPORT_TERMINAL_STATUSES]],
  );
  const row = result.rows[0];
  return row ? mapExportJob(row) : null;
}

export async function failExportJob(
  tx: Queryable,
  ownerId: string,
  jobId: string,
  message: string,
): Promise<CourseDeskExportJobRecord | null> {
  const result = await tx.query<ExportJobRow>(
    `UPDATE course_desk_export_job
        SET status = 'failed', error = $3, updated_at = now()
      WHERE owner_id = $1 AND id = $2 AND status <> ALL($4::text[])
      RETURNING ${EXPORT_JOB_COLUMNS}`,
    [ownerId, jobId, message, [...EXPORT_TERMINAL_STATUSES]],
  );
  const row = result.rows[0];
  return row ? mapExportJob(row) : null;
}

export async function cancelExportJob(
  tx: Queryable,
  ownerId: string,
  jobId: string,
): Promise<CourseDeskExportJobRecord | null> {
  const result = await tx.query<ExportJobRow>(
    `UPDATE course_desk_export_job
        SET status = 'cancelled', progress = 0, error = NULL, updated_at = now()
      WHERE owner_id = $1 AND id = $2 AND status <> ALL($3::text[])
      RETURNING ${EXPORT_JOB_COLUMNS}`,
    [ownerId, jobId, [...EXPORT_TERMINAL_STATUSES]],
  );
  const row = result.rows[0];
  return row ? mapExportJob(row) : null;
}

// ---------------------------------------------------------------------------
// 章节文档（一章一份 Markdown）
// ---------------------------------------------------------------------------

interface ChapterDocRow extends Record<string, unknown> {
  id: string;
  course_id: string;
  chapter_key: string;
  group_label: string;
  markdown: string;
  created_at: Date | string;
  updated_at: Date | string;
}

const CHAPTER_DOC_COLUMNS =
  'id, course_id, chapter_key, group_label, markdown, created_at, updated_at';

function mapChapterDoc(row: ChapterDocRow): CourseDeskChapterDocRecord {
  return {
    id: row.id,
    courseId: row.course_id,
    chapterKey: row.chapter_key,
    groupLabel: row.group_label,
    markdown: row.markdown,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export async function listChapterDocs(
  queryable: Queryable,
  ownerId: string,
  courseId: string,
): Promise<CourseDeskChapterDocRecord[]> {
  const result = await queryable.query<ChapterDocRow>(
    `SELECT ${CHAPTER_DOC_COLUMNS} FROM course_desk_chapter_doc
      WHERE owner_id = $1 AND course_id = $2
      ORDER BY created_at`,
    [ownerId, courseId],
  );
  return result.rows.map(mapChapterDoc);
}

export async function getChapterDoc(
  queryable: Queryable,
  ownerId: string,
  courseId: string,
  chapterKey: string,
): Promise<CourseDeskChapterDocRecord | null> {
  const result = await queryable.query<ChapterDocRow>(
    `SELECT ${CHAPTER_DOC_COLUMNS} FROM course_desk_chapter_doc
      WHERE owner_id = $1 AND course_id = $2 AND chapter_key = $3`,
    [ownerId, courseId, chapterKey],
  );
  return result.rows[0] ? mapChapterDoc(result.rows[0]) : null;
}

export async function saveChapterDoc(
  tx: Queryable,
  ownerId: string,
  courseId: string,
  input: { chapterKey: string; groupLabel: string; markdown: string },
): Promise<CourseDeskChapterDocRecord> {
  const result = await tx.query<ChapterDocRow>(
    `INSERT INTO course_desk_chapter_doc (id, owner_id, course_id, chapter_key, group_label, markdown)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (owner_id, course_id, chapter_key)
     DO UPDATE SET group_label = excluded.group_label,
                   markdown = excluded.markdown,
                   updated_at = now()
     RETURNING ${CHAPTER_DOC_COLUMNS}`,
    [createId('chapdoc'), ownerId, courseId, input.chapterKey, input.groupLabel, input.markdown],
  );
  return mapChapterDoc(result.rows[0]);
}
