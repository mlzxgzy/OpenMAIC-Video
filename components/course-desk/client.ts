/**
 * `/courses` 的浏览器端数据面：一个 fetch 封装 + 状态/类型的展示元数据。
 *
 * 所有请求走同源 cookie，错误从中台统一的 `{ error: { code, message } }`
 * 或 owner 路由的 `{ success: false, errorCode, error }` 封套里取消息。
 */
import type {
  CourseDeskCourseDetail,
  CourseDeskCourseRecord,
  CourseDeskCourseStats,
  CourseDeskCourseSummary,
  CourseDeskItemKind,
  CourseDeskItemStatus,
  CourseDeskItemView,
} from '@/lib/course-desk/types';

export class CourseDeskRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'CourseDeskRequestError';
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...init,
    headers: {
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const payload = (await response.json().catch(() => null)) as {
    error?: { code?: string; message?: string };
    errorCode?: string;
    [key: string]: unknown;
  } | null;
  if (!response.ok) {
    const code = payload?.error?.code ?? payload?.errorCode;
    const message =
      payload?.error?.message ?? payload?.errorCode ?? `请求失败：HTTP ${response.status}`;
    throw new CourseDeskRequestError(message, response.status, code);
  }
  return payload as T;
}

export interface NewCourseDeskItem {
  title: string;
  kind?: CourseDeskItemKind;
  brief?: string;
  groupLabel?: string;
  stageId?: string;
  durationSeconds?: number;
}

export interface CourseDeskItemPatch {
  title?: string;
  kind?: CourseDeskItemKind;
  brief?: string;
  groupLabel?: string;
}

/** 大纲起草的返回条目（还没落库，用户可改）。 */
export interface OutlineDraftItemClient {
  title: string;
  brief: string | null;
  kind: CourseDeskItemKind;
  groupLabel: string | null;
}

/** 素材库的一行（`GET /api/materials` 的视图）。 */
export interface OwnerMaterialView {
  materialId: string;
  kind: string;
  originalName?: string;
  mime?: string;
  bytes: number;
  createdAt: string;
}

export interface PlanCourseResult {
  course: CourseDeskCourseRecord | null;
  items: CourseDeskItemView[];
  stats: CourseDeskCourseStats | null;
  added: number;
  queued: number;
  dispatched: number;
  pumpError: string | null;
}

/** 内容库里可被排进课程的 stage（`GET /api/stages` 的行）。 */
export interface LibraryStage {
  id: string;
  name: string;
  description?: string;
  sceneCount: number;
  updatedAt: number;
}

export const courseDeskApi = {
  async listCourses(): Promise<CourseDeskCourseSummary[]> {
    const data = await requestJson<{ courses: CourseDeskCourseSummary[] }>('/api/courses');
    return data.courses;
  },

  async createCourse(input: { title: string; goal?: string }): Promise<CourseDeskCourseRecord> {
    const data = await requestJson<{ course: CourseDeskCourseRecord }>('/api/courses', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return data.course;
  },

  async getCourse(id: string): Promise<CourseDeskCourseDetail> {
    return requestJson<CourseDeskCourseDetail>(`/api/courses/${encodeURIComponent(id)}`);
  },

  async updateCourse(
    id: string,
    patch: { title?: string; goal?: string; materialIds?: string[] },
  ): Promise<CourseDeskCourseRecord> {
    const data = await requestJson<{ course: CourseDeskCourseRecord }>(
      `/api/courses/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
    );
    return data.course;
  },

  async deleteCourse(id: string): Promise<void> {
    await requestJson(`/api/courses/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async addItems(id: string, items: NewCourseDeskItem[]): Promise<CourseDeskItemView[]> {
    const data = await requestJson<{ items: CourseDeskItemView[] }>(
      `/api/courses/${encodeURIComponent(id)}/items`,
      { method: 'POST', body: JSON.stringify({ items }) },
    );
    return data.items;
  },

  async reorderItems(id: string, itemIds: string[]): Promise<CourseDeskItemView[]> {
    const data = await requestJson<{ items: CourseDeskItemView[] }>(
      `/api/courses/${encodeURIComponent(id)}/items/reorder`,
      { method: 'POST', body: JSON.stringify({ itemIds }) },
    );
    return data.items;
  },

  async updateItem(
    id: string,
    itemId: string,
    patch: CourseDeskItemPatch,
  ): Promise<CourseDeskItemView> {
    const data = await requestJson<{ item: CourseDeskItemView }>(
      `/api/courses/${encodeURIComponent(id)}/items/${encodeURIComponent(itemId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
    );
    return data.item;
  },

  async deleteItem(id: string, itemId: string): Promise<void> {
    await requestJson(
      `/api/courses/${encodeURIComponent(id)}/items/${encodeURIComponent(itemId)}`,
      { method: 'DELETE' },
    );
  },

  async listLibraryStages(): Promise<LibraryStage[]> {
    const data = await requestJson<{ stages: LibraryStage[] }>('/api/stages');
    return data.stages;
  },

  async listMaterials(): Promise<OwnerMaterialView[]> {
    const data = await requestJson<{ materials: OwnerMaterialView[] }>('/api/materials');
    return data.materials;
  },

  async outline(
    id: string,
    input: { count?: number; instruction?: string } = {},
  ): Promise<OutlineDraftItemClient[]> {
    const data = await requestJson<{ items: OutlineDraftItemClient[] }>(
      `/api/courses/${encodeURIComponent(id)}/outline`,
      { method: 'POST', body: JSON.stringify(input) },
    );
    return data.items;
  },

  async plan(
    id: string,
    input: { items?: NewCourseDeskItem[]; start?: boolean },
  ): Promise<PlanCourseResult> {
    return requestJson<PlanCourseResult>(`/api/courses/${encodeURIComponent(id)}/plan`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async redoItem(
    id: string,
    itemId: string,
  ): Promise<{
    item: CourseDeskItemView | null;
    items: CourseDeskItemView[];
    stats: CourseDeskCourseStats | null;
    dispatched: number;
    pumpError: string | null;
  }> {
    return requestJson(
      `/api/courses/${encodeURIComponent(id)}/items/${encodeURIComponent(itemId)}/redo`,
      {
        method: 'POST',
      },
    );
  },
};

export interface ItemStatusMeta {
  label: string;
  className: string;
  dotClassName: string;
}

export const ITEM_STATUS_META: Record<CourseDeskItemStatus, ItemStatusMeta> = {
  planned: {
    label: '待产出',
    className: 'border-border bg-muted text-muted-foreground',
    dotClassName: 'bg-muted-foreground/60',
  },
  queued: {
    label: '排队中',
    className: 'border-indigo-600/30 bg-indigo-600/10 text-indigo-700 dark:text-indigo-300',
    dotClassName: 'bg-indigo-500',
  },
  producing: {
    label: '产出中',
    className: 'border-sky-600/30 bg-sky-600/10 text-sky-700 dark:text-sky-300',
    dotClassName: 'bg-sky-500',
  },
  ready: {
    label: '已就绪',
    className: 'border-emerald-600/30 bg-emerald-600/10 text-emerald-700 dark:text-emerald-300',
    dotClassName: 'bg-emerald-500',
  },
  stale: {
    label: '待更新',
    className: 'border-amber-600/30 bg-amber-600/10 text-amber-700 dark:text-amber-300',
    dotClassName: 'bg-amber-500',
  },
  failed: {
    label: '失败',
    className: 'border-destructive/30 bg-destructive/10 text-destructive',
    dotClassName: 'bg-destructive',
  },
  needs_takeover: {
    label: '需人工',
    className: 'border-orange-600/30 bg-orange-600/10 text-orange-700 dark:text-orange-300',
    dotClassName: 'bg-orange-500',
  },
};

export const ITEM_KIND_META: Record<CourseDeskItemKind, { label: string; className: string }> = {
  explain: { label: '讲解', className: 'border-border text-muted-foreground' },
  lab: { label: '实操', className: 'border-violet-600/30 text-violet-700 dark:text-violet-300' },
};

export function formatDateTime(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatDuration(totalSeconds: number | null | undefined): string {
  if (!totalSeconds || totalSeconds <= 0) return '-';
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.round(totalSeconds % 60);
  if (minutes === 0) return `${seconds} 秒`;
  return seconds === 0 ? `${minutes} 分钟` : `${minutes} 分 ${seconds} 秒`;
}
