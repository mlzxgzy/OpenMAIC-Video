/**
 * AI 大纲的解析（纯函数）：模型只回一段文本，这里把它变成可校验的条目。
 *
 * 宽容但不含糊：允许 ```json 围栏和前后闲话（截取首个 `{` 到末个 `}`），
 * 条目字段逐项裁剪；重复标题只留第一条；一条都不可用时返回失败。
 */
import { COURSE_DESK_ITEM_KINDS, type CourseDeskItemKind } from './types';
import type { ParseResult } from './validation';

const TITLE_MAX = 200;
const TEXT_MAX = 2000;
const GROUP_MAX = 80;

/** 一次大纲最多接受的条目数（与界面的 count 上限一致）。 */
export const OUTLINE_MAX_ITEMS = 30;

export interface OutlineDraftItem {
  title: string;
  brief: string | null;
  kind: CourseDeskItemKind;
  groupLabel: string | null;
}

/** 去重用的标题指纹：折叠空白并忽略大小写。 */
export function normalizeOutlineTitle(title: string): string {
  return title.trim().replace(/\s+/g, ' ').toLowerCase();
}

function fail(message: string): ParseResult<never> {
  return { ok: false, message };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

function readKind(value: unknown): CourseDeskItemKind {
  return typeof value === 'string' && COURSE_DESK_ITEM_KINDS.includes(value as CourseDeskItemKind)
    ? (value as CourseDeskItemKind)
    : 'explain';
}

/** 截取第一段 JSON 对象：模型常在外面包一层说明文字或代码围栏。 */
function extractJsonObject(text: string): string | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  return text.slice(start, end + 1);
}

export function parseOutlineDraft(text: string): ParseResult<OutlineDraftItem[]> {
  const json = extractJsonObject(text);
  if (!json) return fail('模型没有返回 JSON 大纲');

  let payload: unknown;
  try {
    payload = JSON.parse(json);
  } catch {
    return fail('模型返回的 JSON 无法解析');
  }

  const record = asRecord(payload);
  if (!record || !Array.isArray(record.items)) return fail('模型返回的大纲缺少 items 数组');

  const items: OutlineDraftItem[] = [];
  const seen = new Set<string>();
  for (const entry of record.items) {
    const itemRecord = asRecord(entry);
    if (!itemRecord) continue;
    const title = readText(itemRecord.title, TITLE_MAX);
    if (!title) continue;
    const key = normalizeOutlineTitle(title);
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      title,
      brief: readText(itemRecord.brief, TEXT_MAX),
      kind: readKind(itemRecord.kind),
      groupLabel: readText(itemRecord.groupLabel, GROUP_MAX),
    });
    if (items.length >= OUTLINE_MAX_ITEMS) break;
  }

  if (items.length === 0) return fail('模型没有返回可用的大纲条目');
  return { ok: true, value: items };
}
