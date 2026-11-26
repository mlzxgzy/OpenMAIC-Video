/**
 * /api/courses/[id]/exports — 批量出片队列。
 *
 * GET 列出本课程的出片任务；POST 把「已就绪、还没有成片」的讲解条目排队。
 * 真正构建 ZIP、提交渲染、下载 MP4 都在浏览器里做（`export-worker` 客户端
 * hook）：服务端只拥有队列，因为离屏 DOM 快照与本地资产只有浏览器有。
 */
import type { NextRequest } from 'next/server';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { fenceOwnerWrite, ownerWriteErrorResponse } from '@/lib/persistence/owner-merges';
import { ownerJson } from '@/lib/server/agent-runtime/route-response';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import {
  enqueueCourseExports,
  getCourseDeskProvider,
  getCourseDetail,
  listCourseExports,
} from '@/lib/server/course-desk/store';
import { withRequestOwner } from '@/lib/server/identity/with-owner';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Params) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  return withRequestOwner(req, async (principal, responseHeaders) => {
    const { ownerId } = principal;
    const { id } = await params;
    try {
      const { pool } = await getCourseDeskProvider();
      const jobs = await listCourseExports(pool, ownerId, id);
      return ownerJson({ jobs }, 200, responseHeaders);
    } catch (error) {
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(`[CourseDesk] Failed to list exports [owner=${ownerId}, course=${id}]:`, error);
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '读取出片队列失败', responseHeaders);
    }
  });
}

export async function POST(req: NextRequest, { params }: Params) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  return withRequestOwner(req, async (principal, responseHeaders) => {
    const { ownerId } = principal;
    const { id } = await params;
    try {
      const { pool, withTransaction } = await getCourseDeskProvider();
      const created = await withTransaction(async (tx) => {
        await fenceOwnerWrite(tx, ownerId);
        const detail = await getCourseDetail(tx, ownerId, id);
        if (!detail) return null;
        // 只排「有课件、需求没改过、还没有成片」的讲解条目：
        //  - status === 'ready' 表示 brief 与产出时的指纹一致；
        //  - stageId 非空才构建得出 ZIP；
        //  - videoFileName 已有成片的条目不再重出（重出直接删了再排）。
        const candidates = detail.items
          .filter(
            (item) =>
              item.kind === 'explain' &&
              item.status === 'ready' &&
              item.stageId !== null &&
              item.videoFileName === null,
          )
          .map((item) => ({ itemId: item.id, stageId: item.stageId as string, title: item.title }));
        return enqueueCourseExports(tx, ownerId, id, candidates);
      });

      if (created === null) {
        return courseDeskJsonError(404, 'NOT_FOUND', '课程不存在', responseHeaders);
      }
      const jobs = await listCourseExports(pool, ownerId, id);
      return ownerJson({ added: created.length, jobs }, 200, responseHeaders);
    } catch (error) {
      const claimed = ownerWriteErrorResponse(error, responseHeaders);
      if (claimed) return claimed;
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(
        `[CourseDesk] Failed to enqueue exports [owner=${ownerId}, course=${id}]:`,
        error,
      );
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '排队出片失败', responseHeaders);
    }
  });
}
