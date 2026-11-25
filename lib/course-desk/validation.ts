/**
 * 课程台请求体的解析。解析在 owner 解析之前完成（与 `/api/stages` 一致）：
 * 畸形请求体不该为一次不会成功的请求铸出匿名身份。
 *
 * 返回 `ParseResult` 而不是抛异常，路由层只负责把 `message` 变成一个 400。
 */
import { COURSE_DESK_ITEM_KINDS, type CourseDeskItemKind } from './types';

export type ParseResult<T> = { ok: true; value: T } | { ok: false; message: string };

const TITLE_MAX = 200;
const TEXT_MAX = 2000;
const GROUP_MAX = 80;
const MAX_ITEMS_PER_REQUEST = 100;

function fail(message: string): ParseResult<never> {
  return { ok: false, message };
}

function asRecord(body: unknown): Record<string, unknown> | null {
  return typeof body === 'object' && body !== null && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : null;
}

function readText(
  record: Record<string, unknown>,
  key: string,
  max: number,
): string | null | undefined | ParseResult<never> {
  if (!(key in record)) return undefined;
  const value = record[key];
  if (value === null) return null;
  if (typeof value !== 'string') return fail(`${key} 必须是字符串或 null`);
  const trimmed = value.trim();
  if (trimmed.length > max) return fail(`${key} 超出 ${max} 字符上限`);
  return trimmed;
}

function readKind(value: unknown): CourseDeskItemKind | ParseResult<never> {
  if (typeof value !== 'string' || !COURSE_DESK_ITEM_KINDS.includes(value as CourseDeskItemKind)) {
    return fail(`kind 必须是 ${COURSE_DESK_ITEM_KINDS.join(' 或 ')}`);
  }
  return value as CourseDeskItemKind;
}

function readDuration(value: unknown): number | null | undefined | ParseResult<never> {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    return fail('durationSeconds 必须是非负整数或 null');
  }
  return value;
}

export interface ParsedCourseCreate {
  title: string;
  goal: string | null;
}

export function parseCourseCreate(body: unknown): ParseResult<ParsedCourseCreate> {
  const record = asRecord(body);
  if (!record) return fail('请求体必须是 JSON 对象');
  const title = readText(record, 'title', TITLE_MAX);
  if (typeof title !== 'string' || title.length === 0) {
    return fail('title 是必填的非空字符串');
  }
  const goal = readText(record, 'goal', TEXT_MAX);
  if (goal && typeof goal === 'object') return goal;
  return { ok: true, value: { title, goal: typeof goal === 'string' ? goal : null } };
}

export interface ParsedCoursePatch {
  title?: string;
  goal?: string | null;
}

export function parseCoursePatch(body: unknown): ParseResult<ParsedCoursePatch> {
  const record = asRecord(body);
  if (!record) return fail('请求体必须是 JSON 对象');
  const value: ParsedCoursePatch = {};
  if ('title' in record) {
    const title = readText(record, 'title', TITLE_MAX);
    if (typeof title !== 'string' || title.length === 0) return fail('title 不能为空');
    value.title = title;
  }
  if ('goal' in record) {
    const goal = readText(record, 'goal', TEXT_MAX);
    if (goal && typeof goal === 'object') return goal;
    value.goal = typeof goal === 'string' ? goal : null;
  }
  if (Object.keys(value).length === 0) return fail('没有可更新的字段');
  return { ok: true, value };
}

export interface ParsedNewItem {
  title: string;
  kind: CourseDeskItemKind;
  brief: string | null;
  groupLabel: string | null;
  stageId: string | null;
  durationSeconds: number | null;
}

function parseNewItem(record: Record<string, unknown>): ParseResult<ParsedNewItem> {
  const title = readText(record, 'title', TITLE_MAX);
  if (typeof title !== 'string' || title.length === 0) {
    return fail('条目 title 是必填的非空字符串');
  }
  const kind = readKind(record.kind ?? 'explain');
  if (typeof kind === 'object') return kind;
  const brief = readText(record, 'brief', TEXT_MAX);
  if (brief && typeof brief === 'object') return brief;
  const groupLabel = readText(record, 'groupLabel', GROUP_MAX);
  if (groupLabel && typeof groupLabel === 'object') return groupLabel;
  const stageId = readText(record, 'stageId', TITLE_MAX);
  if (stageId && typeof stageId === 'object') return stageId;
  const durationSeconds = readDuration(record.durationSeconds);
  if (durationSeconds && typeof durationSeconds === 'object') return durationSeconds;
  return {
    ok: true,
    value: {
      title,
      kind,
      brief: typeof brief === 'string' && brief.length > 0 ? brief : null,
      groupLabel: typeof groupLabel === 'string' && groupLabel.length > 0 ? groupLabel : null,
      stageId: typeof stageId === 'string' && stageId.length > 0 ? stageId : null,
      durationSeconds: typeof durationSeconds === 'number' ? durationSeconds : null,
    },
  };
}

export function parseNewItems(body: unknown): ParseResult<ParsedNewItem[]> {
  const record = asRecord(body);
  const raw = record?.items;
  if (!Array.isArray(raw) || raw.length === 0) return fail('items 必须是非空数组');
  if (raw.length > MAX_ITEMS_PER_REQUEST) {
    return fail(`一次最多添加 ${MAX_ITEMS_PER_REQUEST} 条`);
  }
  const items: ParsedNewItem[] = [];
  for (const [index, entry] of raw.entries()) {
    const entryRecord = asRecord(entry);
    if (!entryRecord) return fail(`items[${index}] 必须是对象`);
    const parsed = parseNewItem(entryRecord);
    if (!parsed.ok) return fail(`items[${index}]：${parsed.message}`);
    items.push(parsed.value);
  }
  return { ok: true, value: items };
}

export interface ParsedItemPatch {
  title?: string;
  brief?: string | null;
  groupLabel?: string | null;
  kind?: CourseDeskItemKind;
}

export function parseItemPatch(body: unknown): ParseResult<ParsedItemPatch> {
  const record = asRecord(body);
  if (!record) return fail('请求体必须是 JSON 对象');
  const value: ParsedItemPatch = {};
  if ('title' in record) {
    const title = readText(record, 'title', TITLE_MAX);
    if (typeof title !== 'string' || title.length === 0) return fail('title 不能为空');
    value.title = title;
  }
  if ('brief' in record) {
    const brief = readText(record, 'brief', TEXT_MAX);
    if (brief && typeof brief === 'object') return brief;
    value.brief = typeof brief === 'string' && brief.length > 0 ? brief : null;
  }
  if ('groupLabel' in record) {
    const groupLabel = readText(record, 'groupLabel', GROUP_MAX);
    if (groupLabel && typeof groupLabel === 'object') return groupLabel;
    value.groupLabel = typeof groupLabel === 'string' && groupLabel.length > 0 ? groupLabel : null;
  }
  if ('kind' in record) {
    const kind = readKind(record.kind);
    if (typeof kind === 'object') return kind;
    value.kind = kind;
  }
  if (Object.keys(value).length === 0) return fail('没有可更新的字段');
  return { ok: true, value };
}

export function parseReorder(body: unknown): ParseResult<string[]> {
  const record = asRecord(body);
  const raw = record?.itemIds;
  if (!Array.isArray(raw) || raw.length === 0) return fail('itemIds 必须是非空数组');
  const seen = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== 'string' || entry.length === 0) return fail('itemIds 必须是非空字符串');
    if (seen.has(entry)) return fail('itemIds 不能重复');
    seen.add(entry);
  }
  return { ok: true, value: raw as string[] };
}
