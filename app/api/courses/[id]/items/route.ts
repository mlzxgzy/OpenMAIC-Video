/**
 * POST /api/courses/[id]/items — 往课程追加条目。
 * Body: { items: NewItem[] }，NewItem = { title, kind?, brief?, groupLabel?,
 * stageId?, durationSeconds? }。
 *
 * 带 `stageId` 的条目会先校验 stage 属于当前 owner，再把内容库里的 stage 指针
 * 挂到条目上（同一 stage 只建一条 `course_desk_content`）。
 */
import type { NextRequest } from 'next/server';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { parseNewItems } from '@/lib/course-desk/validation';
import { fenceOwnerWrite, ownerWriteErrorResponse } from '@/lib/persistence/owner-merges';
import { ownerJson } from '@/lib/server/agent-runtime/route-response';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import { addCourseItems, getCourseDeskProvider } from '@/lib/server/course-desk/store';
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
  const parsed = parseNewItems(body);
  if (!parsed.ok) return courseDeskJsonError(400, 'INVALID_REQUEST', parsed.message);

  return withRequestOwner(req, async ({ ownerId }, responseHeaders) => {
    const { id } = await params;
    try {
      const { withTransaction } = await getCourseDeskProvider();
      const items = await withTransaction(async (tx) => {
        await fenceOwnerWrite(tx, ownerId);
        return addCourseItems(tx, ownerId, id, parsed.value);
      });
      return ownerJson({ items }, 201, responseHeaders);
    } catch (error) {
      const claimed = ownerWriteErrorResponse(error, responseHeaders);
      if (claimed) return claimed;
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(`[CourseDesk] Failed to add items [owner=${ownerId}, course=${id}]:`, error);
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '添加条目失败', responseHeaders);
    }
  });
}
