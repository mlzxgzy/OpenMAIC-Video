/**
 * POST /api/courses/[id]/chapter-docs/[key]/ai-edit — 用一句话指令让模型改稿。
 *
 * 请求带当前编辑器里的 Markdown（不一定已保存），回改完的全文；前端替换正文，
 * 用户满意后再点保存。
 */
import type { NextRequest } from 'next/server';

import { isServerPersistenceConfigured } from '@/lib/config/feature-flags';
import { ownerJson } from '@/lib/server/agent-runtime/route-response';
import {
  ChapterDocModelError,
  ChapterDocModelMissingError,
  editChapterMarkdown,
} from '@/lib/server/course-desk/chapter-docs';
import { courseDeskJsonError, mapCourseDeskError } from '@/lib/server/course-desk/http';
import { isValidCourseMediaId } from '@/lib/server/course-media';
import { withRequestOwner } from '@/lib/server/identity/with-owner';

export const runtime = 'nodejs';

type Params = { params: Promise<{ id: string; key: string }> };

const MAX_MARKDOWN_CHARS = 400_000;

export async function POST(req: NextRequest, { params }: Params) {
  if (!isServerPersistenceConfigured()) return new Response('未找到', { status: 404 });

  const body = (await req.json().catch(() => null)) as {
    markdown?: unknown;
    instruction?: unknown;
  } | null;
  const markdown = typeof body?.markdown === 'string' ? body.markdown : '';
  const instruction = typeof body?.instruction === 'string' ? body.instruction.trim() : '';
  if (!markdown.trim()) return courseDeskJsonError(400, 'INVALID_REQUEST', '先写点内容或生成初稿');
  if (!instruction) return courseDeskJsonError(400, 'INVALID_REQUEST', '告诉模型要改什么');
  if (markdown.length > MAX_MARKDOWN_CHARS) {
    return courseDeskJsonError(400, 'INVALID_REQUEST', 'Markdown 太长');
  }

  return withRequestOwner(req, async ({ ownerId }, responseHeaders) => {
    const { id } = await params;
    if (!isValidCourseMediaId(id)) {
      return courseDeskJsonError(404, 'NOT_FOUND', '课程不存在', responseHeaders);
    }
    try {
      const next = await editChapterMarkdown({
        ownerId,
        markdown,
        instruction,
        signal: req.signal,
      });
      return ownerJson({ markdown: next }, 200, responseHeaders);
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
      console.error(`[CourseDesk] Failed to AI-edit chapter doc [owner=${ownerId}]:`, error);
      return courseDeskJsonError(502, 'DOC_FAILED', 'AI 编辑失败，稍后重试', responseHeaders);
    }
  });
}
