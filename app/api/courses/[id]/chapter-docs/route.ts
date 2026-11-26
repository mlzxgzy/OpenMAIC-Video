/**
 * GET /api/courses/[id]/chapter-docs — 章节文档索引。
 *
 * 章节来自条目上的 `groupLabel`；这里只回元信息（条目数、是否已有 Markdown、
 * 更新时间），正文由 `[key]` 路由单独取。
 */
import type { NextRequest } from 'next/server';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { ownerJson } from '@/lib/server/agent-runtime/route-response';
import { groupItemsIntoChapters } from '@/lib/server/course-desk/chapter-docs';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import {
  getCourseDeskProvider,
  getCourseDetail,
  listChapterDocs,
} from '@/lib/server/course-desk/store';
import { isValidCourseMediaId } from '@/lib/server/course-media';
import { withRequestOwner } from '@/lib/server/identity/with-owner';
import type { CourseDeskChapterView } from '@/lib/course-desk/types';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Params) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  return withRequestOwner(req, async ({ ownerId }, responseHeaders) => {
    const { id } = await params;
    if (!isValidCourseMediaId(id)) {
      return courseDeskJsonError(404, 'NOT_FOUND', '课程不存在', responseHeaders);
    }
    try {
      const { pool } = await getCourseDeskProvider();
      const detail = await getCourseDetail(pool, ownerId, id);
      if (!detail) return courseDeskJsonError(404, 'NOT_FOUND', '课程不存在', responseHeaders);
      const docs = await listChapterDocs(pool, ownerId, id);
      const docByKey = new Map(docs.map((doc) => [doc.chapterKey, doc]));
      const chapters: CourseDeskChapterView[] = groupItemsIntoChapters(detail.items).map(
        (chapter) => {
          const doc = docByKey.get(chapter.chapterKey);
          return {
            chapterKey: chapter.chapterKey,
            groupLabel: chapter.groupLabel,
            itemCount: chapter.items.length,
            hasDoc: Boolean(doc && doc.markdown.trim()),
            updatedAt: doc?.updatedAt ?? null,
          };
        },
      );
      return ownerJson({ chapters }, 200, responseHeaders);
    } catch (error) {
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(`[CourseDesk] Failed to list chapter docs [owner=${ownerId}]:`, error);
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '章节文档加载失败', responseHeaders);
    }
  });
}
