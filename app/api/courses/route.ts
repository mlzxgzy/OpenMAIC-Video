/**
 * GET /api/courses — 课程列表（含每门课的进度聚合）。
 * POST /api/courses — 新建课程。Body: { title, goal? }
 *
 * 与其它 owner 作用域路由一致：没有 DATABASE_URL 一律 404，body 在解析 owner
 * 之前校验，写事务里先 `fenceOwnerWrite` 再落库。
 */
import type { NextRequest } from 'next/server';

import type { Queryable } from '@openmaic/storage/document/pg';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { parseCourseCreate } from '@/lib/course-desk/validation';
import { fenceOwnerWrite, ownerWriteErrorResponse } from '@/lib/persistence/owner-merges';
import { ownerJson } from '@/lib/server/agent-runtime/route-response';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import { pumpCourseProduction } from '@/lib/server/course-desk/production';
import {
  createCourse,
  getCourseDeskProvider,
  listCourseSummaries,
} from '@/lib/server/course-desk/store';
import { withRequestOwner } from '@/lib/server/identity/with-owner';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  return withRequestOwner(req, async (principal, responseHeaders) => {
    const { ownerId } = principal;
    try {
      const { pool } = await getCourseDeskProvider();
      const courses = await listCourseSummaries(pool as unknown as Queryable, ownerId);
      // 列表轮询也推一下队列，这样停在列表页时下一批也能自动起跑。
      await pumpCourseProduction({ ownerId, principal, request: req }).catch((error) => {
        console.error(`[CourseDesk] Production pump from list failed [owner=${ownerId}]:`, error);
      });
      return ownerJson({ courses }, 200, responseHeaders);
    } catch (error) {
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(`[CourseDesk] Failed to list courses [owner=${ownerId}]:`, error);
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '读取课程列表失败', responseHeaders);
    }
  });
}

export async function POST(req: NextRequest) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return courseDeskJsonError(400, 'INVALID_REQUEST', '请求体必须是 JSON');
  }
  const parsed = parseCourseCreate(body);
  if (!parsed.ok) return courseDeskJsonError(400, 'INVALID_REQUEST', parsed.message);

  return withRequestOwner(req, async ({ ownerId }, responseHeaders) => {
    try {
      const { withTransaction } = await getCourseDeskProvider();
      const course = await withTransaction(async (tx) => {
        await fenceOwnerWrite(tx, ownerId);
        return createCourse(tx, ownerId, parsed.value);
      });
      return ownerJson({ course }, 201, responseHeaders);
    } catch (error) {
      const claimed = ownerWriteErrorResponse(error, responseHeaders);
      if (claimed) return claimed;
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(`[CourseDesk] Failed to create course [owner=${ownerId}]:`, error);
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '创建课程失败', responseHeaders);
    }
  });
}
