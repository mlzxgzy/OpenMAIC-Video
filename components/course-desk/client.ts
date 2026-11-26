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
  CourseDeskExportJobRecord,
  CourseDeskItemView,
  CourseDeskVoice,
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

/** 一段已上传到课程目录的成片（`GET /api/courses/[id]/videos` 的行）。 */
export interface CourseVideoFile {
  fileName: string;
  sizeBytes: number;
  updatedAt: string;
  /** 已经登记到哪个条目；还没认领时为 null。 */
  itemId: string | null;
}

export interface CourseVideoUploadResult {
  video: { fileName: string; bytes: number };
  item?: CourseDeskItemView;
  items?: CourseDeskItemView[];
  stats?: CourseDeskCourseStats | null;
}

/** 成片的播放地址（同源 cookie，`<video>` 直接可用）。 */
export function courseVideoUrl(courseId: string, fileName: string): string {
  return `/api/courses/${encodeURIComponent(courseId)}/videos/${encodeURIComponent(fileName)}`;
}

/** 课程交付文档（DOCX / PDF / XLSX / ZIP）。 */
export interface CourseDocumentFile {
  fileName: string;
  sizeBytes: number;
  updatedAt: string;
}

/** 文档的打开/下载地址：PDF 直接预览，其余按附件下载。 */
export function courseDocumentUrl(courseId: string, fileName: string): string {
  return `/api/courses/${encodeURIComponent(courseId)}/documents/${encodeURIComponent(fileName)}`;
}

/** 内容库里可被排进课程的 stage（`GET /api/stages` 的行）。 */
export interface LibraryStage {
  id: string;
  name: string;
  description?: string;
  sceneCount: number;
  updatedAt: number;
}

/** 章节文档索引项。 */
export interface CourseDeskChapter {
  chapterKey: string;
  groupLabel: string;
  itemCount: number;
  hasDoc: boolean;
  updatedAt: string | null;
}

/** 章节文档正文。 */
export interface CourseDeskChapterDoc {
  markdown: string;
  updatedAt: string;
}

/** 渲染产出的文件名。 */
export interface RenderedDoc {
  docxFileName: string;
  pdfFileName: string | null;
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
    patch: {
      title?: string;
      goal?: string;
      materialIds?: string[];
      narrationVoice?: CourseDeskVoice | null;
    },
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

  async listCourseVideos(id: string): Promise<CourseVideoFile[]> {
    const data = await requestJson<{ videos: CourseVideoFile[] }>(
      `/api/courses/${encodeURIComponent(id)}/videos`,
    );
    return data.videos;
  },

  /**
   * 上传一段成片（裸二进制）。用 XHR 是为了拿上传进度；fetch 没有 upload 事件。
   * 带 `itemId` 时服务端落盘后直接登记，返回更新后的条目与进度。
   */
  uploadCourseVideo(
    id: string,
    file: File,
    options: {
      itemId?: string;
      durationSeconds?: number;
      onProgress?: (percent: number) => void;
    } = {},
  ): Promise<CourseVideoUploadResult> {
    const params = new URLSearchParams({ fileName: file.name });
    if (options.itemId) params.set('itemId', options.itemId);
    if (options.durationSeconds) params.set('durationSeconds', String(options.durationSeconds));
    const url = `/api/courses/${encodeURIComponent(id)}/videos?${params.toString()}`;
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url);
      xhr.setRequestHeader('content-type', file.type || 'application/octet-stream');
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          options.onProgress?.(Math.round((event.loaded / event.total) * 100));
        }
      };
      xhr.onerror = () => reject(new CourseDeskRequestError('上传失败：网络中断', 0));
      xhr.onload = () => {
        let payload: CourseVideoUploadResult & {
          error?: { code?: string; message?: string };
        } = { video: { fileName: file.name, bytes: 0 } };
        try {
          payload = JSON.parse(xhr.responseText) as typeof payload;
        } catch {
          // 非 JSON 错误页，下面按状态码兜底。
        }
        if (xhr.status < 200 || xhr.status >= 300) {
          reject(
            new CourseDeskRequestError(
              payload?.error?.message ?? `上传失败：HTTP ${xhr.status}`,
              xhr.status,
              payload?.error?.code,
            ),
          );
          return;
        }
        resolve(payload);
      };
      xhr.send(file);
    });
  },

  async registerCourseVideo(
    id: string,
    itemId: string,
    input: { fileName: string; durationSeconds?: number },
  ): Promise<{
    item: CourseDeskItemView;
    items: CourseDeskItemView[];
    stats: CourseDeskCourseStats | null;
  }> {
    return requestJson(
      `/api/courses/${encodeURIComponent(id)}/items/${encodeURIComponent(itemId)}/register`,
      { method: 'POST', body: JSON.stringify(input) },
    );
  },

  async listExports(id: string): Promise<CourseDeskExportJobRecord[]> {
    const data = await requestJson<{ jobs: CourseDeskExportJobRecord[] }>(
      `/api/courses/${encodeURIComponent(id)}/exports`,
    );
    return data.jobs;
  },

  async enqueueExports(
    id: string,
    options?: { force?: boolean; itemIds?: string[] },
  ): Promise<{ added: number; jobs: CourseDeskExportJobRecord[] }> {
    return requestJson(`/api/courses/${encodeURIComponent(id)}/exports`, {
      method: 'POST',
      body: JSON.stringify(options ?? {}),
    });
  },

  async claimExport(id: string): Promise<CourseDeskExportJobRecord | null> {
    const data = await requestJson<{ job: CourseDeskExportJobRecord | null }>(
      `/api/courses/${encodeURIComponent(id)}/exports/claim`,
      { method: 'POST', body: JSON.stringify({}) },
    );
    return data.job;
  },

  async patchExport(
    id: string,
    jobId: string,
    body: {
      action: 'attach-render' | 'progress' | 'complete' | 'fail' | 'cancel';
      renderJobId?: string;
      progress?: number;
      videoFileName?: string;
      message?: string;
    },
  ): Promise<CourseDeskExportJobRecord | null> {
    const data = await requestJson<{ job: CourseDeskExportJobRecord | null }>(
      `/api/courses/${encodeURIComponent(id)}/exports/${encodeURIComponent(jobId)}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    );
    return data.job;
  },

  async listCourseDocuments(id: string): Promise<CourseDocumentFile[]> {
    const data = await requestJson<{ documents: CourseDocumentFile[] }>(
      `/api/courses/${encodeURIComponent(id)}/documents`,
    );
    return data.documents;
  },

  /** 上传一份文档（裸二进制流）。同名文件直接覆盖，便于重新生成后回传。 */
  async uploadCourseDocument(
    id: string,
    file: File,
    onProgress?: (percent: number) => void,
  ): Promise<CourseDocumentFile> {
    const params = new URLSearchParams({ fileName: file.name });
    const url = `/api/courses/${encodeURIComponent(id)}/documents?${params.toString()}`;
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url);
      xhr.setRequestHeader('content-type', file.type || 'application/octet-stream');
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          onProgress?.(Math.round((event.loaded / event.total) * 100));
        }
      };
      xhr.onerror = () => reject(new CourseDeskRequestError('上传失败：网络中断', 0));
      xhr.onload = () => {
        let payload: {
          document?: CourseDocumentFile;
          error?: { code?: string; message?: string };
        } = {};
        try {
          payload = JSON.parse(xhr.responseText) as typeof payload;
        } catch {
          // 非 JSON 错误页，按状态码兜底。
        }
        if (xhr.status < 200 || xhr.status >= 300 || !payload.document) {
          reject(
            new CourseDeskRequestError(
              payload?.error?.message ?? `上传失败：HTTP ${xhr.status}`,
              xhr.status,
              payload?.error?.code,
            ),
          );
          return;
        }
        resolve(payload.document);
      };
      xhr.send(file);
    });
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

  async listChapterDocs(id: string): Promise<CourseDeskChapter[]> {
    const data = await requestJson<{ chapters: CourseDeskChapter[] }>(
      `/api/courses/${encodeURIComponent(id)}/chapter-docs`,
    );
    return data.chapters;
  },

  async getChapterDoc(
    id: string,
    key: string,
  ): Promise<{
    chapter: { chapterKey: string; groupLabel: string; itemCount: number };
    doc: CourseDeskChapterDoc | null;
  }> {
    return requestJson(
      `/api/courses/${encodeURIComponent(id)}/chapter-docs/${encodeURIComponent(key)}`,
    );
  },

  async saveChapterDoc(id: string, key: string, markdown: string): Promise<CourseDeskChapterDoc> {
    const data = await requestJson<{ doc: CourseDeskChapterDoc }>(
      `/api/courses/${encodeURIComponent(id)}/chapter-docs/${encodeURIComponent(key)}`,
      { method: 'PUT', body: JSON.stringify({ markdown }) },
    );
    return data.doc;
  },

  async draftChapterDoc(id: string, key: string): Promise<string> {
    const data = await requestJson<{ markdown: string }>(
      `/api/courses/${encodeURIComponent(id)}/chapter-docs/${encodeURIComponent(key)}/draft`,
      { method: 'POST', body: JSON.stringify({}) },
    );
    return data.markdown;
  },

  async aiEditChapterDoc(
    id: string,
    key: string,
    markdown: string,
    instruction: string,
  ): Promise<string> {
    const data = await requestJson<{ markdown: string }>(
      `/api/courses/${encodeURIComponent(id)}/chapter-docs/${encodeURIComponent(key)}/ai-edit`,
      { method: 'POST', body: JSON.stringify({ markdown, instruction }) },
    );
    return data.markdown;
  },

  async renderChapterDoc(id: string, key: string): Promise<RenderedDoc> {
    return requestJson(
      `/api/courses/${encodeURIComponent(id)}/chapter-docs/${encodeURIComponent(key)}/render`,
      { method: 'POST', body: JSON.stringify({}) },
    );
  },

  async renderBook(id: string): Promise<RenderedDoc & { chapters: number; missing: string[] }> {
    return requestJson(`/api/courses/${encodeURIComponent(id)}/chapter-docs/render-book`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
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

/** 出片任务的状态展示元数据（与 `CourseDeskExportJobStatus` 一一对应）。 */
export const EXPORT_STATUS_META: Record<
  CourseDeskExportJobRecord['status'],
  { label: string; className: string }
> = {
  queued: { label: '排队中', className: 'bg-slate-100 text-slate-600' },
  building: { label: '打包中', className: 'bg-sky-100 text-sky-700' },
  uploading: { label: '上传中', className: 'bg-sky-100 text-sky-700' },
  rendering: { label: '渲染中', className: 'bg-indigo-100 text-indigo-700' },
  succeeded: { label: '已完成', className: 'bg-emerald-100 text-emerald-700' },
  failed: { label: '失败', className: 'bg-red-100 text-red-700' },
  cancelled: { label: '已取消', className: 'bg-slate-100 text-slate-500' },
};
