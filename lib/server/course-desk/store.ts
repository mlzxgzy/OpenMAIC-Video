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
  CourseDeskContentRecord,
  CourseDeskCourseDetail,
  CourseDeskCourseRecord,
  CourseDeskCourseStats,
  CourseDeskCourseSummary,
  CourseDeskItemRecord,
  CourseDeskItemView,
  CourseDeskRecJobRecord,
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

interface RecJobRow extends Record<string, unknown> {
  item_id: string;
  id: string;
  take: number;
  phase: CourseDeskRecJobRecord['phase'];
}

const COURSE_COLUMNS = `id, title, goal, outline_confirmed_at, created_at, updated_at`;
const ITEM_COLUMNS = `id, course_id, position, group_label, title, brief, brief_hash, kind,
       content_id, created_at, updated_at`;
const CONTENT_COLUMNS = `id, kind, stage_id, asset_id, title, duration_seconds`;

function mapCourse(row: CourseRow): CourseDeskCourseRecord {
  return {
    id: row.id,
    title: row.title,
    goal: row.goal,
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

/** 把条目、内容指针与最近一次录制拼成界面视图。 */
function toItemView(
  item: CourseDeskItemRecord,
  contents: Map<string, CourseDeskContentRecord>,
  latestRecJobs: Map<string, RecJobRow>,
): CourseDeskItemView {
  const content = item.contentId ? contents.get(item.contentId) : undefined;
  const recJob = latestRecJobs.get(item.id);
  return {
    ...item,
    status: deriveItemStatus({
      contentId: item.contentId,
      brief: item.brief,
      briefHash: item.briefHash,
      latestRecJob: recJob ? { take: recJob.take, phase: recJob.phase } : null,
    }),
    durationSeconds: content?.durationSeconds ?? null,
    stageId: content?.stageId ?? null,
    recJob: recJob ? { id: recJob.id, take: recJob.take, phase: recJob.phase } : null,
  };
}

function itemStatus(
  item: CourseDeskItemRecord,
  latestRecJobs: Map<string, RecJobRow>,
): CourseDeskItemView['status'] {
  const job = latestRecJobs.get(item.id);
  return deriveItemStatus({
    contentId: item.contentId,
    brief: item.brief,
    briefHash: item.briefHash,
    latestRecJob: job ? { take: job.take, phase: job.phase } : null,
  });
}

function statsOf(
  items: CourseDeskItemRecord[],
  contents: Map<string, CourseDeskContentRecord>,
  latestRecJobs: Map<string, RecJobRow>,
): CourseDeskCourseStats {
  return computeCourseStats(
    items.map((item) => ({
      status: itemStatus(item, latestRecJobs),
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
      stats: statsOf(courseItems, contents, latestRecJobs),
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
    items: items.map((item) => toItemView(item, contents, latestRecJobs)),
    stats: statsOf(items, contents, latestRecJobs),
  };
}

export interface CourseDeskCourseInput {
  title: string;
  goal: string | null;
}

export async function createCourse(
  tx: Queryable,
  ownerId: string,
  input: CourseDeskCourseInput,
): Promise<CourseDeskCourseRecord> {
  const result = await tx.query<CourseRow>(
    `INSERT INTO course_desk_course (id, owner_id, title, goal)
     VALUES ($1, $2, $3, $4)
     RETURNING ${COURSE_COLUMNS}`,
    [createId('course'), ownerId, input.title, input.goal],
  );
  return mapCourse(result.rows[0]!);
}

export interface CourseDeskCoursePatch {
  title?: string;
  goal?: string | null;
}

export async function updateCourse(
  tx: Queryable,
  ownerId: string,
  courseId: string,
  patch: CourseDeskCoursePatch,
): Promise<CourseDeskCourseRecord> {
  const hasGoal = 'goal' in patch;
  const result = await tx.query<CourseRow>(
    `UPDATE course_desk_course
        SET title = COALESCE($3, title),
            goal = CASE WHEN $4 THEN $5 ELSE goal END,
            updated_at = now()
      WHERE id = $1 AND owner_id = $2
      RETURNING ${COURSE_COLUMNS}`,
    [courseId, ownerId, patch.title ?? null, hasGoal, patch.goal ?? null],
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
  const items = await loadItems(queryable, ownerId, courseId);
  const [contents, latestRecJobs] = await Promise.all([
    loadContents(queryable, ownerId),
    loadLatestRecJobs(
      queryable,
      ownerId,
      items.map((item) => item.id),
    ),
  ]);
  return items.map((item) => toItemView(item, contents, latestRecJobs));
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
