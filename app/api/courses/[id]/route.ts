/**
 * GET /api/courses/[id] — 课程详情（条目视图 + 进度）。
 * PATCH /api/courses/[id] — 改标题 / 目标。
 * DELETE /api/courses/[id] — 删课；只删课程台实体，不删内容库里的 stage。
 */
import type { NextRequest } from 'next/server';

import type { Queryable } from '@openmaic/storage/document/pg';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { parseCoursePatch } from '@/lib/course-desk/validation';
import { fenceOwnerWrite, ownerWriteErrorResponse } from '@/lib/persistence/owner-merges';
import { ownerJson } from '@/lib/server/agent-runtime/route-response';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import { pumpCourseProduction } from '@/lib/server/course-desk/production';
import { removeCourseMediaDir } from '@/lib/server/course-media';
import {
  deleteCourse,
  getCourseDeskProvider,
  getCourseDetail,
  updateCourse,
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
      const detail = await getCourseDetail(pool as unknown as Queryable, ownerId, id);
      if (!detail) return courseDeskJsonError(404, 'NOT_FOUND', '课程不存在', responseHeaders);
      // 页面轮询顺带推一下队列：M1 不做常驻 worker，关掉页面就暂停推进。
      if (detail.items.some((item) => item.status === 'queued')) {
        const pump = await pumpCourseProduction({ ownerId, principal, request: req, courseId: id });
        if (pump.dispatched > 0) {
          const refreshed = await getCourseDetail(pool as unknown as Queryable, ownerId, id);
          return ownerJson(refreshed ?? detail, 200, responseHeaders);
        }
      }
      return ownerJson(detail, 200, responseHeaders);
    } catch (error) {
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(`[CourseDesk] Failed to load course [owner=${ownerId}, id=${id}]:`, error);
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '读取课程失败', responseHeaders);
    }
  });
}

export async function PATCH(req: NextRequest, { params }: Params) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return courseDeskJsonError(400, 'INVALID_REQUEST', '请求体必须是 JSON');
  }
  const parsed = parseCoursePatch(body);
  if (!parsed.ok) return courseDeskJsonError(400, 'INVALID_REQUEST', parsed.message);

  return withRequestOwner(req, async ({ ownerId }, responseHeaders) => {
    const { id } = await params;
    try {
      const { withTransaction } = await getCourseDeskProvider();
      const course = await withTransaction(async (tx) => {
        await fenceOwnerWrite(tx, ownerId);
        return updateCourse(tx, ownerId, id, parsed.value);
      });
      return ownerJson({ course }, 200, responseHeaders);
    } catch (error) {
      const claimed = ownerWriteErrorResponse(error, responseHeaders);
      if (claimed) return claimed;
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(`[CourseDesk] Failed to update course [owner=${ownerId}, id=${id}]:`, error);
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '更新课程失败', responseHeaders);
    }
  });
}

export async function DELETE(req: NextRequest, { params }: Params) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  return withRequestOwner(req, async ({ ownerId }, responseHeaders) => {
    const { id } = await params;
    try {
      const { withTransaction } = await getCourseDeskProvider();
      const deleted = await withTransaction(async (tx) => {
        await fenceOwnerWrite(tx, ownerId);
        return deleteCourse(tx, ownerId, id);
      });
      if (!deleted) return courseDeskJsonError(404, 'NOT_FOUND', '课程不存在', responseHeaders);
      await removeCourseMediaDir(id);
      return ownerJson({ ok: true }, 200, responseHeaders);
    } catch (error) {
      const claimed = ownerWriteErrorResponse(error, responseHeaders);
      if (claimed) return claimed;
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(`[CourseDesk] Failed to delete course [owner=${ownerId}, id=${id}]:`, error);
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '删除课程失败', responseHeaders);
    }
  });
}
