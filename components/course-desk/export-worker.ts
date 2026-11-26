'use client';

/**
 * B6 出片队列的浏览器侧执行者。
 *
 * 为什么必须在浏览器里跑：ZIP 需要离屏 DOM 快照和本地字体/图片资产，服务端
 * 没有这两样（与旧台账的 `lib/curriculum/export-worker.ts` 同因）。这里只做
 * 课程台自己的队列：认领 → 构建 ZIP → 提交渲染 → 轮询 → 下载 → 回传登记。
 *
 * 约束：
 *  - 页面必须开着（用户已确认接受），关掉后任务停在 building/rendering，
 *    下次打开会被认领器跳过 —— 所以 `claim` 只取 `queued`；卡住的旧任务由
 *    人点「取消」。
 *  - 同时最多两条：渲染服务本身是 CPU 密集型，再多只会互相拖慢。
 */
import { useEffect, useRef } from 'react';

import {
  COURSE_DESK_EXPORT_ACTIVE_STATUSES,
  type CourseDeskExportJobRecord,
} from '@/lib/course-desk/types';

import { courseDeskApi } from './client';

const MAX_PARALLEL = 2; // 每个课程页 2 条，两个课程页合计 4 条，与 15049 的 4 槽对齐
const RENDER_POLL_MS = 3000;
const RENDER_TIMEOUT_MS = 60 * 60 * 1000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function buildZipAndSubmit(job: CourseDeskExportJobRecord): Promise<string> {
  const [{ accessDocument }, { buildExportZip }] = await Promise.all([
    import('@/lib/document-store'),
    import('@/lib/video-export-app/build-export-zip'),
  ]);
  const accessed = await accessDocument(job.stageId);
  if (!accessed.document) throw new Error('找不到课堂文档');

  const built = await buildExportZip({
    resolution: '1080p',
    burnInSubtitles: false,
    locale: 'zh-CN',
    // 录播成片不要 spotlight 遮罩：长句旁白下标题会被压暗，学员看不清。
    stripFocusEffects: true,
    source: {
      stage: accessed.document.stage as never,
      scenes: accessed.document.scenes as never,
    },
  });

  const form = new FormData();
  form.append('project', built.zipBlob, 'project.zip');
  form.append('fps', '30');
  form.append('quality', 'standard');
  form.append('format', 'mp4');

  const response = await fetch('/api/export-video/render', {
    method: 'POST',
    credentials: 'same-origin',
    body: form,
  });
  const payload = (await response.json().catch(() => ({}))) as {
    jobId?: string;
    error?: string;
    details?: string;
  };
  if (!response.ok || !payload.jobId) {
    throw new Error(
      [payload.error, payload.details].filter(Boolean).join(': ') ||
        `提交渲染失败：HTTP ${response.status}`,
    );
  }
  return payload.jobId;
}

async function waitForRender(
  courseId: string,
  job: CourseDeskExportJobRecord,
  renderJobId: string,
): Promise<void> {
  const startedAt = Date.now();
  for (;;) {
    if (Date.now() - startedAt > RENDER_TIMEOUT_MS) throw new Error('渲染超时');
    const response = await fetch(`/api/export-video/render/${encodeURIComponent(renderJobId)}`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    const payload = (await response.json().catch(() => ({}))) as {
      status?: string;
      progress?: number;
      error?: string;
    };
    if (!response.ok) throw new Error(payload.error || '查询渲染状态失败');

    if (typeof payload.progress === 'number' && Number.isFinite(payload.progress)) {
      const progress = 0.5 + Math.max(0, Math.min(1, payload.progress)) * 0.4;
      await courseDeskApi
        .patchExport(courseId, job.id, { action: 'progress', progress })
        .catch(() => undefined);
    }
    if (payload.status === 'succeeded') return;
    if (payload.status === 'failed' || payload.status === 'cancelled') {
      throw new Error(payload.error || `渲染任务${payload.status}`);
    }
    await sleep(RENDER_POLL_MS);
  }
}

/** 读 MP4 时长（as 元数据），失败回 0——时长只影响进度环里的合计。 */
async function measureDuration(blob: Blob): Promise<number> {
  const url = URL.createObjectURL(blob);
  try {
    const duration = await new Promise<number>((resolve) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.onloadedmetadata = () => resolve(Number.isFinite(video.duration) ? video.duration : 0);
      video.onerror = () => resolve(0);
      video.src = url;
    });
    return Math.round(duration);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function downloadAndAttach(
  courseId: string,
  job: CourseDeskExportJobRecord,
  renderJobId: string,
): Promise<string> {
  const response = await fetch(
    `/api/export-video/render/${encodeURIComponent(renderJobId)}/download`,
    { credentials: 'same-origin' },
  );
  if (!response.ok) throw new Error(`下载成片失败：HTTP ${response.status}`);
  const blob = await response.blob();
  if (blob.size === 0) throw new Error('下载到的成片是空的');

  const fileName = `${job.title.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'video'}.mp4`;
  const durationSeconds = await measureDuration(blob);
  const uploaded = await courseDeskApi.uploadCourseVideo(
    courseId,
    new File([blob], fileName, { type: 'video/mp4' }),
    { itemId: job.itemId, durationSeconds },
  );
  return uploaded.video.fileName;
}

async function processJob(
  courseId: string,
  job: CourseDeskExportJobRecord,
  onChanged: () => void,
): Promise<void> {
  try {
    const renderJobId = await buildZipAndSubmit(job);
    await courseDeskApi.patchExport(courseId, job.id, {
      action: 'attach-render',
      renderJobId,
    });
    await waitForRender(courseId, job, renderJobId);
    const videoFileName = await downloadAndAttach(courseId, job, renderJobId);
    await courseDeskApi.patchExport(courseId, job.id, { action: 'complete', videoFileName });
  } catch (error) {
    const message = error instanceof Error ? error.message : '出片失败';
    await courseDeskApi
      .patchExport(courseId, job.id, { action: 'fail', message: message.slice(0, 500) })
      .catch(() => undefined);
  } finally {
    onChanged();
  }
}

/**
 * 挂到课程详情页：有排队任务就认领，最多同时两条。`jobs` 是页面持有的一份
 * 任务快照，认领或状态变化后调用 `onChanged` 让页面刷新。
 */
export function useCourseExportWorker(params: {
  courseId: string;
  jobs: CourseDeskExportJobRecord[];
  onChanged: () => void;
}): void {
  const { courseId, jobs, onChanged } = params;
  const jobsRef = useRef(jobs);
  const onChangedRef = useRef(onChanged);
  const courseRef = useRef(courseId);
  const inflightRef = useRef(new Set<string>());

  useEffect(() => {
    jobsRef.current = jobs;
  }, [jobs]);
  useEffect(() => {
    onChangedRef.current = onChanged;
  }, [onChanged]);
  useEffect(() => {
    courseRef.current = courseId;
  }, [courseId]);

  useEffect(() => {
    let cancelled = false;

    const tick = async () => {
      if (cancelled) return;
      const active = jobsRef.current.some((job) =>
        COURSE_DESK_EXPORT_ACTIVE_STATUSES.includes(job.status),
      );
      if (!active) return;

      while (!cancelled && inflightRef.current.size < MAX_PARALLEL) {
        const queued = jobsRef.current.some(
          (job) => job.status === 'queued' && !inflightRef.current.has(job.id),
        );
        if (!queued) break;
        let claimed: CourseDeskExportJobRecord | null = null;
        try {
          claimed = await courseDeskApi.claimExport(courseRef.current);
        } catch {
          break;
        }
        if (!claimed || cancelled) break;
        const job = claimed;
        inflightRef.current.add(job.id);
        void processJob(courseRef.current, job, onChangedRef.current).finally(() => {
          inflightRef.current.delete(job.id);
          onChangedRef.current();
        });
      }
    };

    void tick();
    const timer = setInterval(() => void tick(), RENDER_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);
}
