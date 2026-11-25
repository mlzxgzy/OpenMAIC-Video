/**
 * PATCH /api/courses/[id]/items/[itemId] — 改条目标题 / 意图 / 分组 / 类型。
 * DELETE /api/courses/[id]/items/[itemId] — 移除条目（内容库里的 stage 保留）。
 *
 * 改 `brief` 故意不重算 `brief_hash`：指纹是产出时冻结的意图，改完需求后已挂
 * 内容的条目随即显示 `stale`，提示"产出没跟上需求"，但不会自动重做任何内容。
 */
import type { NextRequest } from 'next/server';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { parseItemPatch } from '@/lib/course-desk/validation';
import { fenceOwnerWrite, ownerWriteErrorResponse } from '@/lib/persistence/owner-merges';
import { ownerJson } from '@/lib/server/agent-runtime/route-response';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import {
  deleteCourseItem,
  getCourseDeskProvider,
  getCourseItemView,
  updateCourseItem,
} from '@/lib/server/course-desk/store';
import { withRequestOwner } from '@/lib/server/identity/with-owner';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string; itemId: string }> };

export async function PATCH(req: NextRequest, { params }: Params) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return courseDeskJsonError(400, 'INVALID_REQUEST', '请求体必须是 JSON');
  }
  const parsed = parseItemPatch(body);
  if (!parsed.ok) return courseDeskJsonError(400, 'INVALID_REQUEST', parsed.message);

  return withRequestOwner(req, async ({ ownerId }, responseHeaders) => {
    const { id, itemId } = await params;
    try {
      const { withTransaction } = await getCourseDeskProvider();
      const item = await withTransaction(async (tx) => {
        await fenceOwnerWrite(tx, ownerId);
        await updateCourseItem(tx, ownerId, id, itemId, parsed.value);
        return getCourseItemView(tx, ownerId, id, itemId);
      });
      if (!item) return courseDeskJsonError(404, 'NOT_FOUND', '条目不存在', responseHeaders);
      return ownerJson({ item }, 200, responseHeaders);
    } catch (error) {
      const claimed = ownerWriteErrorResponse(error, responseHeaders);
      if (claimed) return claimed;
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(
        `[CourseDesk] Failed to update item [owner=${ownerId}, item=${itemId}]:`,
        error,
      );
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '更新条目失败', responseHeaders);
    }
  });
}

export async function DELETE(req: NextRequest, { params }: Params) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  return withRequestOwner(req, async ({ ownerId }, responseHeaders) => {
    const { id, itemId } = await params;
    try {
      const { withTransaction } = await getCourseDeskProvider();
      const deleted = await withTransaction(async (tx) => {
        await fenceOwnerWrite(tx, ownerId);
        return deleteCourseItem(tx, ownerId, id, itemId);
      });
      if (!deleted) return courseDeskJsonError(404, 'NOT_FOUND', '条目不存在', responseHeaders);
      return ownerJson({ ok: true }, 200, responseHeaders);
    } catch (error) {
      const claimed = ownerWriteErrorResponse(error, responseHeaders);
      if (claimed) return claimed;
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(
        `[CourseDesk] Failed to delete item [owner=${ownerId}, item=${itemId}]:`,
        error,
      );
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '删除条目失败', responseHeaders);
    }
  });
}
