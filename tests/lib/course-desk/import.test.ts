import { describe, expect, it } from 'vitest';

import {
  filterExistingTitles,
  normalizeImportTitle,
  parseImportText,
} from '@/lib/course-desk/import';

const moduleFile = JSON.stringify({
  version: 1,
  course: { title: '模块1 Windows 系统管理' },
  items: [
    {
      chapter: '第1章 系统安装与基础环境',
      title: '1.1 WS2022 安装与初始配置',
      brief: '内容要点：介质与版本选择。',
      kind: 'lab',
    },
    {
      chapter: '第1章 系统安装与基础环境',
      title: '1.2 虚拟化实验环境',
      brief: '内容要点：VMware、NAT、三机拓扑。',
      kind: 'lab',
    },
    { chapter: '第2章 账户', title: '2.1 NTFS 权限', brief: '继承与显式权限。', kind: 'explain' },
  ],
});

describe('normalizeImportTitle', () => {
  it('collapses whitespace and case', () => {
    expect(normalizeImportTitle('  1.1  WS2022   安装 ')).toBe('1.1 ws2022 安装');
  });
});

describe('parseImportText', () => {
  it('reads chapter as groupLabel and keeps lab/explain', () => {
    const result = parseImportText(moduleFile);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items).toHaveLength(3);
    expect(result.items[0]).toMatchObject({
      title: '1.1 WS2022 安装与初始配置',
      kind: 'lab',
      groupLabel: '第1章 系统安装与基础环境',
      brief: '内容要点：介质与版本选择。',
    });
    expect(result.items[2].kind).toBe('explain');
    expect(result.skipped).toBe(0);
  });

  it('accepts a bare array', () => {
    const result = parseImportText('[{ "title": "只有标题" }]');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items[0]).toEqual({
      title: '只有标题',
      kind: 'explain',
      brief: null,
      groupLabel: null,
    });
  });

  it('skips blank titles and duplicate titles with line notes', () => {
    const result = parseImportText(
      JSON.stringify({
        items: [{ title: 'A' }, { title: '   ' }, { title: ' a ' }, { title: 'B' }],
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items.map((item) => item.title)).toEqual(['A', 'B']);
    expect(result.skipped).toBe(2);
    expect(result.notes.join('\n')).toContain('第 2 项没有 title');
    expect(result.notes.join('\n')).toContain('重名');
  });

  it('falls back to explain for an unknown kind and records a note', () => {
    const result = parseImportText('[{ "title": "X", "kind": "video" }]');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items[0].kind).toBe('explain');
    expect(result.notes.join('\n')).toContain('kind="video"');
  });

  it('truncates an over-long brief instead of dropping the row', () => {
    const result = parseImportText(
      JSON.stringify({ items: [{ title: 'X', brief: '段落'.repeat(1200) }] }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items[0].brief).toHaveLength(2000);
    expect(result.notes.join('\n')).toContain('brief 超过');
  });

  it('rejects invalid JSON, empty items and oversize files', () => {
    expect(parseImportText('not json')).toEqual({ ok: false, message: '不是合法的 JSON 文件' });
    expect(parseImportText('{"items":[]}')).toEqual({
      ok: false,
      message: 'items 是空的，没有可导入的条目',
    });
    expect(parseImportText('{"items":[]}')).toMatchObject({ ok: false });
    const many = Array.from({ length: 501 }, (_, index) => ({ title: `T${index}` }));
    expect(parseImportText(JSON.stringify({ items: many }))).toMatchObject({ ok: false });
  });
});

describe('filterExistingTitles', () => {
  it('drops rows already in the course, ignoring case and spacing', () => {
    const result = parseImportText(moduleFile);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const filtered = filterExistingTitles(result.items, ['1.1 WS2022  安装与初始配置', '别的']);
    expect(filtered.items).toHaveLength(2);
    expect(filtered.skipped).toBe(1);
  });
});
