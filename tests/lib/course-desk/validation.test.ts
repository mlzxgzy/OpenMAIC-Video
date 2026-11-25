import { describe, expect, it } from 'vitest';

import {
  parseCourseCreate,
  parseCoursePatch,
  parseItemPatch,
  parseNewItems,
  parseReorder,
} from '@/lib/course-desk/validation';

describe('parseCourseCreate', () => {
  it('trims the title and defaults goal to null', () => {
    expect(parseCourseCreate({ title: '  网络排错  ' })).toEqual({
      ok: true,
      value: { title: '网络排错', goal: null },
    });
  });

  it('keeps a goal', () => {
    expect(parseCourseCreate({ title: '网络排错', goal: ' 能自己排 DNS ' })).toEqual({
      ok: true,
      value: { title: '网络排错', goal: '能自己排 DNS' },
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
