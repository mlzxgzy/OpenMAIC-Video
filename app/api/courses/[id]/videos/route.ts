/**
 * GET  /api/courses/[id]/videos — 课程已登记的成片列表（磁盘 + 条目映射）。
 * POST /api/courses/[id]/videos — 上传一段成片（裸二进制流，不走 multipart）。
 *
 * 上传用 query 传元数据：`?fileName=xxx.mp4&itemId=item-...&durationSeconds=540`。
 * 浏览器端用 XHR 发 `File`（能拿到进度），服务端直接 `req.body` 流式落盘，
 * 不把整段视频读进内存。带 `itemId` 时落盘后立即登记到条目。
 */
import type { NextRequest } from 'next/server';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { fenceOwnerWrite, ownerWriteErrorResponse } from '@/lib/persistence/owner-merges';
import { ownerJson } from '@/lib/server/agent-runtime/route-response';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import {
  assertCourseOwned,
  getCourseDetail,
  getCourseDeskProvider,
  listVideoContentItems,
  registerCourseVideo,
} from '@/lib/server/course-desk/store';
import {
  COURSE_MEDIA_MAX_BYTES,
  CourseMediaTooLargeError,
  isValidCourseMediaId,
  listCourseVideos,
  sanitizeVideoFileName,
  saveCourseVideoStream,
} from '@/lib/server/course-media';
import { withRequestOwner } from '@/lib/server/identity/with-owner';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string }> };

function readDuration(raw: string | null): number | null {
  if (raw === null || raw.trim() === '') return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value);
}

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
      const [files, byAsset] = await Promise.all([
        listCourseVideos(id),
        listVideoContentItems(pool, ownerId, id),
      ]);
      return ownerJson(
        {
          videos: files.map((file) => ({
            ...file,
            itemId: byAsset.get(`videos/${file.fileName}`) ?? null,
          })),
        },
        200,
        responseHeaders,
      );
    } catch (error) {
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(`[CourseDesk] Failed to list videos [owner=${ownerId}, course=${id}]:`, error);
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '视频列表加载失败', responseHeaders);
    }
  });
}

export async function POST(req: NextRequest, { params }: Params) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  const url = new URL(req.url);
  const rawFileName = url.searchParams.get('fileName') ?? '';
  if (/[\\/]/.test(rawFileName) || rawFileName.includes('..')) {
    return courseDeskJsonError(400, 'INVALID_REQUEST', '文件名不合法（不能带路径）');
  }
  const fileName = sanitizeVideoFileName(rawFileName);
  if (!fileName) {
    return courseDeskJsonError(400, 'INVALID_REQUEST', '文件名不合法（只支持 mp4/webm/mov/m4v）');
  }
  const itemId = url.searchParams.get('itemId')?.trim() || null;
  const durationSeconds = readDuration(url.searchParams.get('durationSeconds'));
  const declaredLength = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(declaredLength) && declaredLength > COURSE_MEDIA_MAX_BYTES) {
    return courseDeskJsonError(413, 'INVALID_REQUEST', '视频超过单文件 2GB 上限');
  }

  return withRequestOwner(req, async (principal, responseHeaders) => {
    const { ownerId } = principal;
    const { id } = await params;
    if (!isValidCourseMediaId(id)) {
      return courseDeskJsonError(404, 'NOT_FOUND', '课程不存在', responseHeaders);
    }
    try {
      const { pool, withTransaction } = await getCourseDeskProvider();
      await assertCourseOwned(pool, ownerId, id);

      let saved: { fileName: string; bytes: number };
      try {
        saved = await saveCourseVideoStream(id, fileName, req.body);
      } catch (error) {
        if (error instanceof CourseMediaTooLargeError) {
          return courseDeskJsonError(
            413,
            'INVALID_REQUEST',
            '视频超过单文件 2GB 上限',
            responseHeaders,
          );
        }
        throw error;
      }

      if (!itemId) {
        return ownerJson({ video: saved }, 201, responseHeaders);
      }

      const item = await withTransaction(async (tx) => {
        await fenceOwnerWrite(tx, ownerId);
        return registerCourseVideo(tx, ownerId, id, itemId, {
          fileName: saved.fileName,
          durationSeconds,
        });
      });
      const detail = await getCourseDetail(pool, ownerId, id);
      return ownerJson(
        {
          video: saved,
          item,
          items: detail?.items ?? [],
          stats: detail?.stats ?? null,
        },
        201,
        responseHeaders,
      );
    } catch (error) {
      const claimed = ownerWriteErrorResponse(error, responseHeaders);
      if (claimed) return claimed;
      const known = mapCourseDeskError(error, responseHeaders);
      if (known) return known;
      console.error(`[CourseDesk] Failed to upload video [owner=${ownerId}, course=${id}]:`, error);
      return courseDeskJsonError(500, 'INTERNAL_ERROR', '视频上传失败', responseHeaders);
    }
  });
}
