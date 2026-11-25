/**
 * POST /api/courses/[id]/plan — 确认大纲并排产。
 * Body: { items?: NewItem[], start?: boolean }。
 *
 * 这是整条产线唯一的人工闸：确认一次，讲解条目全部入队，之后由页面轮询推进。
 * 可重复调用：已存在的标题不会重复加（按规范化标题去重），只补新条目。
 */
import type { NextRequest } from 'next/server';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { normalizeOutlineTitle } from '@/lib/course-desk/outline';
import { parsePlanRequest } from '@/lib/course-desk/validation';
import { fenceOwnerWrite, ownerWriteErrorResponse } from '@/lib/persistence/owner-merges';
import { ownerJson } from '@/lib/server/agent-runtime/route-response';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import { pumpCourseProduction } from '@/lib/server/course-desk/production';
import {
  addCourseItems,
  enqueueCourseProduction,
  getCourseDeskProvider,
  getCourseDetail,
  setCourseOutlineConfirmed,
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
  const parsed = parsePlanRequest(body);
  if (!parsed.ok) return courseDeskJsonError(400, 'INVALID_REQUEST', parsed.message);

  return withRequestOwner(req, async (principal, responseHeaders) => {
    const { ownerId } = principal;
    const { id } = await params;
    try {
      const { pool, withTransaction } = await getCourseDeskProvider();
      const outcome = await withTransaction(async (tx) => {
        await fenceOwnerWrite(tx, ownerId);
        const detail = await getCourseDetail(tx, ownerId, id);
        if (!detail) return { added: 0, queued: 0, missing: true } as const;

        let added = 0;
        if (parsed.value.items) {
          const existing = new Set(detail.items.map((item) => normalizeOutlineTitle(item.title)));
          const fresh = parsed.value.items.filter(
            (item) => !existing.has(normalizeOutlineTitle(item.title)),
          );
          if (fresh.length > 0) {
            await addCourseItems(tx, ownerId, id, fresh);
            added = fresh.length;
          }
        }
        await setCourseOutlineConfirmed(tx, ownerId, id);
        const queued = parsed.value.start ? await enqueueCourseProduction(tx, ownerId, id) : 0;
        return { added, queued, missing: false } as const;
      });

      if (outcome.missing) {
        return courseDeskJsonError(404, 'NOT_FOUND', '课程不存在', responseHeaders);
      }

      const pump = parsed.value.start
        ? await pumpCourseProduction({
            ownerId,
            principal,
            request: req,
            courseId: id,
          })
        : null;

      const detail = await getCourseDetail(pool, ownerId, id);
      return ownerJson(
        {
          course: detail?.course ?? null,
          items: detail?.items ?? [],
          stats: detail?.stats ?? null,
          added: outcome.added,
          queued: outcome.queued,
          dispatched: pump?.dispatched ?? 0,
          pumpError: pump?.error ?? null,
        },
        200,
        responseHeaders,
      );
    } catch (error) {
      const claimed = ownerWriteErrorResponse(error, responseHeaders);
      if (claimed) return claimed;
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(`[CourseDesk] Failed to plan course [owner=${ownerId}, course=${id}]:`, error);
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '排产失败', responseHeaders);
    }
  });
}
