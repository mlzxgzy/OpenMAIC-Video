/**
 * POST /api/courses/[id]/items/[itemId]/redo — 单条重做。
 *
 * 讲解条目：清掉旧 run、重新排队，旧内容保留到新内容写回（M1 只做 explain）。
 * 实操条目要等 M2 接到录制队列。
 */
import type { NextRequest } from 'next/server';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { fenceOwnerWrite, ownerWriteErrorResponse } from '@/lib/persistence/owner-merges';
import { ownerJson } from '@/lib/server/agent-runtime/route-response';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import { pumpCourseProduction } from '@/lib/server/course-desk/production';
import {
  getCourseDeskProvider,
  getCourseDetail,
  getCourseItemView,
  resetItemForRedo,
} from '@/lib/server/course-desk/store';
import { withRequestOwner } from '@/lib/server/identity/with-owner';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string; itemId: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  return withRequestOwner(req, async (principal, responseHeaders) => {
    const { ownerId } = principal;
    const { id, itemId } = await params;
    try {
      const { pool, withTransaction } = await getCourseDeskProvider();
      const outcome = await withTransaction(async (tx) => {
        await fenceOwnerWrite(tx, ownerId);
        const item = await getCourseItemView(tx, ownerId, id, itemId);
        if (!item) return { kind: 'missing' } as const;
        if (item.kind !== 'explain') return { kind: 'unsupported' } as const;
        if (item.status === 'producing') return { kind: 'busy' } as const;
        await resetItemForRedo(tx, ownerId, id, itemId);
        return { kind: 'ok' } as const;
      });

      if (outcome.kind === 'missing') {
        return courseDeskJsonError(404, 'NOT_FOUND', '条目不存在', responseHeaders);
      }
      if (outcome.kind === 'unsupported') {
        return courseDeskJsonError(
          400,
          'INVALID_REQUEST',
          '实操条目要到 M2 才能重录',
          responseHeaders,
        );
      }
      if (outcome.kind === 'busy') {
        return courseDeskJsonError(
          409,
          'INVALID_REQUEST',
          '这条正在产出，等它结束再重做',
          responseHeaders,
        );
      }

      const pump = await pumpCourseProduction({ ownerId, principal, request: req, courseId: id });
      const detail = await getCourseDetail(pool, ownerId, id);
      return ownerJson(
        {
          item: detail?.items.find((item) => item.id === itemId) ?? null,
          items: detail?.items ?? [],
          stats: detail?.stats ?? null,
          dispatched: pump.dispatched,
          pumpError: pump.error,
        },
        200,
        responseHeaders,
      );
    } catch (error) {
      const claimed = ownerWriteErrorResponse(error, responseHeaders);
      if (claimed) return claimed;
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(`[CourseDesk] Failed to redo item [owner=${ownerId}, item=${itemId}]:`, error);
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '重做失败', responseHeaders);
    }
  });
}
