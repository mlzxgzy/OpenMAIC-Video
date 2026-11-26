/**
 * 课程台的记录类型与视图类型。
 *
 * 数据库行用 Record（camelCase），交给界面的视图在 Record 之上补两个推导字段：
 * 条目状态（`status`）和课程进度（`ready` / `total`）。状态不落表 —— 见
 * `status.ts` 的优先级表。
 */
export type CourseDeskContentKind = 'classroom' | 'video';
export type CourseDeskItemKind = 'explain' | 'lab';

export const COURSE_DESK_ITEM_KINDS: readonly CourseDeskItemKind[] = ['explain', 'lab'];

export const COURSE_DESK_REC_PHASES = [
  'prepare',
  'reset',
  'capture',
  'drive',
  'verify',
  'build',
  'done',
  'failed',
  'needs_takeover',
] as const;

export type CourseDeskRecPhase = (typeof COURSE_DESK_REC_PHASES)[number];

/** 这几种 phase 表示"正在跑"，界面显示 producing。 */
export const COURSE_DESK_ACTIVE_REC_PHASES: readonly CourseDeskRecPhase[] = [
  'prepare',
  'reset',
  'capture',
  'drive',
  'verify',
  'build',
];

/** generation run 与本层相关的状态（与 lib/server/generation/run/types.ts 一致）。 */
export type CourseDeskRunState =
  | 'preparing'
  | 'outlining'
  | 'awaiting_outline_confirmation'
  | 'generating'
  | 'paused'
  | 'completed'
  | 'ended';

/** 这几种 run 状态表示"正在跑"，界面显示 producing。 */
export const COURSE_DESK_ACTIVE_RUN_STATES: readonly CourseDeskRunState[] = [
  'preparing',
  'outlining',
  'awaiting_outline_confirmation',
  'generating',
];

/** run 停在这两个状态而没有产出：算失败，要人重试。 */
export const COURSE_DESK_FAILED_RUN_STATES: readonly CourseDeskRunState[] = ['paused', 'ended'];

export type CourseDeskItemStatus =
  | 'planned'
  | 'queued'
  | 'producing'
  | 'ready'
  | 'stale'
  | 'failed'
  | 'needs_takeover';

/**
 * 课程级旁白音色：一门课从头到尾一个声音。`speed` 是配音语速倍率。
 * 为空表示用 TTS provider 自己的默认音色。
 */
export interface CourseDeskVoice {
  providerId: string;
  voiceId: string;
  speed: number;
}

export const COURSE_DESK_VOICE_SPEED_MIN = 0.5;
export const COURSE_DESK_VOICE_SPEED_MAX = 2;

export interface CourseDeskCourseRecord {
  id: string;
  title: string;
  goal: string | null;
  materialIds: string[];
  narrationVoice: CourseDeskVoice | null;
  outlineConfirmedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CourseDeskContentRecord {
  id: string;
  kind: CourseDeskContentKind;
  stageId: string | null;
  assetId: string | null;
  title: string;
  durationSeconds: number | null;
}

export interface CourseDeskItemRecord {
  id: string;
  courseId: string;
  position: number;
  groupLabel: string | null;
  title: string;
  brief: string | null;
  briefHash: string | null;
  kind: CourseDeskItemKind;
  contentId: string | null;
  /** 课件 stage（独立于内容指针）；登记成片后仍保留，用来"回课件看一眼"。 */
  stageId: string | null;
  /** 本条的 generation run；产出后保留，重做时换新。 */
  productionRunId: string | null;
  /** 非空 = 已确认、正在等并发位。 */
  productionRequestedAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CourseDeskRecJobRecord {
  id: string;
  itemId: string;
  take: number;
  phase: CourseDeskRecPhase;
  vmRef: string | null;
  snapshot: string | null;
  scriptRef: string | null;
  videoAssetId: string | null;
  error: string | null;
  startedAt: string | null;
  endedAt: string | null;
}

/** 条目视图：Record + 推导出的状态 + 解开指针后的预览字段。 */
export interface CourseDeskItemView extends CourseDeskItemRecord {
  status: CourseDeskItemStatus;
  durationSeconds: number | null;
  stageId: string | null;
  /** 已登记的成片文件名（`content(kind=video).asset_id` 去掉 `videos/` 前缀）。 */
  videoFileName: string | null;
  recJob: Pick<CourseDeskRecJobRecord, 'id' | 'take' | 'phase'> | null;
  /** 本条排产的当前情况；从未排产为 null。 */
  production: {
    runId: string | null;
    state: CourseDeskRunState | null;
    requestedAt: string | null;
  } | null;
}

export interface CourseDeskCourseStats {
  total: number;
  ready: number;
  attention: number;
  totalDurationSeconds: number;
  percent: number;
}

export interface CourseDeskCourseSummary extends CourseDeskCourseRecord {
  stats: CourseDeskCourseStats;
  lastItemTitle: string | null;
}

export interface CourseDeskCourseDetail {
  course: CourseDeskCourseRecord;
  items: CourseDeskItemView[];
  stats: CourseDeskCourseStats;
}

/** B6 出片任务的状态。与存储表 `course_desk_export_job.status` 一致。 */
export const COURSE_DESK_EXPORT_STATUSES = [
  'queued',
  'building',
  'uploading',
  'rendering',
  'succeeded',
  'failed',
  'cancelled',
] as const;

export type CourseDeskExportJobStatus = (typeof COURSE_DESK_EXPORT_STATUSES)[number];

/** 还在推进中的状态；页面据此决定要不要继续跑认领循环。 */
export const COURSE_DESK_EXPORT_ACTIVE_STATUSES: readonly CourseDeskExportJobStatus[] = [
  'queued',
  'building',
  'uploading',
  'rendering',
];

export interface CourseDeskExportJobRecord {
  id: string;
  courseId: string;
  itemId: string;
  stageId: string;
  title: string;
  status: CourseDeskExportJobStatus;
  /** 0–1；构建与渲染各占一半，页面只用来画进度条。 */
  progress: number;
  renderJobId: string | null;
  error: string | null;
  attempts: number;
  videoFileName: string | null;
  createdAt: string;
  updatedAt: string;
}

/** 一章一份的培训手册 Markdown 源。 */
export interface CourseDeskChapterDocRecord {
  id: string;
  courseId: string;
  /** groupLabel 的 URL 编码；条目与文档靠它对齐。 */
  chapterKey: string;
  groupLabel: string;
  markdown: string;
  createdAt: string;
  updatedAt: string;
}

/** 列表视图：章节 + 该章条目数 + 是否已有 Markdown。 */
export interface CourseDeskChapterView {
  chapterKey: string;
  groupLabel: string;
  itemCount: number;
  hasDoc: boolean;
  updatedAt: string | null;
}
