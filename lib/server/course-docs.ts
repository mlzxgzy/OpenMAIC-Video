/**
 * 课程交付文档（DOCX / PDF / XLSX）在磁盘上的家。
 *
 * 默认落在工作区 `.course-docs/<courseId>/`，可用 `COURSE_DOCS_DIR` 指到 NAS
 * 或交付盘。文件名保留中文，只清掉路径分隔符与控制字符；扩展名白名单。
 *
 * 这里只管文件；界面通过 `/api/courses/<id>/documents` 列出并打开它们。
 */
import { promises as fs } from 'fs';
import path from 'path';

import { isValidCourseMediaId } from '@/lib/server/course-media';

export const COURSE_DOCS_DIR = path.resolve(
  process.env.COURSE_DOCS_DIR?.trim() || path.join(process.cwd(), '.course-docs'),
);

/** 单份文档上限 256MB。 */
export const COURSE_DOCS_MAX_BYTES = 256 * 1024 * 1024;

const DOC_MIME = new Map([
  ['.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['.pdf', 'application/pdf'],
  ['.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['.zip', 'application/zip'],
]);

export class CourseDocsTooLargeError extends Error {
  constructor() {
    super('文档超过单文件上限');
    this.name = 'CourseDocsTooLargeError';
  }
}

export interface CourseDocFile {
  fileName: string;
  sizeBytes: number;
  updatedAt: string;
}

export function courseDocsDir(courseId: string): string {
  if (!isValidCourseMediaId(courseId)) throw new Error('invalid course id');
  return path.join(COURSE_DOCS_DIR, courseId);
}

/** 清洗上传名：去路径、去控制字符、压空白、限长、校验扩展名；不合法返回 null。 */
export function sanitizeDocFileName(raw: string): string | null {
  const base = path
    .basename(raw)
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, '-')
    .replace(/\s+/gu, ' ')
    .trim();
  if (!base) return null;
  const ext = path.extname(base).toLowerCase();
  if (!DOC_MIME.has(ext)) return null;
  const stem = base.slice(0, -ext.length).trim().slice(0, 140);
  if (!stem) return null;
  return `${stem}${ext}`;
}

/** 只接受已经清洗过的名字（禁止 `..`、分隔符、非白名单扩展名）。 */
export function isSafeDocFileName(fileName: string): boolean {
  return (
    fileName.length > 0 &&
    fileName === path.basename(fileName) &&
    !fileName.includes('..') &&
    sanitizeDocFileName(fileName) === fileName
  );
}

export function docMimeType(fileName: string): string {
  return DOC_MIME.get(path.extname(fileName).toLowerCase()) ?? 'application/octet-stream';
}

/** PDF 直接在浏览器里预览，其余按附件下载。 */
export function isInlineDoc(fileName: string): boolean {
  return path.extname(fileName).toLowerCase() === '.pdf';
}

export async function listCourseDocs(courseId: string): Promise<CourseDocFile[]> {
  const dir = courseDocsDir(courseId);
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const files: CourseDocFile[] = [];
  for (const name of names) {
    if (!isSafeDocFileName(name)) continue;
    try {
      const stat = await fs.stat(path.join(dir, name));
      if (!stat.isFile()) continue;
      files.push({
        fileName: name,
        sizeBytes: stat.size,
        updatedAt: stat.mtime.toISOString(),
      });
    } catch {
      // 读取期间被删掉的文件直接跳过。
    }
  }
  files.sort((a, b) => a.fileName.localeCompare(b.fileName, 'zh-Hans-CN'));
  return files;
}

/** 流式落盘：先写临时文件，成功后再改名，避免半截文档被界面读到。 */
export async function saveCourseDocStream(
  courseId: string,
  fileName: string,
  body: ReadableStream<Uint8Array>,
): Promise<CourseDocFile> {
  const dir = courseDocsDir(courseId);
  await fs.mkdir(dir, { recursive: true });
  const target = path.join(dir, fileName);
  const temp = `${target}.part`;
  const handle = await fs.open(temp, 'w');
  let size = 0;
  try {
    const reader = body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      size += value.byteLength;
      if (size > COURSE_DOCS_MAX_BYTES) {
        throw new CourseDocsTooLargeError();
      }
      await handle.write(value);
    }
  } catch (error) {
    await handle.close().catch(() => undefined);
    await fs.rm(temp, { force: true }).catch(() => undefined);
    throw error;
  }
  await handle.close();
  await fs.rename(temp, target);
  const stat = await fs.stat(target);
  return { fileName, sizeBytes: stat.size, updatedAt: stat.mtime.toISOString() };
}

export async function statCourseDoc(
  courseId: string,
  fileName: string,
): Promise<CourseDocFile | null> {
  if (!isSafeDocFileName(fileName)) return null;
  try {
    const stat = await fs.stat(path.join(courseDocsDir(courseId), fileName));
    if (!stat.isFile()) return null;
    return { fileName, sizeBytes: stat.size, updatedAt: stat.mtime.toISOString() };
  } catch {
    return null;
  }
}

/** 解析真实路径并确认仍在课程文档目录内。 */
export async function resolveCourseDocRealPath(
  courseId: string,
  fileName: string,
): Promise<string | null> {
  if (!isSafeDocFileName(fileName)) return null;
  const dir = courseDocsDir(courseId);
  try {
    const real = await fs.realpath(path.join(dir, fileName));
    const realDir = await fs.realpath(dir);
    return real.startsWith(`${realDir}${path.sep}`) ? real : null;
  } catch {
    return null;
  }
}
