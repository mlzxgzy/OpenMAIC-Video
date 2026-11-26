/**
 * GET /api/courses/[id]/videos/[fileName] — 播放已登记的成片。
 *
 * 和课堂媒体一样走 Range：`<video>` 先取 moov 再按需 seek，不能整段读进内存。
 * 身份校验用课程归属（owner），文件落在该课程自己的目录里。
 */
import { promises as fs, createReadStream, type ReadStream } from 'fs';
import { NextRequest, NextResponse } from 'next/server';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { getCourseDeskProvider, assertCourseOwned } from '@/lib/server/course-desk/store';
import { resolveCourseVideoRealPath, videoMimeType } from '@/lib/server/course-media';
import { parseRangeHeader } from '@/lib/server/http-range';
import { withRequestOwner } from '@/lib/server/identity/with-owner';

export const runtime = 'nodejs';

const SUCCESS_CACHE_HEADERS = {
  'Cache-Control': 'private, max-age=300, must-revalidate',
} as const;
const ERROR_CACHE_HEADERS = { 'Cache-Control': 'private, no-store' } as const;

function toWebStream(stream: ReadStream): ReadableStream {
  return new ReadableStream({
    start(controller) {
      stream.on('data', (chunk: Buffer | string) => controller.enqueue(chunk));
      stream.on('end', () => controller.close());
      stream.on('error', (err) => controller.error(err));
    },
    cancel() {
      stream.destroy();
    },
  });
}

function notFound() {
  return NextResponse.json({ error: 'Not found' }, { status: 404, headers: ERROR_CACHE_HEADERS });
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; fileName: string }> },
) {
  if (!isServerPersistenceConfigured()) return notFound();

  return withRequestOwner(req, async ({ ownerId }) => {
    const { id, fileName } = await params;

    try {
      const { pool } = await getCourseDeskProvider();
      await assertCourseOwned(pool, ownerId, id);
    } catch {
      // 别人的课程、不存在的课程，一律当作没有这个文件。
      return notFound();
    }

    const realPath = await resolveCourseVideoRealPath(id, fileName);
    if (!realPath) return notFound();

    try {
      const stat = await fs.stat(realPath);
      if (!stat.isFile()) return notFound();
      const contentType = videoMimeType(realPath);

      const range = parseRangeHeader(req.headers.get('range'), stat.size);
      if (range.kind === 'unsatisfiable') {
        return new NextResponse(null, {
          status: 416,
          headers: { ...ERROR_CACHE_HEADERS, 'Content-Range': `bytes */${stat.size}` },
        });
      }

      if (range.kind === 'range') {
        return new NextResponse(toWebStream(createReadStream(realPath, range)), {
          status: 206,
          headers: {
            ...SUCCESS_CACHE_HEADERS,
            'Content-Type': contentType,
            'Content-Length': String(range.end - range.start + 1),
            'Content-Range': `bytes ${range.start}-${range.end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
          },
        });
      }

      return new NextResponse(toWebStream(createReadStream(realPath)), {
        status: 200,
        headers: {
          ...SUCCESS_CACHE_HEADERS,
          'Content-Type': contentType,
          'Content-Length': String(stat.size),
          'Accept-Ranges': 'bytes',
        },
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return notFound();
      console.error(`[CourseDesk] Failed to stream video [course=${id}, file=${fileName}]:`, error);
      return NextResponse.json(
        { error: 'Internal error' },
        { status: 500, headers: ERROR_CACHE_HEADERS },
      );
    }
  });
}
