/**
 * POST /api/courses/[id]/chapter-docs/[key]/render — 章节 Markdown 渲染成 docx/pdf。
 *
 * 产物直接落 `.course-docs/<courseId>/`，因此「文档」对话框里立刻能看到。
 */
import type { NextRequest } from 'next/server';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { ownerJson } from '@/lib/server/agent-runtime/route-response';
import {
  ChapterDocModelError,
  groupItemsIntoChapters,
  normalizeChapterKey,
  renderMarkdownToCourseDocs,
  stripLeadingTitle,
} from '@/lib/server/course-desk/chapter-docs';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import {
  getChapterDoc,
  getCourseDeskProvider,
  getCourseDetail,
} from '@/lib/server/course-desk/store';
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
      const doc = await getChapterDoc(pool, ownerId, id, normalizeChapterKey(key));
      if (!doc?.markdown.trim()) {
        return courseDeskJsonError(400, 'INVALID_REQUEST', '这一章还没有内容，先写或生成初稿');
      }
      const rendered = await renderMarkdownToCourseDocs({
        courseId: id,
        fileNameBase: `${detail.course.title} ${chapter.groupLabel} 培训手册`,
        markdown: stripLeadingTitle(doc.markdown),
        meta: {
          title: `${chapter.groupLabel} 培训手册`,
          subtitle: detail.course.title,
          footer: `${detail.course.title} · 学员用书`,
        },
      });
      return ownerJson({ ...rendered }, 200, responseHeaders);
    } catch (error) {
      if (error instanceof ChapterDocModelError) {
        return courseDeskJsonError(502, 'DOC_FAILED', error.message, responseHeaders);
      }
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(`[CourseDesk] Failed to render chapter doc [owner=${ownerId}]:`, error);
      return courseDeskJsonError(502, 'DOC_FAILED', '渲染失败，稍后重试', responseHeaders);
    }
  });
}
