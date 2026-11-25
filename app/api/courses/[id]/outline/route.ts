/**
 * POST /api/courses/[id]/outline — 让模型起草课程大纲。
 * Body: { count?: 1..30, instruction?: string }，都可以省略。
 *
 * 只回结构化条目，不写库：用户在对话框里改完，再调 /plan 一次落库并排产。
 */
import type { NextRequest } from 'next/server';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { parseOutlineRequest } from '@/lib/course-desk/validation';
import { listOwnerMaterials } from '@/lib/persistence/owner-materials';
import { ownerJson } from '@/lib/server/agent-runtime/route-response';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import {
  CourseOutlineDraftError,
  CourseOutlineModelMissingError,
  draftCourseOutline,
} from '@/lib/server/course-desk/outline';
import { getCourseDeskProvider, getCourseDetail } from '@/lib/server/course-desk/store';
import { withRequestOwner } from '@/lib/server/identity/with-owner';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  let body: unknown;
  try {
    const text = await req.text();
    body = text.trim() ? JSON.parse(text) : undefined;
  } catch {
    return courseDeskJsonError(400, 'INVALID_REQUEST', '请求体必须是 JSON');
  }
  const parsed = parseOutlineRequest(body);
  if (!parsed.ok) return courseDeskJsonError(400, 'INVALID_REQUEST', parsed.message);

  return withRequestOwner(req, async (principal, responseHeaders) => {
    const { ownerId } = principal;
    const { id } = await params;
    try {
      const { pool } = await getCourseDeskProvider();
      const detail = await getCourseDetail(pool, ownerId, id);
      if (!detail) return courseDeskJsonError(404, 'NOT_FOUND', '课程不存在', responseHeaders);
      if (!detail.course.goal?.trim()) {
        // 没有目标时模型会照着标题编一套泛泛的课，先让用户把目标写清楚。
        return courseDeskJsonError(
          400,
          'MISSING_GOAL',
          '先写课程目标，再让 AI 起草大纲',
          responseHeaders,
        );
      }

      const materials = await listOwnerMaterials(pool, ownerId);
      const attached = new Set(detail.course.materialIds);
      const materialNames = materials
        .filter((material) => attached.has(material.id))
        .map((material) => material.originalName)
        .filter((name): name is string => typeof name === 'string' && name.trim().length > 0);

      const items = await draftCourseOutline({
        ownerId,
        course: { title: detail.course.title, goal: detail.course.goal },
        materialNames,
        instruction: parsed.value.instruction,
        count: parsed.value.count,
        signal: req.signal,
      });
      return ownerJson({ items }, 200, responseHeaders);
    } catch (error) {
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      if (error instanceof CourseOutlineModelMissingError) {
        return courseDeskJsonError(400, 'MISSING_MODEL', error.message, responseHeaders);
      }
      if (error instanceof CourseOutlineDraftError) {
        return courseDeskJsonError(
          502,
          'OUTLINE_FAILED',
          `模型没有给出可用的大纲：${error.message}`,
          responseHeaders,
        );
      }
      if (req.signal.aborted) {
        return courseDeskJsonError(499, 'ABORTED', '请求已取消', responseHeaders);
      }
      console.error(
        `[CourseDesk] Failed to draft outline [owner=${ownerId}, course=${id}]:`,
        error,
      );
      return courseDeskJsonError(502, 'OUTLINE_FAILED', '起草大纲失败', responseHeaders);
    }
  });
}
