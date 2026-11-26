/**
 * 课程成片在磁盘上的家。
 *
 * 默认落在工作区 `.course-media/<courseId>/videos/`，可用 `COURSE_MEDIA_DIR`
 * 指到 NAS 或交付盘。文件名保留中文，只清掉路径分隔符与控制字符；扩展名白名单。
 *
 * 这里只管文件；「哪段片子挂在哪个条目上」由 `course_desk_content` 记录
 * （`kind='video'`，`asset_id = videos/<文件名>`）。
 */
import { promises as fs } from 'fs';
import path from 'path';

export const COURSE_MEDIA_DIR = path.resolve(
  process.env.COURSE_MEDIA_DIR?.trim() || path.join(process.cwd(), '.course-media'),
);

/** 单段成片上限 2GB。 */
export const COURSE_MEDIA_MAX_BYTES = 2 * 1024 * 1024 * 1024;

const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.m4v']);
const COURSE_ID_PATTERN = /^course-[A-Za-z0-9_-]{4,}$/;

export class CourseMediaTooLargeError extends Error {
  constructor() {
    super('视频超过单文件上限');
    this.name = 'CourseMediaTooLargeError';
  }
}

export function isValidCourseMediaId(courseId: string): boolean {
  return COURSE_ID_PATTERN.test(courseId);
}

export function courseMediaDir(courseId: string): string {
  if (!isValidCourseMediaId(courseId)) throw new Error('invalid course id');
  return path.join(COURSE_MEDIA_DIR, courseId, 'videos');
}

/** 清洗上传名：去路径、去控制字符、压空白、限长、校验扩展名；不合法返回 null。 */
export function sanitizeVideoFileName(raw: string): string | null {
  const base = path
    .basename(raw)
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, '-')
    .replace(/\s+/gu, ' ')
    .trim();
  if (!base) return null;
  const ext = path.extname(base).toLowerCase();
  if (!VIDEO_EXTENSIONS.has(ext)) return null;
  const stem = base.slice(0, -ext.length).trim().slice(0, 120);
  if (!stem) return null;
  return `${stem}${ext}`;
}

/** 只接受已经清洗过的名字（禁止 `..`、分隔符、非白名单扩展名）。 */
export function isSafeVideoFileName(fileName: string): boolean {
  return (
    fileName.length > 0 &&
    fileName === path.basename(fileName) &&
    !fileName.includes('..') &&
    sanitizeVideoFileName(fileName) === fileName
  );
}

export function videoMimeType(fileName: string): string {
  switch (path.extname(fileName).toLowerCase()) {
    case '.mp4':
    case '.m4v':
      return 'video/mp4';
    case '.webm':
      return 'video/webm';
    case '.mov':
      return 'video/quicktime';
    default:
      return 'application/octet-stream';
  }
}

export interface CourseVideoFile {
  fileName: string;
  sizeBytes: number;
  updatedAt: string;
}

export async function listCourseVideos(courseId: string): Promise<CourseVideoFile[]> {
  const dir = courseMediaDir(courseId);
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const files: CourseVideoFile[] = [];
  for (const name of names) {
    if (!isSafeVideoFileName(name)) continue;
    try {
      const stat = await fs.stat(path.join(dir, name));
      if (!stat.isFile()) continue;
      files.push({
        fileName: name,
        sizeBytes: stat.size,
        updatedAt: stat.mtime.toISOString(),
      });
    } catch {
      // 生成中/被删掉的文件直接跳过，别让列表整体失败。
    }
  }
  return files.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

async function uniqueVideoName(dir: string, fileName: string): Promise<string> {
  const ext = path.extname(fileName);
  const stem = fileName.slice(0, -ext.length);
  let candidate = fileName;
  for (let index = 2; index < 1000; index += 1) {
    try {
      await fs.access(path.join(dir, candidate));
      candidate = `${stem}-${index}${ext}`;
    } catch {
      return candidate;
    }
  }
  throw new Error('同名视频太多');
}

/**
 * 把请求体流式写到课程目录，返回实际文件名与字节数。
 *
 * 用 `wx` 打开先占位，超限或出错时删掉半截文件；绝不把整段视频读进内存。
 */
export async function saveCourseVideoStream(
  courseId: string,
  fileName: string,
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number = COURSE_MEDIA_MAX_BYTES,
): Promise<{ fileName: string; bytes: number }> {
  if (!body) throw new Error('empty body');
  const safeName = sanitizeVideoFileName(fileName);
  if (!safeName) throw new Error('invalid file name');

  const dir = courseMediaDir(courseId);
  await fs.mkdir(dir, { recursive: true });
  const targetName = await uniqueVideoName(dir, safeName);
  const targetPath = path.join(dir, targetName);
  const handle = await fs.open(targetPath, 'wx');
  let bytes = 0;
  let failed = false;
  try {
    const reader = body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new CourseMediaTooLargeError();
      await handle.write(value);
    }
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    await handle.close().catch(() => undefined);
    if (failed || bytes === 0) await fs.unlink(targetPath).catch(() => undefined);
  }
  return { fileName: targetName, bytes };
}

export async function statCourseVideo(
  courseId: string,
  fileName: string,
): Promise<{ path: string; size: number; updatedAt: string } | null> {
  if (!isSafeVideoFileName(fileName)) return null;
  const filePath = path.join(courseMediaDir(courseId), fileName);
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile()) return null;
    return { path: filePath, size: stat.size, updatedAt: stat.mtime.toISOString() };
  } catch {
    return null;
  }
}

/** 真实路径必须落在课程目录内（防符号链接逃逸）。 */
export async function resolveCourseVideoRealPath(
  courseId: string,
  fileName: string,
): Promise<string | null> {
  if (!isSafeVideoFileName(fileName)) return null;
  const dir = courseMediaDir(courseId);
  try {
    const real = await fs.realpath(path.join(dir, fileName));
    const realDir = await fs.realpath(dir);
    return real.startsWith(realDir + path.sep) ? real : null;
  } catch {
    return null;
  }
}

/** 删课时尽力清掉该课程的成片目录；失败不影响删课结果。 */
export async function removeCourseMediaDir(courseId: string): Promise<void> {
  if (!isValidCourseMediaId(courseId)) return;
  try {
    await fs.rm(path.join(COURSE_MEDIA_DIR, courseId), { recursive: true, force: true });
  } catch {
    // 文件留着只是占盘，删课本身已经提交，不因为清理失败把请求判成 500。
  }
}
