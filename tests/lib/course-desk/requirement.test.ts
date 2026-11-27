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

describe('network platform tailoring', () => {
  // 与上一个 describe 的 Linux/Windows 档案一致，单独放一份避免改动既有用例。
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
  // 课程目标里写厂商，条目里只写 VLAN/STP 这类通用词——模块3/模块4 的真实形状。
  const ciscoCourse = {
    title: '模块3 网络构建（交换路由体系）',
    goal: '面向企业交换路由体系（Cisco IOS）的实训课程，基于 GNS3 2.2 + IOSv',
  };
  const ciscoItem = {
    title: '2.2 VLAN、Trunk 与 VLAN 间路由',
    brief: '用 interface/switchport 划 VLAN，show vlan brief 验证',
    groupLabel: '第2章 交换技术',
    kind: 'explain' as const,
  };
  const huaweiCourse = {
    title: '模块4 网络排错（VRP 平台）',
    goal: '面向华为 VRP 平台的实训课程，基于 GNS3 2.2 + AR6120 / S5735',
  };
  const huaweiItem = {
    title: '2.3 STP/RSTP/MSTP 与环路防护',
    brief: '用 stp mode 与 display stp 检查根桥',
    groupLabel: '第2章 交换技术',
    kind: 'explain' as const,
  };

  it('detects Cisco IOS from vendor words and from the switch/route vocabulary', () => {
    expect(detectRequirementPlatform({ course: ciscoCourse, item: ciscoItem })).toBe('cisco');
    expect(
      detectRequirementPlatform({
        course: { title: '网络构建', goal: null },
        item: {
          title: '2.1 以太网与交换机基础配置',
          brief: 'show running-config 看配置，switchport 划 VLAN',
          groupLabel: '第2章 交换技术',
          kind: 'explain',
        },
      }),
    ).toBe('cisco');
  });

  it('detects Huawei VRP from vendor words and from VRP-only commands', () => {
    expect(detectRequirementPlatform({ course: huaweiCourse, item: huaweiItem })).toBe('huawei');
    expect(
      detectRequirementPlatform({
        course: { title: '网络排错', goal: null },
        item: {
          title: '1.2 基础配置与配置文件管理',
          brief: 'system-view 进系统视图，display current-configuration 看配置',
          groupLabel: '第1章 VRP 基础',
          kind: 'explain',
        },
      }),
    ).toBe('huawei');
  });

  it('gives Huawei priority on a mixed 华为交换机 page and refuses Cisco commands there', () => {
    const mixedCourse = {
      title: '华为交换机 VLAN 配置',
      goal: '按 Cisco IOS 的排错思路对照华为 VRP',
    };
    const mixedItem = {
      title: '2.1 VLAN：Access/Trunk/Hybrid',
      brief: '用 configure terminal 与 system-view 对照，最后 write memory 或 save',
      groupLabel: '第2章 交换技术',
      kind: 'explain' as const,
    };
    // 华为优先：同一段文字里两家词都有时，按华为口径产出，而不是被 Cisco 抢走。
    expect(detectRequirementPlatform({ course: mixedCourse, item: mixedItem })).toBe('huawei');
    const text = buildExplainRequirement({ course: mixedCourse, item: mixedItem });
    // brief 原文照抄进「本节要求」，混排的只有用户自己写的那一句；平台口径段（固定要求）
    // 必须只剩华为写法，否则生成器会照着 Cisco 命令写。
    const rules = text.slice(text.indexOf('请按「任务式」课件产出这一节'));
    expect(rules).toContain('system-view');
    expect(rules).toContain('language=vrp');
    expect(rules).not.toContain('configure terminal');
    expect(rules).not.toContain('show running-config');
    expect(rules).not.toContain('write memory');
    expect(text).not.toContain('language=cisco');
  });

  it('uses Cisco prompts, commands and language for a Cisco course', () => {
    const text = buildExplainRequirement({ course: ciscoCourse, item: ciscoItem });
    expect(text).toContain('SW1>');
    expect(text).toContain('SW1#');
    expect(text).toContain('SW1(config)#');
    expect(text).toContain('enable');
    expect(text).toContain('configure terminal');
    expect(text).toContain('show running-config');
    expect(text).toContain('write memory');
    expect(text).toContain('language=cisco');
    expect(text).toContain('Cisco IOS');
    // 实验环境口径：GNS3 2.2 的两套镜像（dynamips c3725 12.4 / vIOS-L2 15.2），
    // 不再写死成单一 IOSv 15.2；IOL / CSR / IOS-XE 明确禁止。
    expect(text).toContain('c3725');
    expect(text).toContain('vIOS-L2');
    expect(text).toContain('12.4');
    expect(text).toContain('15.2');
    expect(text).toContain('IOL');
    expect(text).toContain('CSR');
    expect(text).toContain('IOS-XE');
    expect(text).not.toContain('IOSv 15.2');
    expect(text).not.toContain('system-view');
    expect(text).not.toContain('display current-configuration');
    expect(text).not.toContain('language=vrp');
    expect(text).not.toContain('Debian');
    expect(text).not.toContain('language=bash');
  });

  it('uses Huawei views, commands and language for a Huawei course', () => {
    const text = buildExplainRequirement({ course: huaweiCourse, item: huaweiItem });
    expect(text).toContain('<AR1>');
    expect(text).toContain('[AR1]');
    expect(text).toContain('[AR1-GigabitEthernet0/0/0]');
    expect(text).toContain('system-view');
    expect(text).toContain('display current-configuration');
    expect(text).toContain('save');
    expect(text).toContain('quit');
    expect(text).toContain('language=vrp');
    expect(text).toContain('华为 VRP');
    expect(text).not.toContain('configure terminal');
    expect(text).not.toContain('show running-config');
    expect(text).not.toContain('write memory');
    expect(text).not.toContain('SW1');
    expect(text).not.toContain('language=cisco');
    expect(text).not.toContain('Debian');
    expect(text).not.toContain('language=bash');
  });

  it('keeps Linux wording on Linux items that mention route and ACL', () => {
    const linuxAclItem = {
      ...linuxItem,
      title: '2.2 文件权限、ACL 与特殊权限（一）',
      brief: '用 setfacl 配置 ACL，用 ip route 查看路由，输出按 Debian 12',
    };
    expect(detectRequirementPlatform({ course: linuxCourse, item: linuxAclItem })).toBe('linux');
    const text = buildExplainRequirement({ course: linuxCourse, item: linuxAclItem });
    expect(text).toContain('Debian 12');
    expect(text).toContain('language=bash');
    expect(text).not.toContain('language=cisco');
    expect(text).not.toContain('language=vrp');
    expect(text).not.toContain('SW1');
    expect(text).not.toContain('system-view');
  });

  it('keeps Windows wording on Windows items and never leaks a network platform', () => {
    expect(detectRequirementPlatform({ course: windowsCourse, item: windowsItem })).toBe('windows');
    const text = buildExplainRequirement({ course: windowsCourse, item: windowsItem });
    expect(text).toContain('language=powershell');
    expect(text).not.toContain('language=cisco');
    expect(text).not.toContain('language=vrp');
    expect(text).not.toContain('system-view');
  });
});
