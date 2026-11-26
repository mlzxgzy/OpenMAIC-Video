/**
 * 课程台（course desk）的表：课程 → 条目 → 内容指针，以及录制任务。
 *
 * 与 `curriculum_*` 是两套独立实体：旧层是"课程计划 + 生成物"的台账，本层只做
 * 引用与排产。`content` 不复制内容，只存 `stage_id`（已生成的课件）或 `asset_id`
 * （录屏成片）指针；课程条目只存意图（title/brief）和指针。
 *
 * 与其它 app store 一样按需惰性建表，走共享的 bootstrap lock。
 */
import type { Queryable } from '@openmaic/storage/document/pg';
import { applySchemaMigrations, type SchemaMigrationSet } from '@openmaic/storage/pg-migrations';

const COURSE_DESK_SCHEMA = `
CREATE TABLE IF NOT EXISTS course_desk_course (
  id                   TEXT PRIMARY KEY,
  owner_id             TEXT NOT NULL,
  title                TEXT NOT NULL,
  goal                 TEXT,
  outline_confirmed_at TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS course_desk_course_owner_idx
  ON course_desk_course (owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS course_desk_content (
  id               TEXT PRIMARY KEY,
  owner_id         TEXT NOT NULL,
  kind             TEXT NOT NULL,
  stage_id         TEXT,
  asset_id         TEXT,
  title            TEXT NOT NULL,
  duration_seconds INTEGER,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT course_desk_content_kind_known CHECK (kind IN ('classroom','video')),
  CONSTRAINT course_desk_content_pointer CHECK (
    (kind = 'classroom' AND stage_id IS NOT NULL AND asset_id IS NULL) OR
    (kind = 'video'     AND asset_id  IS NOT NULL AND stage_id IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS course_desk_content_owner_stage_idx
  ON course_desk_content (owner_id, stage_id)
  WHERE stage_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS course_desk_content_owner_created_idx
  ON course_desk_content (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS course_desk_item (
  id          TEXT PRIMARY KEY,
  owner_id    TEXT NOT NULL,
  course_id   TEXT NOT NULL REFERENCES course_desk_course(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL DEFAULT 0,
  group_label TEXT,
  title       TEXT NOT NULL,
  brief       TEXT,
  brief_hash  TEXT,
  kind        TEXT NOT NULL,
  content_id  TEXT REFERENCES course_desk_content(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT course_desk_item_kind_known CHECK (kind IN ('explain','lab'))
);

CREATE INDEX IF NOT EXISTS course_desk_item_course_idx
  ON course_desk_item (course_id, position, created_at);

CREATE TABLE IF NOT EXISTS course_desk_rec_job (
  id             TEXT PRIMARY KEY,
  owner_id       TEXT NOT NULL,
  item_id        TEXT NOT NULL REFERENCES course_desk_item(id) ON DELETE CASCADE,
  take           INTEGER NOT NULL DEFAULT 1,
  vm_ref         TEXT,
  snapshot       TEXT,
  script_ref     TEXT,
  phase          TEXT NOT NULL,
  video_asset_id TEXT,
  log_asset_id   TEXT,
  marks_asset_id TEXT,
  sheet_asset_id TEXT,
  verify         JSONB,
  error          TEXT,
  started_at     TIMESTAMPTZ,
  ended_at       TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT course_desk_rec_job_phase_known CHECK (phase IN
    ('prepare','reset','capture','drive','verify','build','done','failed','needs_takeover'))
);

CREATE UNIQUE INDEX IF NOT EXISTS course_desk_rec_job_item_take_idx
  ON course_desk_rec_job (item_id, take);
`;

/**
 * M1：生成排产。
 *
 * `material_ids` 挂在该课上的素材（只存 id，起跑时由生成器校验）；
 * `production_run_id` 指向本条的 generation run（状态仍在 `generation_runs`，
 * 读取时对账）；`production_requested_at` 非空表示"已确认、等并发位"；
 * `last_error` 只在起跑/运行失败时写，成功后清空。
 */
const COURSE_DESK_PRODUCTION_SCHEMA = `
ALTER TABLE course_desk_course
  ADD COLUMN IF NOT EXISTS material_ids JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE course_desk_item
  ADD COLUMN IF NOT EXISTS production_run_id TEXT,
  ADD COLUMN IF NOT EXISTS production_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_error TEXT;

CREATE INDEX IF NOT EXISTS course_desk_item_queue_idx
  ON course_desk_item (owner_id, production_requested_at)
  WHERE production_requested_at IS NOT NULL;
`;

/**
 * M1 补丁：重做要记住"这次 run 用的 brief 指纹"。
 *
 * `brief_hash` 描述的是当前挂的内容来自哪版 brief；重做时旧内容还在，所以
 * 不能立刻改写它。派发时把指纹暂存在 `production_brief_hash`，新内容回填的
 * 同时再搬进 `brief_hash`。run 失败/取消只清暂存，旧内容的指纹保持不变。
 */
const COURSE_DESK_PRODUCTION_INTENT_SCHEMA = `
ALTER TABLE course_desk_item
  ADD COLUMN IF NOT EXISTS production_brief_hash TEXT;
`;

/**
 * B4：课程级音色。
 *
 * 讲解视频的旁白由 TTS 生成；一门课应该从头到尾一个声音。音色存在课程上
 * （`{ providerId, voiceId, speed }`），排产时透传给生成 run；为空时用
 * provider 自己的默认音色。
 */
const COURSE_DESK_VOICE_SCHEMA = `
ALTER TABLE course_desk_course
  ADD COLUMN IF NOT EXISTS narration_voice JSONB;
`;

export const COURSE_DESK_MIGRATIONS: SchemaMigrationSet = {
  store: 'course_desk',
  migrations: [
    { version: 1, name: 'baseline', up: COURSE_DESK_SCHEMA, transaction: true },
    {
      version: 2,
      name: 'production queue',
      up: COURSE_DESK_PRODUCTION_SCHEMA,
      transaction: true,
    },
    {
      version: 3,
      name: 'production intent',
      up: COURSE_DESK_PRODUCTION_INTENT_SCHEMA,
      transaction: true,
    },
    {
      version: 4,
      name: 'course voice',
      up: COURSE_DESK_VOICE_SCHEMA,
      transaction: true,
    },
  ],
};

export async function ensureCourseDeskSchema(queryable: Queryable): Promise<void> {
  await applySchemaMigrations(queryable, COURSE_DESK_MIGRATIONS);
}
