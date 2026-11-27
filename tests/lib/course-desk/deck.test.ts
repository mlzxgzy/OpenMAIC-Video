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
