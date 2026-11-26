/**
 * POST /api/courses/[id]/exports/claim — 认领一条排队任务。
 *
 * 浏览器 worker 每次只认领一条、处理完再认领。认领放在独立路由而不是
 * `[jobId]` 的 PATCH 上，是因为 worker 并不知道下一条是谁；`SKIP LOCKED`
 * 保证两个标签页不会抢同一条。
 */
import type { NextRequest } from 'next/server';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { fenceOwnerWrite, ownerWriteErrorResponse } from '@/lib/persistence/owner-merges';
import { ownerJson } from '@/lib/server/agent-runtime/route-response';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import { claimCourseExport, getCourseDeskProvider } from '@/lib/server/course-desk/store';
import { withRequestOwner } from '@/lib/server/identity/with-owner';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  return withRequestOwner(req, async (principal, responseHeaders) => {
    const { ownerId } = principal;
    const { id } = await params;
    try {
      const { withTransaction } = await getCourseDeskProvider();
      const job = await withTransaction(async (tx) => {
        await fenceOwnerWrite(tx, ownerId);
        return claimCourseExport(tx, ownerId, id);
      });
      return ownerJson({ job }, 200, responseHeaders);
    } catch (error) {
      const claimed = ownerWriteErrorResponse(error, responseHeaders);
      if (claimed) return claimed;
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(`[CourseDesk] Failed to claim export [owner=${ownerId}, course=${id}]:`, error);
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '认领出片任务失败', responseHeaders);
    }
  });
}
