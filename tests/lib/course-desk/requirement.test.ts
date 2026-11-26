import { describe, expect, it } from 'vitest';

import {
  MAX_EXPLAIN_REQUIREMENT_CHARS,
  buildExplainRequirement,
} from '@/lib/course-desk/requirement';

const course = { title: '网络构建', goal: '能独立装好 IIS 并发布站点' };
const item = {
  title: '安装 IIS',
  brief: '用 PowerShell 安装并验证 200',
  groupLabel: '第一章',
  kind: 'explain' as const,
};

describe('buildExplainRequirement', () => {
  it('carries the course context and the item brief', () => {
    const text = buildExplainRequirement({ course, item });
    expect(text).toContain('课程：网络构建');
    expect(text).toContain('课程目标：能独立装好 IIS 并发布站点');
    expect(text).toContain('所属章节：第一章');
    expect(text).toContain('本节：安装 IIS');
    expect(text).toContain('本节要求：用 PowerShell 安装并验证 200');
    expect(text).toContain('请按「任务式」课件产出这一节');
  });

  it('omits a missing goal and group and marks a missing brief', () => {
    const text = buildExplainRequirement({
      course: { title: '网络构建', goal: '   ' },
      item: { title: '安装 IIS', brief: null, groupLabel: null, kind: 'explain' },
    });
    expect(text).not.toContain('课程目标');
    expect(text).not.toContain('所属章节');
    expect(text).toContain('本节要求：（未填写，按标题展开）');
  });

  it('mentions attached materials without listing them', () => {
    const text = buildExplainRequirement({ course, item, materialCount: 2 });
    expect(text).toContain('已附 2 份');
  });

  it('caps the requirement at the generator limit', () => {
    const text = buildExplainRequirement({
      course,
      item: { ...item, brief: 'x'.repeat(MAX_EXPLAIN_REQUIREMENT_CHARS * 2) },
    });
    expect(text.length).toBe(MAX_EXPLAIN_REQUIREMENT_CHARS);
  });
});
