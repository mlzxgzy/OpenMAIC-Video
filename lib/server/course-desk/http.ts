/**
 * 课程台路由的错误封装。与 curriculum 家族一致，用 `{ error: { code, message } }`
 * 封套（见 `lib/server/curriculum/http.ts`），前端只读 `payload.error.message`。
 */
import { NextResponse } from 'next/server';

import {
  CourseDeskNotFoundError,
  CourseDeskReorderMismatchError,
  CourseDeskUnknownStageError,
} from './store';

export function courseDeskJsonError(
  status: number,
  code: string,
  message: string,
  headers?: Headers,
): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status, headers });
}

/** 把 store 的类型化失败映射成路由响应；不认识的错误返回 null 交给调用方。 */
export function mapCourseDeskError(error: unknown, headers: Headers): NextResponse | null {
  if (error instanceof CourseDeskNotFoundError) {
    return courseDeskJsonError(404, 'NOT_FOUND', error.message, headers);
  }
  if (error instanceof CourseDeskUnknownStageError) {
    return courseDeskJsonError(400, 'INVALID_REQUEST', error.message, headers);
  }
  if (error instanceof CourseDeskReorderMismatchError) {
    return courseDeskJsonError(400, 'INVALID_REQUEST', error.message, headers);
  }
  return null;
}
