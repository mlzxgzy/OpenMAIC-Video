/**
 * 课程台请求体的解析。解析在 owner 解析之前完成（与 `/api/stages` 一致）：
 * 畸形请求体不该为一次不会成功的请求铸出匿名身份。
 *
 * 返回 `ParseResult` 而不是抛异常，路由层只负责把 `message` 变成一个 400。
 */
import {
  COURSE_DESK_ITEM_KINDS,
  COURSE_DESK_VOICE_SPEED_MAX,
  COURSE_DESK_VOICE_SPEED_MIN,
  type CourseDeskItemKind,
  type CourseDeskVoice,
} from './types';

export type ParseResult<T> = { ok: true; value: T } | { ok: false; message: string };

export const TITLE_MAX = 200;
export const TEXT_MAX = 2000;
export const GROUP_MAX = 80;
export const MAX_ITEMS_PER_REQUEST = 100;
const MATERIALS_MAX = 20;
const OUTLINE_COUNT_MAX = 30;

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

/** 素材 id 列表：去重、非空字符串、最多 `MATERIALS_MAX` 个。 */
function readMaterialIds(value: unknown): string[] | ParseResult<never> {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) return fail('materialIds 必须是数组');
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== 'string' || entry.trim().length === 0) {
      return fail('materialIds 必须是非空字符串');
    }
    const id = entry.trim();
    if (!seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  if (ids.length > MATERIALS_MAX) return fail(`materialIds 最多 ${MATERIALS_MAX} 个`);
  return ids;
}

const VOICE_ID_MAX = 120;
const PROVIDER_ID_MAX = 64;
const PROVIDER_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/i;

/**
 * 课程音色：`{ providerId, voiceId, speed }`，null/缺省表示用 provider 默认。
 * 只校验形状，不在这里查 provider 目录——目录在服务端运行时才知道。
 */
function readVoice(value: unknown): CourseDeskVoice | null | ParseResult<never> {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)) {
    return fail('narrationVoice 必须是 { providerId, voiceId, speed } 或 null');
  }
  const record = value as Record<string, unknown>;
  const providerId = record.providerId;
  const voiceId = record.voiceId;
  const speed = record.speed;
  if (
    typeof providerId !== 'string' ||
    !PROVIDER_ID_PATTERN.test(providerId) ||
    providerId.length > PROVIDER_ID_MAX
  ) {
    return fail('narrationVoice.providerId 不合法');
  }
  if (typeof voiceId !== 'string' || !voiceId.trim() || voiceId.length > VOICE_ID_MAX) {
    return fail('narrationVoice.voiceId 不合法');
  }
  if (
    speed !== undefined &&
    (typeof speed !== 'number' ||
      !Number.isFinite(speed) ||
      speed < COURSE_DESK_VOICE_SPEED_MIN ||
      speed > COURSE_DESK_VOICE_SPEED_MAX)
  ) {
    return fail(
      `narrationVoice.speed 必须在 ${COURSE_DESK_VOICE_SPEED_MIN} 到 ${COURSE_DESK_VOICE_SPEED_MAX} 之间`,
    );
  }
  return {
    providerId,
    voiceId: voiceId.trim(),
    speed: (speed as number | undefined) ?? 1,
  };
}

export interface ParsedCourseCreate {
  title: string;
  goal: string | null;
  materialIds: string[];
  narrationVoice: CourseDeskVoice | null;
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
  const materialIds = readMaterialIds(record.materialIds);
  if (!Array.isArray(materialIds)) return materialIds;
  const narrationVoice = readVoice(record.narrationVoice);
  if (narrationVoice && !('providerId' in narrationVoice)) return narrationVoice;
  return {
    ok: true,
    value: {
      title,
      goal: typeof goal === 'string' ? goal : null,
      materialIds,
      narrationVoice,
    },
  };
}

export interface ParsedCoursePatch {
  title?: string;
  goal?: string | null;
  materialIds?: string[];
  narrationVoice?: CourseDeskVoice | null;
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
  if ('materialIds' in record) {
    const materialIds = readMaterialIds(record.materialIds);
    if (!Array.isArray(materialIds)) return materialIds;
    value.materialIds = materialIds;
  }
  if ('narrationVoice' in record) {
    const narrationVoice = readVoice(record.narrationVoice);
    if (narrationVoice && !('providerId' in narrationVoice)) return narrationVoice;
    value.narrationVoice = narrationVoice;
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

export interface ParsedOutlineRequest {
  count: number;
  instruction: string | null;
}

/** `POST /api/courses/[id]/outline`：没有 body 时用默认条数。 */
export function parseOutlineRequest(body: unknown): ParseResult<ParsedOutlineRequest> {
  const record = body === undefined || body === null ? {} : asRecord(body);
  if (!record) return fail('请求体必须是 JSON 对象');
  let count = 10;
  if ('count' in record) {
    const value = record.count;
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value < 1 ||
      value > OUTLINE_COUNT_MAX
    ) {
      return fail(`count 必须是 1 到 ${OUTLINE_COUNT_MAX} 的整数`);
    }
    count = value;
  }
  const instruction = readText(record, 'instruction', TEXT_MAX);
  if (instruction && typeof instruction === 'object') return instruction;
  return {
    ok: true,
    value: { count, instruction: typeof instruction === 'string' ? instruction : null },
  };
}

export interface ParsedPlanRequest {
  items: ParsedNewItem[] | null;
  start: boolean;
}

/** `POST /api/courses/[id]/plan`：确认大纲（可带新条目）并排产。 */
export function parsePlanRequest(body: unknown): ParseResult<ParsedPlanRequest> {
  const record = asRecord(body);
  if (!record) return fail('请求体必须是 JSON 对象');
  let items: ParsedNewItem[] | null = null;
  if ('items' in record) {
    const raw = record.items;
    if (!Array.isArray(raw)) return fail('items 必须是数组');
    if (raw.length > 0) {
      const parsed = parseNewItems({ items: raw });
      if (!parsed.ok) return parsed;
      items = parsed.value;
    }
  }
  let start = true;
  if ('start' in record) {
    if (typeof record.start !== 'boolean') return fail('start 必须是布尔值');
    start = record.start;
  }
  return { ok: true, value: { items, start } };
}
