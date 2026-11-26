/**
 * POST /api/courses/[id]/chapter-docs/render-book — 全课成书。
 *
 * 按条目顺序把各章已保存的 Markdown 拼成一本，渲染 docx/pdf；缺稿的章跳过并
 * 在响应里报出来，方便补齐。
 */
import type { NextRequest } from 'next/server';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { ownerJson } from '@/lib/server/agent-runtime/route-response';
import {
  ChapterDocModelError,
  groupItemsIntoChapters,
  mergeChapterMarkdown,
  normalizeChapterKey,
  renderMarkdownToCourseDocs,
} from '@/lib/server/course-desk/chapter-docs';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import {
  getCourseDeskProvider,
  getCourseDetail,
  listChapterDocs,
} from '@/lib/server/course-desk/store';
import { isValidCourseMediaId } from '@/lib/server/course-media';
import { withRequestOwner } from '@/lib/server/identity/with-owner';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Params) {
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
      const docByKey = new Map(
        docs.map((doc) => [normalizeChapterKey(doc.chapterKey), doc.markdown]),
      );
      const chapters = groupItemsIntoChapters(detail.items).map((chapter) => ({
        groupLabel: chapter.groupLabel,
        markdown: docByKey.get(normalizeChapterKey(chapter.chapterKey)) ?? '',
      }));
      const missing = chapters.filter((c) => !c.markdown.trim()).map((c) => c.groupLabel);
      const markdown = mergeChapterMarkdown(detail.course.title, chapters);
      if (!markdown.trim() || markdown.trim() === `# ${detail.course.title}`) {
        return courseDeskJsonError(400, 'INVALID_REQUEST', '还没有任何章节内容可以合并');
      }
      const rendered = await renderMarkdownToCourseDocs({
        courseId: id,
        fileNameBase: `${detail.course.title} 培训手册（全课）`,
        markdown,
        meta: {
          title: `${detail.course.title} 培训手册`,
          subtitle: '全课合订本',
          footer: 'OpenMAIC 课程台 · 学员用书',
        },
      });
      return ownerJson({ ...rendered, chapters: chapters.length, missing }, 200, responseHeaders);
    } catch (error) {
      if (error instanceof ChapterDocModelError) {
        return courseDeskJsonError(502, 'DOC_FAILED', error.message, responseHeaders);
      }
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(`[CourseDesk] Failed to render full book [owner=${ownerId}]:`, error);
      return courseDeskJsonError(502, 'DOC_FAILED', '合并渲染失败，稍后重试', responseHeaders);
    }
  });
}
