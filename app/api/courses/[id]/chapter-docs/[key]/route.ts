/**
 * GET /api/courses/[id]/chapter-docs/[key] — 一章的 Markdown 源与章节信息。
 * PUT 同一路径 — 保存 Markdown（编辑器每次保存覆盖）。
 */
import type { NextRequest } from 'next/server';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { ownerJson } from '@/lib/server/agent-runtime/route-response';
import { groupItemsIntoChapters, normalizeChapterKey } from '@/lib/server/course-desk/chapter-docs';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import { CourseDeskNotFoundError } from '@/lib/server/course-desk/store';
import {
  getChapterDoc,
  getCourseDeskProvider,
  getCourseDetail,
  saveChapterDoc,
} from '@/lib/server/course-desk/store';
import { isValidCourseMediaId } from '@/lib/server/course-media';
import { withRequestOwner } from '@/lib/server/identity/with-owner';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string; key: string }> };

const MAX_MARKDOWN_CHARS = 400_000;

async function loadChapter(ownerId: string, courseId: string, key: string) {
  const { pool } = await getCourseDeskProvider();
  const detail = await getCourseDetail(pool, ownerId, courseId);
  if (!detail) throw new CourseDeskNotFoundError('课程不存在');
  const chapter = groupItemsIntoChapters(detail.items).find(
    (c) => c.chapterKey === normalizeChapterKey(key),
  );
  return { pool, chapter };
}

export async function GET(req: NextRequest, { params }: Params) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  return withRequestOwner(req, async ({ ownerId }, responseHeaders) => {
    const { id, key } = await params;
    if (!isValidCourseMediaId(id)) {
      return courseDeskJsonError(404, 'NOT_FOUND', '课程不存在', responseHeaders);
    }
    try {
      const { pool, chapter } = await loadChapter(ownerId, id, key);
      if (!chapter) return courseDeskJsonError(404, 'NOT_FOUND', '章节不存在', responseHeaders);
      const doc = await getChapterDoc(pool, ownerId, id, normalizeChapterKey(key));
      return ownerJson(
        {
          chapter: {
            chapterKey: chapter.chapterKey,
            groupLabel: chapter.groupLabel,
            itemCount: chapter.items.length,
          },
          doc: doc ? { markdown: doc.markdown, updatedAt: doc.updatedAt } : null,
        },
        200,
        responseHeaders,
      );
    } catch (error) {
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(`[CourseDesk] Failed to load chapter doc [owner=${ownerId}]:`, error);
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '章节文档加载失败', responseHeaders);
    }
  });
}

export async function PUT(req: NextRequest, { params }: Params) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  const body = (await req.json().catch(() => null)) as { markdown?: unknown } | null;
  if (!body || typeof body.markdown !== 'string') {
    return courseDeskJsonError(400, 'INVALID_REQUEST', '缺少 markdown 字段');
  }
  if (body.markdown.length > MAX_MARKDOWN_CHARS) {
    return courseDeskJsonError(400, 'INVALID_REQUEST', 'Markdown 太长（上限 40 万字）');
  }

  return withRequestOwner(req, async ({ ownerId }, responseHeaders) => {
    const { id, key } = await params;
    if (!isValidCourseMediaId(id)) {
      return courseDeskJsonError(404, 'NOT_FOUND', '课程不存在', responseHeaders);
    }
    try {
      const { chapter } = await loadChapter(ownerId, id, key);
      if (!chapter) return courseDeskJsonError(404, 'NOT_FOUND', '章节不存在', responseHeaders);
      const { withTransaction } = await getCourseDeskProvider();
      const doc = await withTransaction((tx) =>
        saveChapterDoc(tx as never, ownerId, id, {
          chapterKey: normalizeChapterKey(key),
          groupLabel: chapter.groupLabel,
          markdown: body.markdown as string,
        }),
      );
      return ownerJson(
        { doc: { markdown: doc.markdown, updatedAt: doc.updatedAt } },
        200,
        responseHeaders,
      );
    } catch (error) {
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(`[CourseDesk] Failed to save chapter doc [owner=${ownerId}]:`, error);
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '章节保存失败', responseHeaders);
    }
  });
}
