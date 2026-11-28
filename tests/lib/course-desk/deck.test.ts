import { describe, expect, it } from 'vitest';
import { buildTaskDeckDesign } from '@/lib/course-desk/deck';

const base = {
  courseTitle: 'Linux 系统管理',
  chapterLabel: '项目三 用户管理与文件访问控制',
  title: '任务三：用户管理',
};

describe('buildTaskDeckDesign', () => {
  it('封面 + 任务五段：描述、分析、实施三页、自评、拓展', () => {
    const design = buildTaskDeckDesign({ ...base, brief: null });
    expect(design.estPages).toBe(design.pages.length);
    expect(design.pages.map((p) => p.order)).toEqual(
      Array.from({ length: design.pages.length }, (_, i) => i + 1),
    );
    expect(design.pages.map((p) => p.title)).toEqual([
      '封面',
      '任务描述',
      '任务分析',
      '任务实施：准备环境',
      '任务实施：核心操作（一）',
      '任务实施：核心操作（二）',
      '任务实施：验证结果',
      '注意事项与易错点',
      '常见问题与排错',
      '任务自评',
      '任务拓展',
    ]);
    expect(design.pages[0].mode).toBe('summary');
    expect(design.pages[1].mode).toBe('case');
    expect(design.pages[2].mode).toBe('diagram');
    expect(design.pages.at(-2)?.mode).toBe('summary');
  });

  it('把 brief 里的命令分到准备、核心、验证三页', () => {
    const brief = [
      '先装包、看现状：',
      'apt install acl',
      'cat /etc/passwd',
      '然后建账号、建组、改属性：',
      'useradd -m alice',
      'groupadd devops',
      'usermod -aG devops alice',
      'passwd alice',
      '最后逐条验证：',
      'id alice',
      'getfacl /srv/app',
    ].join('\n');
    const design = buildTaskDeckDesign({ ...base, brief });
    const codeOf = (title: string) => design.pages.find((p) => p.title === title)?.code ?? '';
    expect(codeOf('任务实施：准备环境')).toContain('apt install acl');
    expect(codeOf('任务实施：准备环境')).toContain('cat /etc/passwd');
    expect(codeOf('任务实施：核心操作（一）')).toContain('useradd -m alice');
    expect(codeOf('任务实施：核心操作（二）')).toContain('usermod -aG devops alice');
    expect(codeOf('任务实施：验证结果')).toContain('id alice');
    expect(codeOf('任务实施：验证结果')).toContain('getfacl /srv/app');
  });

  it('命令去重且去掉了 markdown 前缀', () => {
    const brief = ['- `useradd -m alice`', '- useradd -m alice', '$ id alice'].join('\n');
    const design = buildTaskDeckDesign({ ...base, brief });
    const all = design.pages.map((p) => p.code ?? '').join('\n');
    expect(all.match(/useradd -m alice/g)).toHaveLength(1);
    expect(all).toContain('id alice');
  });

  it('业务文字不会被当成命令', () => {
    const brief =
      '本任务会创建账号并设置权限，完成后用 id 验证。\n任务描述：把用户加入 devops 组。';
    const design = buildTaskDeckDesign({ ...base, brief });
    for (const page of design.pages) expect(page.code).toBeUndefined();
  });
});

describe('buildTaskDeckDesign · 服务类条目的核心页措辞', () => {
  it('brief 里是 mysql/mysqldump 时，core 页 coreInfo 指向这些命令而不是账号模板', () => {
    const brief = [
      '安装并初始化数据库：',
      'sudo mysql -uroot -p',
      'mysqldump -u root appdb > /backup/appdb.sql',
    ].join('\n');
    const design = buildTaskDeckDesign({ ...base, brief });
    const coreOne = design.pages.find((p) => p.title === '任务实施：核心操作（一）');
    const coreTwo = design.pages.find((p) => p.title === '任务实施：核心操作（二）');
    expect(coreOne?.coreInfo).toContain('mysql');
    expect(coreTwo?.coreInfo).toContain('mysqldump');
    expect(`${coreOne?.coreInfo}${coreTwo?.coreInfo}`).not.toContain('建账号');
  });
});

describe('buildTaskDeckDesign · 网络设备平台命令', () => {
  const ciscoBase = {
    courseTitle: '模块3 网络构建（交换路由体系）',
    chapterLabel: '第2章 交换技术',
    title: '任务二：VLAN 与 Trunk 配置',
  };
  const huaweiBase = {
    courseTitle: '模块4 网络排错（VRP 平台）',
    chapterLabel: '第2章 交换技术',
    title: '任务二：VLAN 与 Trunk 配置',
  };
  const codeOf = (design: ReturnType<typeof buildTaskDeckDesign>, title: string) =>
    design.pages.find((p) => p.title === title)?.code ?? '';
  const coreOf = (design: ReturnType<typeof buildTaskDeckDesign>) =>
    `${codeOf(design, '任务实施：核心操作（一）')}\n${codeOf(design, '任务实施：核心操作（二）')}`;

  it('Cisco 平台按 IOS 命令表抽命令：show 进准备/验证页，进配置命令进核心页', () => {
    const brief = [
      '先看现状（用户视图）：',
      'SW1>show version',
      'SW1>show ip interface brief',
      '进全局配置模式：',
      'enable',
      'configure terminal',
      'interface GigabitEthernet0/1',
      'switchport mode trunk',
      'switchport trunk allowed vlan 10,20',
      '最后验证并保存：',
      'SW1#show vlan brief',
      'write memory',
    ].join('\n');
    const design = buildTaskDeckDesign({ ...ciscoBase, brief, platform: 'cisco' });
    const all = design.pages.map((p) => p.code ?? '').join('\n');
    // 设备提示符不是命令本身，不能留在代码块里
    expect(all).not.toContain('SW1>');
    expect(all).not.toContain('SW1#');
    expect(codeOf(design, '任务实施：准备环境')).toContain('show version');
    expect(coreOf(design)).toContain('interface GigabitEthernet0/1');
    expect(coreOf(design)).toContain('switchport trunk allowed vlan 10,20');
    expect(codeOf(design, '任务实施：验证结果')).toContain('show vlan brief');
    expect(codeOf(design, '任务实施：验证结果')).toContain('write memory');
    // Cisco 课里不许出现华为命令
    expect(all).not.toContain('system-view');
    expect(all).not.toContain('display ');
    expect(design.pages.find((p) => p.title === '任务实施：准备环境')?.emphasis).toEqual([
      '先查后改',
      '接口与地址',
      '备份配置',
    ]);
  });

  it('华为平台按 VRP 命令表抽命令，且不混进 Cisco 命令', () => {
    const brief = [
      '先看现状（用户视图）：',
      '<AR1>display version',
      '<AR1>display ip interface brief',
      '<AR1>display vlan',
      '进系统视图改名并配接口：',
      '<AR1>system-view',
      '[AR1]sysname AR1',
      '[AR1]interface GigabitEthernet0/0/0',
      '[AR1-GigabitEthernet0/0/0]ip address 192.168.12.1 24',
      '[AR1-GigabitEthernet0/0/0]quit',
      '最后查看并保存：',
      '<AR1>display current-configuration',
      '<AR1>save',
    ].join('\n');
    const design = buildTaskDeckDesign({ ...huaweiBase, brief, platform: 'huawei' });
    const all = design.pages.map((p) => p.code ?? '').join('\n');
    expect(all).not.toContain('<AR1>');
    expect(all).not.toContain('[AR1]');
    expect(codeOf(design, '任务实施：准备环境')).toContain('display version');
    expect(codeOf(design, '任务实施：准备环境')).toContain('display vlan');
    expect(coreOf(design)).toContain('sysname AR1');
    expect(coreOf(design)).toContain('interface GigabitEthernet0/0/0');
    expect(coreOf(design)).toContain('ip address 192.168.12.1 24');
    expect(codeOf(design, '任务实施：验证结果')).toContain('display current-configuration');
    expect(codeOf(design, '任务实施：验证结果')).toContain('save');
    // 华为课里不许出现 Cisco 命令
    expect(all).not.toContain('configure terminal');
    expect(all).not.toContain('write memory');
    expect(all).not.toContain('switchport');
  });

  it('不传平台时网络设备命令不会被当成 Linux 命令抽进 deck', () => {
    const brief = [
      'system-view',
      'sysname AR1',
      'display current-configuration',
      'save',
      'write memory',
      'switchport mode trunk',
    ].join('\n');
    const design = buildTaskDeckDesign({ ...base, brief });
    for (const page of design.pages) expect(page.code).toBeUndefined();
  });
});
