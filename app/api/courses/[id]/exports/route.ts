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

/** 入队选项：`{force:true}` 重出已有成片；`{itemIds:[...]}` 只排指定条目。 */
interface EnqueueOptions {
  force: boolean;
  itemIds: Set<string> | null;
}

async function readEnqueueOptions(req: NextRequest): Promise<EnqueueOptions> {
  try {
    const text = await req.text();
    if (!text.trim()) return { force: false, itemIds: null };
    const body = JSON.parse(text) as { force?: unknown; itemIds?: unknown };
    const ids = Array.isArray(body?.itemIds)
      ? body.itemIds.filter(
          (value): value is string => typeof value === 'string' && value.length > 0,
        )
      : [];
    return { force: body?.force === true, itemIds: ids.length > 0 ? new Set(ids) : null };
  } catch {
    return { force: false, itemIds: null };
  }
}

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

  const { force, itemIds } = await readEnqueueOptions(req);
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
        //  - videoFileName 已有成片的条目默认不再重出；`{force:true}` 时允许重出
        //    （例如调整了导出参数要重刷成片，旧成片在新成片成功前保持可用）。
        const candidates = detail.items
          .filter(
            (item) =>
              item.kind === 'explain' &&
              item.status === 'ready' &&
              item.stageId !== null &&
              (force || item.videoFileName === null) &&
              (itemIds === null || itemIds.has(item.id)),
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
