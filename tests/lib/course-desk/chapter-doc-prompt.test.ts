/**
 * 章节手册提示词：平台判定 + 四套口径。
 *
 * 断言重点是"别家平台的命令不准出现在本平台手册里"——手册是给学员照着敲的，
 * 混进一条别家命令就是错误操作。
 */
import { describe, expect, it } from 'vitest';

import {
  buildChapterDocDraftPrompt,
  chapterDocDraftSystem,
  detectChapterPlatform,
  type ChapterDocOutline,
} from '@/lib/course-desk/chapter-doc-prompt';
import type { RequirementPlatform } from '@/lib/course-desk/requirement';

function chapterOf(groupLabel: string, titles: string[], briefs: string[] = []): ChapterDocOutline {
  return {
    groupLabel,
    items: titles.map((title, index) => ({
      title,
      brief: briefs[index] ?? null,
      kind: index % 2 === 0 ? 'explain' : 'lab',
    })),
  };
}

const platformCases: {
  platform: RequirementPlatform;
  courseTitle: string;
  goal: string | null;
  chapter: ChapterDocOutline;
}[] = [
  {
    platform: 'windows',
    courseTitle: '模块1 Windows 系统管理',
    goal: '面向 Windows Server 2022 的实训课程',
    chapter: chapterOf('项目二 账户与组策略', [
      '2.1 本地用户与用户组管理',
      '2.2 组策略与安全策略配置',
    ]),
  },
  {
    platform: 'linux',
    courseTitle: '模块2 Linux 系统管理',
    goal: '面向 Debian 12 的实训课程',
    chapter: chapterOf('项目二 文件权限与访问控制', [
      '2.1 基本权限与归属关系',
      '2.2 文件权限、ACL 与特殊权限（一）',
    ]),
  },
  {
    platform: 'cisco',
    courseTitle: '模块3 网络构建（交换路由体系）',
    goal: '面向企业交换路由体系（Cisco IOS）的实训课程，基于 GNS3 2.2 + IOSv',
    chapter: chapterOf('项目二 交换网络构建', ['2.1 VLAN：Access/Trunk', '2.3 STP/RSTP/MSTP']),
  },
  {
    platform: 'huawei',
    courseTitle: '模块4 网络排错（VRP 平台）',
    goal: '面向华为 VRP 平台的实训课程，基于 GNS3 2.2 + AR6120 / S5735',
    chapter: chapterOf('项目二 交换网络排错', [
      '2.1 VLAN：Access/Trunk/Hybrid',
      '2.3 STP/RSTP/MSTP',
    ]),
  },
];

describe('detectChapterPlatform', () => {
  it.each(platformCases)(
    '按课程与本章条目判出 $platform',
    ({ platform, courseTitle, goal, chapter }) => {
      expect(detectChapterPlatform({ title: courseTitle, goal }, chapter)).toBe(platform);
    },
  );

  it('判不出来时按 Linux（历史行为）', () => {
    expect(
      detectChapterPlatform(
        { title: '综合实训', goal: null },
        chapterOf('项目一 综合实训', ['1.1 综合实训']),
      ),
    ).toBe('linux');
  });
});

describe('chapterDocDraftSystem', () => {
  it('系统提示词写明平台与版本口径', () => {
    expect(chapterDocDraftSystem('linux')).toContain('Debian 13.6');
    expect(chapterDocDraftSystem('windows')).toContain('Windows Server 2016');
    expect(chapterDocDraftSystem('cisco')).toContain('dynamips c3725（IOS 12.4）+ vIOS-L2（15.2）');
    expect(chapterDocDraftSystem('huawei')).toContain('V300R022');
  });
});

describe('buildChapterDocDraftPrompt', () => {
  const course = { title: '模块3 网络构建（交换路由体系）', goal: 'Cisco IOS 交换路由实训' };

  it('Linux：Debian 13.6 + bash + 路径写具体，不出现别家命令', () => {
    const prompt = buildChapterDocDraftPrompt({
      course: { title: '模块2 Linux 系统管理', goal: 'Debian 实训' },
      chapter: chapterOf('项目三 用户管理', ['3.1 用户与组管理']),
    });
    expect(prompt).toContain('Debian 13.6（trixie）');
    expect(prompt).toContain('```bash');
    expect(prompt).toContain('root@debian:~#');
    expect(prompt).toContain('/etc/passwd、UID_MIN');
    expect(prompt).not.toContain('system-view');
    expect(prompt).not.toContain('configure terminal');
    expect(prompt).not.toContain('write memory');
    expect(prompt).not.toContain('SW1(config)#');
    expect(prompt).not.toContain('PS C:\\>');
    expect(prompt).not.toContain('```powershell');
    expect(prompt).not.toContain('```cisco');
    expect(prompt).not.toContain('```vrp');
  });

  it('Windows：Server 2016 中文版 + powershell，不出现 Linux 与设备命令', () => {
    const prompt = buildChapterDocDraftPrompt({
      course: { title: '模块1 Windows 系统管理', goal: 'Windows Server 实训' },
      chapter: chapterOf('项目三 文件服务', ['3.1 共享文件夹与权限']),
    });
    expect(prompt).toContain('Windows Server 2016（中文版）');
    expect(prompt).toContain('```powershell');
    expect(prompt).toContain('PS C:\\>');
    expect(prompt).toContain('C:\\inetpub\\wwwroot');
    expect(prompt).not.toContain('Debian');
    expect(prompt).not.toContain('root@debian');
    expect(prompt).not.toContain('```bash');
    expect(prompt).not.toContain('system-view');
    expect(prompt).not.toContain('configure terminal');
  });

  it('Cisco：GNS3 2.2 的 c3725 12.4 / vIOS-L2 15.2 + SW1 提示符与 IOS 命令', () => {
    const prompt = buildChapterDocDraftPrompt({ course, chapter: platformCases[2].chapter });
    expect(prompt).toContain('GNS3 2.2 仿真：dynamips c3725（IOS 12.4）+ vIOS-L2（15.2）');
    expect(prompt).toContain('不使用 IOL/CSR/IOS-XE');
    expect(prompt).not.toContain('IOSv 15.2');
    expect(prompt).not.toContain('Cisco IOS 15.2（IOSv');
    expect(prompt).toContain('```cisco');
    expect(prompt).toContain('SW1>');
    expect(prompt).toContain('SW1#');
    expect(prompt).toContain('SW1(config)#');
    expect(prompt).toContain('enable');
    expect(prompt).toContain('configure terminal');
    expect(prompt).toContain('show running-config');
    expect(prompt).toContain('write memory');
    expect(prompt).toContain('GigabitEthernet0/0');
    expect(prompt).not.toContain('system-view');
    expect(prompt).not.toContain('display current-configuration');
    expect(prompt).not.toContain('```vrp');
    expect(prompt).not.toContain('Debian');
  });

  it('华为：VRP V300R022 + vrp + [AR1] 提示符与 VRP 命令', () => {
    const prompt = buildChapterDocDraftPrompt({
      course: { title: '模块4 网络排错（VRP 平台）', goal: '华为 VRP 平台实训' },
      chapter: platformCases[3].chapter,
    });
    expect(prompt).toContain('华为 VRP V300R022（AR6120 / S5735，GNS3 2.2）');
    expect(prompt).toContain('```vrp');
    expect(prompt).toContain('<AR1>');
    expect(prompt).toContain('[AR1]');
    expect(prompt).toContain('[AR1-GigabitEthernet0/0/0]');
    expect(prompt).toContain('system-view');
    expect(prompt).toContain('display current-configuration');
    expect(prompt).toContain('save');
    expect(prompt).toContain('quit');
    expect(prompt).not.toContain('configure terminal');
    expect(prompt).not.toContain('show running-config');
    expect(prompt).not.toContain('write memory');
    expect(prompt).not.toContain('```cisco');
    expect(prompt).not.toContain('Debian');
  });

  it('显式传入的平台优先于文本判定', () => {
    const prompt = buildChapterDocDraftPrompt({
      course,
      chapter: platformCases[2].chapter,
      platform: 'huawei',
    });
    expect(prompt).toContain('```vrp');
    expect(prompt).not.toContain('```cisco');
  });

  it('清单保留讲解/实操标注，未填说明写占位', () => {
    const prompt = buildChapterDocDraftPrompt({ course, chapter: platformCases[2].chapter });
    expect(prompt).toContain('1. [讲解] 2.1 VLAN：Access/Trunk');
    expect(prompt).toContain('2. [实操] 2.3 STP/RSTP/MSTP');
    expect(prompt).toContain('说明：（未填写）');
  });
});
