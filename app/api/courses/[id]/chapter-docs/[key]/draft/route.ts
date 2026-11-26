/**
 * POST /api/courses/[id]/chapter-docs/[key]/draft — 让模型从本章条目起草 Markdown。
 *
 * 只回草稿，不落库；用户在编辑器里改完再保存，避免模型抖动画坏已写好的稿子。
 */
import type { NextRequest } from 'next/server';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { ownerJson } from '@/lib/server/agent-runtime/route-response';
import {
  ChapterDocModelError,
  ChapterDocModelMissingError,
  draftChapterMarkdown,
  groupItemsIntoChapters,
  normalizeChapterKey,
} from '@/lib/server/course-desk/chapter-docs';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import { getCourseDeskProvider, getCourseDetail } from '@/lib/server/course-desk/store';
import { isValidCourseMediaId } from '@/lib/server/course-media';
import { withRequestOwner } from '@/lib/server/identity/with-owner';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string; key: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  return withRequestOwner(req, async ({ ownerId }, responseHeaders) => {
    const { id, key } = await params;
    if (!isValidCourseMediaId(id)) {
      return courseDeskJsonError(404, 'NOT_FOUND', '课程不存在', responseHeaders);
    }
    try {
      const { pool } = await getCourseDeskProvider();
      const detail = await getCourseDetail(pool, ownerId, id);
      if (!detail) return courseDeskJsonError(404, 'NOT_FOUND', '课程不存在', responseHeaders);
      const chapter = groupItemsIntoChapters(detail.items).find(
        (c) => c.chapterKey === normalizeChapterKey(key),
      );
      if (!chapter) return courseDeskJsonError(404, 'NOT_FOUND', '章节不存在', responseHeaders);
      const markdown = await draftChapterMarkdown({
        ownerId,
        course: detail.course,
        chapter,
        signal: req.signal,
      });
      return ownerJson({ markdown }, 200, responseHeaders);
    } catch (error) {
      if (error instanceof ChapterDocModelMissingError) {
        return courseDeskJsonError(400, 'MISSING_MODEL', error.message, responseHeaders);
      }
      if (error instanceof ChapterDocModelError) {
        return courseDeskJsonError(502, 'DOC_FAILED', error.message, responseHeaders);
      }
      if (req.signal.aborted) return new Response(null, { status: 499 });
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(`[CourseDesk] Failed to draft chapter doc [owner=${ownerId}]:`, error);
      return courseDeskJsonError(502, 'DOC_FAILED', '起草失败，稍后重试', responseHeaders);
    }
  });
}
