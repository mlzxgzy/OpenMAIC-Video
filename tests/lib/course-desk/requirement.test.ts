import { describe, expect, it } from 'vitest';

import {
  MAX_EXPLAIN_REQUIREMENT_CHARS,
  buildExplainRequirement,
  detectRequirementPlatform,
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

describe('platform tailoring', () => {
  const windowsCourse = {
    title: 'Windows Server 系统管理（M1 · 全 6 章）',
    goal: '用 Windows Server 2016 完成域环境部署',
  };
  const windowsItem = {
    title: '3.1 AD DS 域控部署与 DNS 集成',
    brief: '用 PowerShell 提升域控并跑 dcdiag 验证',
    groupLabel: '第3章 AD DS 域环境部署与管理',
    kind: 'explain' as const,
  };
  const linuxCourse = {
    title: 'Linux 系统管理（M2 · 全 6 章）',
    goal: '用 Debian 12 完成用户与权限管理',
  };
  const linuxItem = {
    title: '2.1 本地用户与组',
    brief: '用 useradd/usermod 管理账户，术语按 Debian 12',
    groupLabel: '第2章 用户与权限',
    kind: 'explain' as const,
  };

  it('detects the platform from course and item text', () => {
    expect(detectRequirementPlatform({ course: windowsCourse, item: windowsItem })).toBe('windows');
    expect(detectRequirementPlatform({ course: linuxCourse, item: linuxItem })).toBe('linux');
    expect(
      detectRequirementPlatform({ course: { title: '网络构建', goal: null }, item: linuxItem }),
    ).toBe('linux');
  });

  it('uses Windows prompts, shells and version for a Windows course', () => {
    const text = buildExplainRequirement({ course: windowsCourse, item: windowsItem });
    expect(text).toContain('PS C:\\>');
    expect(text).toContain('language=powershell');
    expect(text).toContain('Windows Server 2016（中文版）的真实结果');
    expect(text).not.toContain('Debian');
    expect(text).not.toContain('language=bash');
  });

  it('keeps the unchanged Debian wording for a Linux course', () => {
    const text = buildExplainRequirement({ course: linuxCourse, item: linuxItem });
    expect(text).toContain('输出示例必须是 Debian 12（bookworm）的真实结果');
    expect(text).toContain('language=bash');
    expect(text).toContain('术语准确，版本按 Debian 12');
    expect(text).not.toContain('PS C:\\>');
    expect(text).not.toContain('language=powershell');
  });
});
