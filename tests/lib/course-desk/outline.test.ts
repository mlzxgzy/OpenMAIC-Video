import { describe, expect, it } from 'vitest';

import { normalizeOutlineTitle, parseOutlineDraft } from '@/lib/course-desk/outline';

describe('normalizeOutlineTitle', () => {
  it('collapses whitespace and case for dedupe', () => {
    expect(normalizeOutlineTitle('  安装   IIS  ')).toBe('安装 iis');
  });
});

describe('parseOutlineDraft', () => {
  it('reads a fenced JSON answer with prose around it', () => {
    const text = [
      '好的，下面是大纲：',
      '```json',
      '{"items":[{"title":"安装 IIS","brief":"用 PowerShell 安装","kind":"explain","groupLabel":"第一章"}]}',
      '```',
      '希望有帮助。',
    ].join('\n');
    expect(parseOutlineDraft(text)).toEqual({
      ok: true,
      value: [
        { title: '安装 IIS', brief: '用 PowerShell 安装', kind: 'explain', groupLabel: '第一章' },
      ],
    });
  });

  it('drops duplicates and unusable entries', () => {
    const text = JSON.stringify({
      items: [
        { title: '安装 IIS', brief: 'a' },
        { title: ' 安装 IIS ', brief: 'b' },
        { title: '   ' },
        { brief: '没有标题' },
        { title: '排错', kind: 'unknown' },
      ],
    });
    expect(parseOutlineDraft(text)).toEqual({
      ok: true,
      value: [
        { title: '安装 IIS', brief: 'a', kind: 'explain', groupLabel: null },
        { title: '排错', brief: null, kind: 'explain', groupLabel: null },
      ],
    });
  });

  it('truncates overlong fields instead of failing', () => {
    const parsed = parseOutlineDraft(
      JSON.stringify({ items: [{ title: 'x'.repeat(500), brief: 'y'.repeat(5000) }] }),
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value[0].title).toHaveLength(200);
      expect(parsed.value[0].brief).toHaveLength(2000);
    }
  });

  it('fails without JSON, with broken JSON, or with no usable items', () => {
    expect(parseOutlineDraft('抱歉，我无法完成').ok).toBe(false);
    expect(parseOutlineDraft('{"items":[}').ok).toBe(false);
    expect(parseOutlineDraft('{"items":[]}').ok).toBe(false);
    expect(parseOutlineDraft('{"items":{}}').ok).toBe(false);
  });
});
