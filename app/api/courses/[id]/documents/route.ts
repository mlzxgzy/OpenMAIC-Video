/**
 * GET  /api/courses/[id]/documents — 课程交付文档列表（DOCX / PDF / XLSX）。
 * POST /api/courses/[id]/documents — 上传一份文档（裸二进制流，query 传 `fileName`）。
 *
 * 文档统一放在 `.course-docs/<courseId>/`，界面按文件名打开或下载。
 */
import type { NextRequest } from 'next/server';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { ownerJson } from '@/lib/server/agent-runtime/route-response';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import { assertCourseOwned, getCourseDeskProvider } from '@/lib/server/course-desk/store';
import { isValidCourseMediaId } from '@/lib/server/course-media';
import {
  COURSE_DOCS_MAX_BYTES,
  CourseDocsTooLargeError,
  listCourseDocs,
  sanitizeDocFileName,
  saveCourseDocStream,
} from '@/lib/server/course-docs';
import { withRequestOwner } from '@/lib/server/identity/with-owner';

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
      await assertCourseOwned(pool, ownerId, id);
      return ownerJson({ documents: await listCourseDocs(id) }, 200, responseHeaders);
    } catch (error) {
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(
        `[CourseDesk] Failed to list documents [owner=${ownerId}, course=${id}]:`,
        error,
      );
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '文档列表加载失败', responseHeaders);
    }
  });
}

export async function POST(req: NextRequest, { params }: Params) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  const url = new URL(req.url);
  const fileName = sanitizeDocFileName(url.searchParams.get('fileName') ?? '');
  if (!fileName) {
    return courseDeskJsonError(
      400,
      'INVALID_REQUEST',
      '文档名不合法（只支持 DOCX / PDF / XLSX / ZIP）',
    );
  }
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > COURSE_DOCS_MAX_BYTES) {
    return courseDeskJsonError(413, 'DOC_TOO_LARGE', '文档超过单文件上限');
  }

  return withRequestOwner(req, async ({ ownerId }, responseHeaders) => {
    const { id } = await params;
    if (!isValidCourseMediaId(id)) {
      return courseDeskJsonError(404, 'NOT_FOUND', '课程不存在', responseHeaders);
    }
    try {
      const { pool } = await getCourseDeskProvider();
      await assertCourseOwned(pool, ownerId, id);
      if (!req.body) return courseDeskJsonError(400, 'INVALID_REQUEST', '没有收到文档内容');
      const document = await saveCourseDocStream(id, fileName, req.body);
      return ownerJson({ document }, 201, responseHeaders);
    } catch (error) {
      if (error instanceof CourseDocsTooLargeError) {
        return courseDeskJsonError(413, 'DOC_TOO_LARGE', error.message, responseHeaders);
      }
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(
        `[CourseDesk] Failed to save document [owner=${ownerId}, course=${id}]:`,
        error,
      );
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '文档保存失败', responseHeaders);
    }
  });
}
