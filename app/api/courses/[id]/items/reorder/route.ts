/**
 * POST /api/courses/[id]/items/reorder — 重排条目。
 * Body: { itemIds: string[] }，必须是该课程全部条目的一个排列。
 */
import type { NextRequest } from 'next/server';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { parseReorder } from '@/lib/course-desk/validation';
import { fenceOwnerWrite, ownerWriteErrorResponse } from '@/lib/persistence/owner-merges';
import { ownerJson } from '@/lib/server/agent-runtime/route-response';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import {
  getCourseDeskProvider,
  getCourseItemsView,
  reorderCourseItems,
} from '@/lib/server/course-desk/store';
import { withRequestOwner } from '@/lib/server/identity/with-owner';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return courseDeskJsonError(400, 'INVALID_REQUEST', '请求体必须是 JSON');
  }
  const parsed = parseReorder(body);
  if (!parsed.ok) return courseDeskJsonError(400, 'INVALID_REQUEST', parsed.message);

  return withRequestOwner(req, async ({ ownerId }, responseHeaders) => {
    const { id } = await params;
    try {
      const { withTransaction } = await getCourseDeskProvider();
      const items = await withTransaction(async (tx) => {
        await fenceOwnerWrite(tx, ownerId);
        await reorderCourseItems(tx, ownerId, id, parsed.value);
        return getCourseItemsView(tx, ownerId, id);
      });
      return ownerJson({ items }, 200, responseHeaders);
    } catch (error) {
      const claimed = ownerWriteErrorResponse(error, responseHeaders);
      if (claimed) return claimed;
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(
        `[CourseDesk] Failed to reorder items [owner=${ownerId}, course=${id}]:`,
        error,
      );
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '重排条目失败', responseHeaders);
    }
  });
}
