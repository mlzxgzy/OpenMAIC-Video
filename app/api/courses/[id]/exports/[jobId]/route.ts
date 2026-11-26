/**
 * PATCH /api/courses/[id]/exports/[jobId] — 出片任务状态回写。
 *
 * 浏览器 worker 的四个节点：attach-render（已提交渲染）、progress（渲染进度）、
 * complete（MP4 已回传课程）、fail（任何一步失败）。cancel 供人手动放弃。
 */
import type { NextRequest } from 'next/server';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { fenceOwnerWrite, ownerWriteErrorResponse } from '@/lib/persistence/owner-merges';
import { ownerJson } from '@/lib/server/agent-runtime/route-response';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import {
  attachExportRenderJob,
  cancelExportJob,
  completeExportJob,
  failExportJob,
  getCourseDeskProvider,
  getCourseExport,
  updateExportProgress,
} from '@/lib/server/course-desk/store';
import { withRequestOwner } from '@/lib/server/identity/with-owner';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string; jobId: string }> };

interface PatchBody {
  action?: unknown;
  renderJobId?: unknown;
  progress?: unknown;
  videoFileName?: unknown;
  message?: unknown;
}

function readString(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

export async function PATCH(req: NextRequest, { params }: Params) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  let body: PatchBody;
  try {
    body = (await req.json()) as PatchBody;
  } catch {
    return courseDeskJsonError(400, 'INVALID_REQUEST', '请求体必须是 JSON');
  }
  const action = readString(body.action, 32);
  if (!action) return courseDeskJsonError(400, 'INVALID_REQUEST', '缺少 action');

  return withRequestOwner(req, async (principal, responseHeaders) => {
    const { ownerId } = principal;
    const { id, jobId } = await params;
    try {
      const { withTransaction } = await getCourseDeskProvider();
      type Outcome =
        | { kind: 'missing' }
        | { kind: 'invalid'; message: string }
        | { kind: 'ok'; job: Awaited<ReturnType<typeof getCourseExport>> };

      const outcome: Outcome = await withTransaction(async (tx): Promise<Outcome> => {
        await fenceOwnerWrite(tx, ownerId);
        const existing = await getCourseExport(tx, ownerId, jobId);
        if (!existing || existing.courseId !== id) return { kind: 'missing' };

        switch (action) {
          case 'attach-render': {
            const renderJobId = readString(body.renderJobId, 200);
            if (!renderJobId) return { kind: 'invalid', message: '缺少 renderJobId' };
            const job = await attachExportRenderJob(tx, ownerId, jobId, renderJobId);
            return { kind: 'ok', job };
          }
          case 'progress': {
            const progress = typeof body.progress === 'number' ? body.progress : Number.NaN;
            if (!Number.isFinite(progress) || progress < 0 || progress > 1) {
              return { kind: 'invalid', message: 'progress 必须是 0–1 的数字' };
            }
            await updateExportProgress(tx, ownerId, jobId, progress);
            return { kind: 'ok', job: await getCourseExport(tx, ownerId, jobId) };
          }
          case 'complete': {
            const videoFileName = readString(body.videoFileName, 200);
            if (!videoFileName) return { kind: 'invalid', message: '缺少 videoFileName' };
            const job = await completeExportJob(tx, ownerId, jobId, videoFileName);
            return { kind: 'ok', job };
          }
          case 'fail': {
            const message = readString(body.message, 500) ?? '出片失败';
            const job = await failExportJob(tx, ownerId, jobId, message);
            return { kind: 'ok', job };
          }
          case 'cancel': {
            const job = await cancelExportJob(tx, ownerId, jobId);
            return { kind: 'ok', job };
          }
          default:
            return { kind: 'invalid', message: `未知 action：${action}` };
        }
      });

      if (outcome.kind === 'missing') {
        return courseDeskJsonError(404, 'NOT_FOUND', '出片任务不存在', responseHeaders);
      }
      if (outcome.kind === 'invalid') {
        return courseDeskJsonError(400, 'INVALID_REQUEST', outcome.message, responseHeaders);
      }
      return ownerJson({ job: outcome.job }, 200, responseHeaders);
    } catch (error) {
      const claimed = ownerWriteErrorResponse(error, responseHeaders);
      if (claimed) return claimed;
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(
        `[CourseDesk] Failed to update export [owner=${ownerId}, job=${jobId}]:`,
        error,
      );
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '更新出片任务失败', responseHeaders);
    }
  });
}
