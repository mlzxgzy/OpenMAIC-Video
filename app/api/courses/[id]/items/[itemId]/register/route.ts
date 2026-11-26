/**
 * POST /api/courses/[id]/items/[itemId]/register — 把已上传的成片挂到条目上。
 * Body: `{ fileName: string, durationSeconds?: number }`。
 *
 * 上传（`POST /api/courses/[id]/videos`）和登记分开：一段片子可以先落盘，人工看
 * 过再决定挂给哪个条目；批量导入时也可以先登记全部文件、再逐条认领。
 */
import type { NextRequest } from 'next/server';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { fenceOwnerWrite, ownerWriteErrorResponse } from '@/lib/persistence/owner-merges';
import { ownerJson } from '@/lib/server/agent-runtime/route-response';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import {
  getCourseDetail,
  getCourseDeskProvider,
  registerCourseVideo,
} from '@/lib/server/course-desk/store';
import { sanitizeVideoFileName, statCourseVideo } from '@/lib/server/course-media';
import { withRequestOwner } from '@/lib/server/identity/with-owner';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string; itemId: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return courseDeskJsonError(400, 'INVALID_REQUEST', '请求体必须是 JSON');
  }
  const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  const rawFileName = record?.fileName;
  if (typeof rawFileName !== 'string') {
    return courseDeskJsonError(400, 'INVALID_REQUEST', '缺少文件名');
  }
  const fileName = sanitizeVideoFileName(rawFileName);
  if (!fileName || fileName !== rawFileName) {
    return courseDeskJsonError(400, 'INVALID_REQUEST', '文件名不合法');
  }
  const rawDuration = record?.durationSeconds;
  const durationSeconds =
    typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration > 0
      ? Math.round(rawDuration)
      : null;

  return withRequestOwner(req, async ({ ownerId }, responseHeaders) => {
    const { id, itemId } = await params;
    try {
      const { pool, withTransaction } = await getCourseDeskProvider();

      const file = await statCourseVideo(id, fileName);
      if (!file) {
        return courseDeskJsonError(404, 'NOT_FOUND', '视频文件不存在，请先上传', responseHeaders);
      }

      const item = await withTransaction(async (tx) => {
        await fenceOwnerWrite(tx, ownerId);
        return registerCourseVideo(tx, ownerId, id, itemId, { fileName, durationSeconds });
      });
      const detail = await getCourseDetail(pool, ownerId, id);
      return ownerJson(
        { item, items: detail?.items ?? [], stats: detail?.stats ?? null },
        200,
        responseHeaders,
      );
    } catch (error) {
      const claimed = ownerWriteErrorResponse(error, responseHeaders);
      if (claimed) return claimed;
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(
        `[CourseDesk] Failed to register video [owner=${ownerId}, item=${itemId}]:`,
        error,
      );
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '登记成片失败', responseHeaders);
    }
  });
}
