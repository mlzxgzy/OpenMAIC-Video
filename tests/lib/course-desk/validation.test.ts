import { describe, expect, it } from 'vitest';

import {
  parseCourseCreate,
  parseCoursePatch,
  parseItemPatch,
  parseNewItems,
  parseOutlineRequest,
  parsePlanRequest,
  parseReorder,
} from '@/lib/course-desk/validation';

describe('parseCourseCreate', () => {
  it('trims the title and defaults goal to null', () => {
    expect(parseCourseCreate({ title: '  网络排错  ' })).toEqual({
      ok: true,
      value: { title: '网络排错', goal: null, materialIds: [], narrationVoice: null },
    });
  });

  it('keeps a goal', () => {
    expect(parseCourseCreate({ title: '网络排错', goal: ' 能自己排 DNS ' })).toEqual({
      ok: true,
      value: { title: '网络排错', goal: '能自己排 DNS', materialIds: [], narrationVoice: null },
    });
  });

  it('rejects a missing, blank, over-long or non-object payload', () => {
    expect(parseCourseCreate({}).ok).toBe(false);
    expect(parseCourseCreate({ title: '   ' }).ok).toBe(false);
    expect(parseCourseCreate({ title: 'x'.repeat(201) }).ok).toBe(false);
    expect(parseCourseCreate(null).ok).toBe(false);
    expect(parseCourseCreate(['网络排错']).ok).toBe(false);
  });
});

describe('parseCoursePatch', () => {
  it('accepts a partial update and clearing the goal', () => {
    expect(parseCoursePatch({ title: '新标题' }).ok).toBe(true);
    expect(parseCoursePatch({ goal: null })).toEqual({ ok: true, value: { goal: null } });
  });

  it('rejects an empty update', () => {
    expect(parseCoursePatch({}).ok).toBe(false);
    expect(parseCoursePatch({ unknown: 1 }).ok).toBe(false);
  });
});

describe('parseNewItems', () => {
  it('defaults kind to explain and trims strings', () => {
    const parsed = parseNewItems({
      items: [{ title: '  DNS 缓存 ', brief: ' 清缓存 ', groupLabel: ' 排错 ' }],
    });
    expect(parsed).toEqual({
      ok: true,
      value: [
        {
          title: 'DNS 缓存',
          kind: 'explain',
          brief: '清缓存',
          groupLabel: '排错',
          stageId: null,
          durationSeconds: null,
        },
      ],
    });
  });

  it('accepts a stage pointer and a duration', () => {
    const parsed = parseNewItems({
      items: [{ title: '装 IIS', kind: 'lab', stageId: 'stage-abc', durationSeconds: 300 }],
    });
    expect(parsed.ok && parsed.value[0]).toMatchObject({
      kind: 'lab',
      stageId: 'stage-abc',
      durationSeconds: 300,
    });
  });

  it('rejects an empty list, an unknown kind and a malformed item', () => {
    expect(parseNewItems({ items: [] }).ok).toBe(false);
    expect(parseNewItems({ items: [{ title: '装 IIS', kind: 'video' }] }).ok).toBe(false);
    expect(parseNewItems({ items: ['装 IIS'] }).ok).toBe(false);
    expect(parseNewItems({ items: [{ title: '装 IIS', durationSeconds: -1 }] }).ok).toBe(false);
  });
});

describe('parseItemPatch', () => {
  it('accepts a brief change and clearing the group', () => {
    expect(parseItemPatch({ brief: '新的意图' }).ok).toBe(true);
    expect(parseItemPatch({ groupLabel: null })).toEqual({
      ok: true,
      value: { groupLabel: null },
    });
  });

  it('rejects an empty or invalid update', () => {
    expect(parseItemPatch({}).ok).toBe(false);
    expect(parseItemPatch({ title: '' }).ok).toBe(false);
    expect(parseItemPatch({ brief: 42 }).ok).toBe(false);
  });
});

describe('parseReorder', () => {
  it('accepts a permutation', () => {
    expect(parseReorder({ itemIds: ['b', 'a'] })).toEqual({
      ok: true,
      value: ['b', 'a'],
    });
  });

  it('rejects duplicates, blanks and an empty list', () => {
    expect(parseReorder({ itemIds: ['a', 'a'] }).ok).toBe(false);
    expect(parseReorder({ itemIds: [''] }).ok).toBe(false);
    expect(parseReorder({ itemIds: [] }).ok).toBe(false);
  });
});

describe('materialIds', () => {
  it('dedupes ids and keeps their order', () => {
    expect(parseCoursePatch({ materialIds: ['m-2', 'm-1', 'm-2'] })).toEqual({
      ok: true,
      value: { materialIds: ['m-2', 'm-1'] },
    });
  });

  it('rejects a non-array or a blank id', () => {
    expect(parseCoursePatch({ materialIds: 'm-1' }).ok).toBe(false);
    expect(parseCoursePatch({ materialIds: [''] }).ok).toBe(false);
  });

  it('accepts clearing every material', () => {
    expect(parseCoursePatch({ materialIds: [] })).toEqual({
      ok: true,
      value: { materialIds: [] },
    });
  });
});

describe('parseOutlineRequest', () => {
  it('defaults to ten items with no instruction', () => {
    expect(parseOutlineRequest(undefined)).toEqual({
      ok: true,
      value: { count: 10, instruction: null },
    });
  });

  it('accepts a count and trims the instruction', () => {
    expect(parseOutlineRequest({ count: 6, instruction: ' 偏重排错 ' })).toEqual({
      ok: true,
      value: { count: 6, instruction: '偏重排错' },
    });
  });

  it('rejects an out-of-range count', () => {
    expect(parseOutlineRequest({ count: 0 }).ok).toBe(false);
    expect(parseOutlineRequest({ count: 31 }).ok).toBe(false);
    expect(parseOutlineRequest({ count: 2.5 }).ok).toBe(false);
    expect(parseOutlineRequest({ count: '6' }).ok).toBe(false);
  });
});

describe('parsePlanRequest', () => {
  it('defaults to starting and accepts a confirm-only call', () => {
    expect(parsePlanRequest({})).toEqual({ ok: true, value: { items: null, start: true } });
    expect(parsePlanRequest({ start: false })).toEqual({
      ok: true,
      value: { items: null, start: false },
    });
  });

  it('parses outline items like new items', () => {
    const parsed = parsePlanRequest({
      items: [{ title: '安装 IIS', brief: '用 PowerShell 安装', kind: 'explain' }],
      start: true,
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.items).toHaveLength(1);
      expect(parsed.value.items?.[0]).toMatchObject({
        title: '安装 IIS',
        brief: '用 PowerShell 安装',
        kind: 'explain',
      });
    }
  });

  it('rejects a non-boolean start and non-array items', () => {
    expect(parsePlanRequest({ start: 'yes' }).ok).toBe(false);
    expect(parsePlanRequest({ items: 'nope' }).ok).toBe(false);
    expect(parsePlanRequest({ items: [] })).toEqual({
      ok: true,
      value: { items: null, start: true },
    });
  });

  it('keeps a course narration voice', () => {
    expect(
      parseCoursePatch({
        narrationVoice: { providerId: 'qwen-tts', voiceId: ' Ethan ', speed: 1.15 },
      }),
    ).toEqual({
      ok: true,
      value: { narrationVoice: { providerId: 'qwen-tts', voiceId: 'Ethan', speed: 1.15 } },
    });
  });

  it('treats narrationVoice null as "use provider default"', () => {
    expect(parseCoursePatch({ narrationVoice: null })).toEqual({
      ok: true,
      value: { narrationVoice: null },
    });
  });

  it('rejects a voice speed outside 0.5–2', () => {
    const result = parseCoursePatch({
      narrationVoice: { providerId: 'qwen-tts', voiceId: 'Ethan', speed: 3 },
    });
    expect(result.ok).toBe(false);
  });

  it('rejects a voice without a provider or id', () => {
    expect(parseCoursePatch({ narrationVoice: { providerId: '', voiceId: 'Ethan' } }).ok).toBe(
      false,
    );
    expect(parseCoursePatch({ narrationVoice: { providerId: 'qwen-tts', voiceId: '  ' } }).ok).toBe(
      false,
    );
  });
});
