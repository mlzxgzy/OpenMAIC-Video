/**
 * 课程大纲导入文件的解析（`docs/gs2026/import/moduleN.json`）。
 *
 * 只做形状归一化与基本校验；落库仍然走 `POST /api/courses/[id]/items`，
 * 所以这里产出的就是该接口的 item 字段。导入文件里的 `chapter` 映射为
 * `groupLabel`；`kind` 只接受 `lab`/`explain`，不认识的按 explain 处理并记一条提示。
 *
 * 解析器不抛异常：讲师拿到的是「第几行、什么问题、跳过了几条」，而不是一个 500。
 */
import type { CourseDeskItemKind } from './types';
import { GROUP_MAX, MAX_ITEMS_PER_REQUEST, TEXT_MAX, TITLE_MAX } from './validation';

/** 导入文件一次最多接受的条目数；落库时按 MAX_ITEMS_PER_REQUEST 分批。 */
export const IMPORT_MAX_ITEMS = 500;
export const IMPORT_CHUNK_SIZE = MAX_ITEMS_PER_REQUEST;

export interface ImportPreviewItem {
  title: string;
  brief: string | null;
  kind: CourseDeskItemKind;
  groupLabel: string | null;
}

export interface ImportParseOk {
  ok: true;
  items: ImportPreviewItem[];
  /** 因为缺字段、重名或超长被跳过的条数。 */
  skipped: number;
  /** 逐条可读的提示，例如「第 12 行没有 title，已跳过」。 */
  notes: string[];
}

export interface ImportParseFailed {
  ok: false;
  message: string;
}

export type ImportParseResult = ImportParseOk | ImportParseFailed;

/** 用于跨文件/跨课程比对标题：去首尾空白、折叠内部空白、忽略大小写。 */
export function normalizeImportTitle(title: string): string {
  return title.trim().replace(/\s+/gu, ' ').toLowerCase();
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readChapter(record: Record<string, unknown>): string {
  if (typeof record.groupLabel === 'string' && record.groupLabel.trim()) {
    return record.groupLabel.trim();
  }
  if (typeof record.chapter === 'string') return record.chapter.trim();
  return '';
}

/**
 * 解析一份导入文件。接受两种顶层形状：`{ items: [...] }` 或裸数组。
 */
export function parseImportText(text: string): ImportParseResult {
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return { ok: false, message: '不是合法的 JSON 文件' };
  }

  const rawItems = Array.isArray(payload) ? payload : asRecord(payload)?.items;
  if (!Array.isArray(rawItems)) {
    return { ok: false, message: '文件里没有 items 数组（或直接给数组）' };
  }
  if (rawItems.length === 0) {
    return { ok: false, message: 'items 是空的，没有可导入的条目' };
  }
  if (rawItems.length > IMPORT_MAX_ITEMS) {
    return { ok: false, message: `一次最多导入 ${IMPORT_MAX_ITEMS} 条` };
  }

  const items: ImportPreviewItem[] = [];
  const notes: string[] = [];
  const seen = new Set<string>();
  let skipped = 0;

  rawItems.forEach((entry, index) => {
    const position = index + 1;
    const record = asRecord(entry);
    if (!record) {
      notes.push(`第 ${position} 项不是对象，已跳过`);
      skipped += 1;
      return;
    }

    const title = typeof record.title === 'string' ? record.title.trim() : '';
    if (!title) {
      notes.push(`第 ${position} 项没有 title，已跳过`);
      skipped += 1;
      return;
    }
    if (title.length > TITLE_MAX) {
      notes.push(`第 ${position} 项 title 超过 ${TITLE_MAX} 字，已跳过`);
      skipped += 1;
      return;
    }
    const normalized = normalizeImportTitle(title);
    if (seen.has(normalized)) {
      notes.push(`第 ${position} 项与前面的「${title}」重名，已跳过`);
      skipped += 1;
      return;
    }
    seen.add(normalized);

    let kind: CourseDeskItemKind = 'explain';
    if (record.kind === 'lab' || record.kind === 'explain') {
      kind = record.kind;
    } else if (record.kind !== undefined && record.kind !== null) {
      notes.push(`第 ${position} 项 kind=${JSON.stringify(record.kind)} 不认识，按 explain 处理`);
    }

    const chapter = readChapter(record);
    if (chapter.length > GROUP_MAX) {
      notes.push(`第 ${position} 项章节名超过 ${GROUP_MAX} 字，已截断`);
    }

    const brief = typeof record.brief === 'string' ? record.brief.trim() : '';
    if (brief.length > TEXT_MAX) {
      notes.push(`第 ${position} 项 brief 超过 ${TEXT_MAX} 字，已截断`);
    }

    items.push({
      title,
      kind,
      brief: brief ? brief.slice(0, TEXT_MAX) : null,
      groupLabel: chapter ? chapter.slice(0, GROUP_MAX) : null,
    });
  });

  if (items.length === 0) {
    return { ok: false, message: '没有可导入的条目（全部被跳过）' };
  }

  return { ok: true, items, skipped, notes };
}

/** 去掉与课程已有条目重名的部分；返回新增项与因此跳过的条数。 */
export function filterExistingTitles(
  items: ImportPreviewItem[],
  existingTitles: string[],
): { items: ImportPreviewItem[]; skipped: number } {
  const known = new Set(existingTitles.map(normalizeImportTitle));
  const fresh: ImportPreviewItem[] = [];
  let skipped = 0;
  for (const item of items) {
    if (known.has(normalizeImportTitle(item.title))) {
      skipped += 1;
      continue;
    }
    fresh.push(item);
  }
  return { items: fresh, skipped };
}
