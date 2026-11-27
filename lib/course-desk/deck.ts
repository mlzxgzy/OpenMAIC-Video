/**
 * 任务式课件骨架（对齐参考课程的五段式任务 PPT）。
 *
 * 参考课程（108 课时 Linux 教学案例）每个任务一份 24 页左右的 PPT：
 * 封面把「项目 / 任务」写在标题下，正文固定五段——
 * 1 任务描述、2 任务分析、3 任务实施（若干步骤页：一句说明 + 命令 + 输出截图）、
 * 4 任务自评、5 任务拓展。
 *
 * 这里把它变成 deckDesign：页数、页标题、每页目标与被强调的内容都由代码定，
 * 生成器不再自拟目录，只负责把每一页写扎实。命令从 brief 里抽，抽不到就留空，
 * 由生成器按该页目标补。
 */
import type { DeckDesign, DeckDesignPage } from '@/lib/types/generation';

export const TASK_DECK_SECTIONS = [
  '任务描述',
  '任务分析',
  '任务实施',
  '任务自评',
  '任务拓展',
] as const;

/** brief 里哪些行看起来是命令。 */
const COMMAND_START =
  /^(?:sudo\s+)?(?:apt|dpkg|useradd|groupadd|usermod|userdel|groupdel|gpasswd|passwd|chage|chpasswd|setfacl|getfacl|chattr|lsattr|visudo|faillock|pam_tally2|id|whoami|stat|ls|cat|chmod|chown|umask|install|mkdir|touch|echo|grep|awk|sed|systemctl|journalctl|cp|mv|ln|tar|find|openssl|ss|ping|dig|ip|hostnamectl|timedatectl|locale|mysql_secure_installation|mysql_install_db|mysqladmin|mysqldump|mysql|mariadb|named-checkconf|named-checkzone|rndc|nft|iptables|ufw|postconf|postfix|doveadm|smbpasswd|smbclient|testparm|htpasswd|apache2ctl|certbot|crontab|logrotate)\b/;

/** 装包、看版本、看当前状态这类「准备」命令。 */
const SETUP_START =
  /^(?:sudo\s+)?(?:apt|dpkg|cat\s+\/etc\/(?:os-release|debian_version|passwd|group|shadow)|uname|whoami|hostnamectl)\b/;

/** 验证类命令：做完之后回来看结果。 */
const VERIFY_START =
  /^(?:sudo\s+)?(?:id|stat|getfacl|lsattr|ls\s+-l|cat\s+\/etc\/(?:passwd|shadow|group|gshadow)|sudo\s+-l|faillock|passwd\s+-S|ss|systemctl\s+status)\b/;

export interface TaskDeckInput {
  courseTitle: string;
  chapterLabel: string | null;
  title: string;
  brief: string | null;
}

function commandsOf(brief: string | null): string[] {
  if (!brief) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of brief.split(/\r?\n/)) {
    // brief 里命令常写成「- useradd -m alice」「`id alice`」「$ id alice」或裸行。
    const line = raw
      .replace(/^[\s>*-]+/, '')
      .replace(/^\$\s+/, '')
      .replace(/^`+|`+$/g, '')
      .trim();
    if (!line || line.length > 160) continue;
    if (!COMMAND_START.test(line)) continue;
    if (seen.has(line)) continue;
    seen.add(line);
    out.push(line);
  }
  return out;
}

function splitCommands(commands: string[]): {
  setup: string[];
  core: string[];
  verify: string[];
} {
  const setup: string[] = [];
  const verify: string[] = [];
  const core: string[] = [];
  for (const command of commands) {
    if (SETUP_START.test(command) && setup.length < 3) setup.push(command);
    else if (VERIFY_START.test(command) && verify.length < 4) verify.push(command);
    else if (core.length < 8) core.push(command);
  }
  return { setup, core, verify };
}

function page(
  order: number,
  title: string,
  goal: string,
  coreInfo: string,
  mode: DeckDesignPage['mode'],
  extra: Partial<DeckDesignPage> = {},
): DeckDesignPage {
  return { order, title, goal, coreInfo, mode, ...extra };
}

export function buildTaskDeckDesign(input: TaskDeckInput): DeckDesign {
  const chapter = input.chapterLabel?.trim() || '本章';
  const commands = commandsOf(input.brief);
  const { setup, core, verify } = splitCommands(commands);
  const half = Math.ceil(core.length / 2);
  const coreFirst = core.slice(0, half);
  const coreSecond = core.slice(half);

  const pages: DeckDesignPage[] = [
    page(
      1,
      '任务描述',
      `让学员说清「${input.title}」要解决什么问题、做完之后系统处于什么状态、按什么标准算完成。`,
      `任务背景、最终状态、验收标准三件事。课程是「${input.courseTitle}」，章节是「${chapter}」。`,
      'case',
      { emphasis: ['为什么做', '做完的状态', '验收标准'] },
    ),
    page(
      2,
      '任务分析',
      '把任务拆成 3–5 个有先后的操作步骤，并指出哪一步最容易出错。',
      '步骤清单（每步一句话说明输入与输出）与依赖关系。',
      'diagram',
      { emphasis: ['步骤顺序', '每步产物', '易错点'] },
    ),
  ];

  let order = 3;
  pages.push(
    page(
      order++,
      '任务实施：准备环境',
      '确认系统版本与现有状态，装齐本任务需要的包，必要时先备份。',
      setup.length > 0
        ? '先看现状再动手：版本、已存在的账号/组/权限，以及要安装的软件包。'
        : '先看现状再动手：系统版本、已存在的账号/组/权限，以及要安装的软件包。',
      'demo',
      {
        emphasis: ['先查后改', '装包', '备份'],
        ...(setup.length > 0 ? { code: setup.join('\n') } : {}),
      },
    ),
  );
  pages.push(
    page(
      order++,
      '任务实施：核心操作（一）',
      '完成本任务最基础的一组操作，每一步都能看到预期输出。',
      coreFirst.length > 0
        ? `按下列命令完成本任务最基础的几步：${coreFirst.join('；')}；每条给出预期输出与关键参数含义。`
        : '基础操作：按任务要求完成最基础的几步，每一步都能看到预期输出。',
      'demo',
      {
        emphasis: ['命令原文', '执行结果', '参数含义'],
        ...(coreFirst.length > 0 ? { code: coreFirst.join('\n') } : {}),
      },
    ),
  );
  pages.push(
    page(
      order++,
      '任务实施：核心操作（二）',
      '在上一步基础上完成进阶配置，并说明它与基础操作的先后关系。',
      coreSecond.length > 0
        ? `按下列命令完成进阶配置：${coreSecond.join('；')}；说明与上一步的先后依赖与常见报错。`
        : '进阶操作：按任务要求完成进阶配置，说明与基础步骤的先后关系。',
      'demo',
      {
        emphasis: ['组合参数', '顺序依赖', '常见报错'],
        ...(coreSecond.length > 0 ? { code: coreSecond.join('\n') } : {}),
      },
    ),
  );
  pages.push(
    page(
      order++,
      '任务实施：验证结果',
      '用命令逐条验证任务目标已经达成，能读懂输出里每一列的含义。',
      '验证命令、期望输出、以及输出不符合预期时先查哪里。',
      'demo',
      {
        emphasis: ['验证命令', '期望输出', '排错顺序'],
        ...(verify.length > 0 ? { code: verify.join('\n') } : {}),
      },
    ),
  );
  pages.push(
    page(
      order++,
      '任务自评',
      '让学员对着清单自查：哪几条已经做到，哪几条要回去重做。',
      '5 条可勾选的自评项，每条都能在终端里验证。',
      'summary',
      { emphasis: ['逐条自查', '不通过就重做'] },
    ),
  );
  pages.push(
    page(
      order++,
      '任务拓展',
      '给 1–2 个延伸问题，把本任务的做法迁移到相邻场景。',
      '延伸场景与思考题，不引入新工具。',
      'explain',
      { emphasis: ['迁移场景', '思考题'] },
    ),
  );

  // 第 1 页先交代"这是什么课、学完能做什么"，再进任务；没有导览页的课太硬。
  const cover: DeckDesignPage = {
    order: 1,
    title: '封面',
    goal: `整页只做封面：大背景 + 居中的大标题，让学员一眼看清这是哪门课、哪一章、哪一节。`,
    coreInfo: `整页背景（深蓝 #1B5AA6 底、白字，或近白底、深蓝字，二选一，不要渐变与外框）。垂直居中排三行：第一行小字「${input.courseTitle}」；第二行中字「${chapter}」；第三行最大字「${input.title}」，标题下方一条 2px 强调线。不要卡片、列表、代码、图标和角落装饰。`,
    mode: 'summary',
    emphasis: ['课程名', '章名', '本节标题'],
  };
  const renumbered = pages.map((item, index) => ({ ...item, order: index + 2 }));
  const withCover = [cover, ...renumbered];
  return { estPages: withCover.length, pages: withCover };
}
