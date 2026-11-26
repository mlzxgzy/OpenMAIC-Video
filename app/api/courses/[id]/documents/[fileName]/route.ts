/**
 * GET /api/courses/[id]/documents/[fileName] — 打开或下载一份课程文档。
 *
 * PDF 用 `inline`（浏览器直接预览），DOCX / XLSX / ZIP 用 `attachment`
 * （交给系统的 Office 应用打开）。文件按 owner 校验收，不允许越界。
 */
import { createReadStream } from 'fs';
import { stat } from 'fs/promises';
import type { NextRequest } from 'next/server';
import { Readable } from 'stream';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import { assertCourseOwned, getCourseDeskProvider } from '@/lib/server/course-desk/store';
import { docMimeType, isInlineDoc, resolveCourseDocRealPath } from '@/lib/server/course-docs';
import { isValidCourseMediaId } from '@/lib/server/course-media';
import { withRequestOwner } from '@/lib/server/identity/with-owner';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string; fileName: string }> };

export async function GET(req: NextRequest, { params }: Params) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  return withRequestOwner(req, async ({ ownerId }, responseHeaders) => {
    const { id, fileName: rawName } = await params;
    if (!isValidCourseMediaId(id)) {
      return courseDeskJsonError(404, 'NOT_FOUND', '课程不存在', responseHeaders);
    }
    let fileName: string;
    try {
      fileName = decodeURIComponent(rawName);
    } catch {
      return courseDeskJsonError(400, 'INVALID_REQUEST', '文档名不合法', responseHeaders);
    }
    try {
      const { pool } = await getCourseDeskProvider();
      await assertCourseOwned(pool, ownerId, id);
      const realPath = await resolveCourseDocRealPath(id, fileName);
      if (!realPath) return courseDeskJsonError(404, 'NOT_FOUND', '文档不存在', responseHeaders);
      const info = await stat(realPath);
      const disposition = isInlineDoc(fileName) ? 'inline' : 'attachment';
      const encoded = encodeURIComponent(fileName);
      return new Response(Readable.toWeb(createReadStream(realPath)) as ReadableStream, {
        status: 200,
        headers: {
          ...Object.fromEntries(responseHeaders.entries()),
          'content-type': docMimeType(fileName),
          'content-length': String(info.size),
          'content-disposition': `${disposition}; filename*=UTF-8''${encoded}`,
          'cache-control': 'private, max-age=0, must-revalidate',
        },
      });
    } catch (error) {
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(
        `[CourseDesk] Failed to read document [owner=${ownerId}, course=${id}]:`,
        error,
      );
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '文档读取失败', responseHeaders);
    }
  });
}
