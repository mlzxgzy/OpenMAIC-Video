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
import type { RequirementPlatform } from './requirement';
import type { DeckDesign, DeckDesignPage } from '@/lib/types/generation';

export const TASK_DECK_SECTIONS = [
  '任务描述',
  '任务分析',
  '任务实施',
  '任务自评',
  '任务拓展',
] as const;

/**
 * brief 里哪些行看起来是命令。
 *
 * Linux/Windows 课共用这张表（历史行为，逐字保留）；网络设备课的命令在下面按厂商
 * 另开两张表——「命令原文」是照着敲的东西，混进别家命令就废了，所以不合并成一张大表。
 */
const COMMAND_START =
  /^(?:sudo\s+)?(?:apt|dpkg|useradd|groupadd|usermod|userdel|groupdel|gpasswd|passwd|chage|chpasswd|setfacl|getfacl|chattr|lsattr|visudo|faillock|pam_tally2|id|whoami|stat|ls|cat|chmod|chown|umask|install|mkdir|touch|echo|grep|awk|sed|systemctl|journalctl|cp|mv|ln|tar|find|openssl|ss|ping|dig|ip|hostnamectl|timedatectl|locale|mysql_secure_installation|mysql_install_db|mysqladmin|mysqldump|mysql|mariadb|named-checkconf|named-checkzone|rndc|nft|iptables|ufw|postconf|postfix|doveadm|smbpasswd|smbclient|testparm|htpasswd|apache2ctl|certbot|crontab|logrotate)\b/;

/** Cisco IOS 命令：进配置、开接口、划 VLAN、跑路由协议、看结果、存配置。 */
const CISCO_COMMAND_START =
  /^(?:enable|configure\s+terminal|conf\s+t|end|exit|show\s+\S+|write\s+memory|copy\s+running-config|interface\s+\S+|vlan\s+\S+|switchport\s+\S+|router\s+(?:ospf|bgp|rip|eigrp|isis)\b|ip\s+\S+|no\s+\S+|spanning-tree\s+\S+|access-list\s+\S+|line\s+(?:console|vty|aux)\b|banner\s+\S+|hostname\s+\S+|username\s+\S+|clock\s+set\b|crypto\s+\S+|service\s+\S+|logging\s+\S+|ntp\s+\S+|snmp-server\s+\S+|ping\s+\S+|traceroute\s+\S+|telnet\s+\S+|ssh\s+\S+)\b/;

/** 华为 VRP 命令：system-view 进系统视图、interface 进接口视图、save 存配置。 */
const HUAWEI_COMMAND_START =
  /^(?:system-view|sysname\s+\S+|display\s+\S+|save|quit|return|undo\s+\S+|interface\s+\S+|vlan\s+\S+|port\s+\S+|stp\s+\S+|vrrp\s+\S+|ip\s+\S+|acl\s+\S+|rule\s+\S+|ospf\s+\S+|bgp\s+\S+|user-interface\s+\S+|aaa|local-user\s+\S+|clock\s+\S+|ssh\s+\S+|telnet\s+\S+|ping\s+\S+|tracert\s+\S+|snmp-agent\s+\S+|info-center\s+\S+)\b/;

/** 装包、看版本、看当前状态这类「准备」命令。 */
const SETUP_START =
  /^(?:sudo\s+)?(?:apt|dpkg|cat\s+\/etc\/(?:os-release|debian_version|passwd|group|shadow)|uname|whoami|hostnamectl)\b/;

/** 验证类命令：做完之后回来看结果。 */
const VERIFY_START =
  /^(?:sudo\s+)?(?:id|stat|getfacl|lsattr|ls\s+-l|cat\s+\/etc\/(?:passwd|shadow|group|gshadow)|sudo\s+-l|faillock|passwd\s+-S|ss|systemctl\s+status)\b/;

/** Cisco 的准备命令：先看版本与接口现状。 */
const CISCO_SETUP_START =
  /^(?:enable|show\s+(?:version|ip\s+interface\s+brief|interfaces?|vlan\s+brief|running-config)|configure\s+terminal)\b/;

/** Cisco 的验证命令：show 族 + 存配置 + 连通性测试。 */
const CISCO_VERIFY_START =
  /^(?:show\s+\S+|write\s+memory|copy\s+running-config\s+startup-config|ping\s+\S+|traceroute\s+\S+)\b/;

/** 华为的准备命令：先看版本与接口现状。 */
const HUAWEI_SETUP_START =
  /^(?:system-view|display\s+(?:version|ip\s+interface\s+brief|interface\s+brief|vlan|current-configuration))\b/;

/** 华为的验证命令：display 族 + save + 连通性测试。 */
const HUAWEI_VERIFY_START = /^(?:display\s+\S+|save|ping\s+\S+|tracert\s+\S+)\b/;

export interface TaskDeckInput {
  courseTitle: string;
  chapterLabel: string | null;
  title: string;
  brief: string | null;
  /**
   * 平台。决定从 brief 里按哪一家的命令表抽命令；不传按 Linux/Windows 通用表
   * （历史行为，输出逐字节不变）。
   */
  platform?: RequirementPlatform;
}

interface CommandTable {
  command: RegExp;
  setup: RegExp;
  verify: RegExp;
}

function commandTableOf(platform: RequirementPlatform | undefined): CommandTable {
  switch (platform) {
    case 'cisco':
      return { command: CISCO_COMMAND_START, setup: CISCO_SETUP_START, verify: CISCO_VERIFY_START };
    case 'huawei':
      return {
        command: HUAWEI_COMMAND_START,
        setup: HUAWEI_SETUP_START,
        verify: HUAWEI_VERIFY_START,
      };
    default:
      return { command: COMMAND_START, setup: SETUP_START, verify: VERIFY_START };
  }
}

function commandsOf(brief: string | null, table: CommandTable): string[] {
  if (!brief) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of brief.split(/\r?\n/)) {
    // brief 里命令常写成「- useradd -m alice」「`id alice`」「$ id alice」「SW1# show version」
    // 或裸行；设备提示符（SW1# / <AR1> / [AR1-GigabitEthernet0/0/0]）不是命令的一部分。
    const line = raw
      .replace(/^[\s>*-]+/, '')
      .replace(/^\$\s+/, '')
      .replace(/^`+|`+$/g, '')
      .replace(/^(?:<[^>\s]+>|\[[^\]\s]+\]|[A-Za-z][\w.-]*[#>])\s*/, '')
      .trim();
    if (!line || line.length > 160) continue;
    if (!table.command.test(line)) continue;
    if (seen.has(line)) continue;
    seen.add(line);
    out.push(line);
  }
  return out;
}

function splitCommands(
  commands: string[],
  table: CommandTable,
): {
  setup: string[];
  core: string[];
  verify: string[];
} {
  const setup: string[] = [];
  const verify: string[] = [];
  const core: string[] = [];
  for (const command of commands) {
    if (table.setup.test(command) && setup.length < 3) setup.push(command);
    else if (table.verify.test(command) && verify.length < 4) verify.push(command);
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
  const table = commandTableOf(input.platform);
  const commands = commandsOf(input.brief, table);
  const { setup, core, verify } = splitCommands(commands, table);
  const half = Math.ceil(core.length / 2);
  const coreFirst = core.slice(0, half);
  const coreSecond = core.slice(half);
  // 网络设备课没有「装包」「账号/组/权限」这些 Linux 侧话术，准备页与自评页换成设备口径。
  const isNetwork = input.platform === 'cisco' || input.platform === 'huawei';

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
      isNetwork
        ? '确认设备型号与 IOS/VRP 版本、现有配置与接口状态，核对链路与地址规划，动手前先备份配置。'
        : '确认系统版本与现有状态，装齐本任务需要的包，必要时先备份。',
      isNetwork
        ? '先看现状再动手：设备版本、接口状态与现有配置，改之前先备份。'
        : setup.length > 0
          ? '先看现状再动手：版本、已存在的账号/组/权限，以及要安装的软件包。'
          : '先看现状再动手：系统版本、已存在的账号/组/权限，以及要安装的软件包。',
      'demo',
      {
        emphasis: isNetwork ? ['先查后改', '接口与地址', '备份配置'] : ['先查后改', '装包', '备份'],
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
      '注意事项与易错点',
      '把这一节最容易踩的 3 个坑写成可执行的检查点：参数、权限与状态、执行顺序。',
      '3 条注意事项，每条落到具体命令、字段或数值，并说明判断依据。',
      'summary',
      { emphasis: ['参数', '权限', '顺序'] },
    ),
  );
  pages.push(
    page(
      order++,
      '常见问题与排错',
      '给出 2–3 个真实会遇到的故障：现象 → 原因 → 处理命令。',
      '每条按「现象 / 原因 / 处理」三行写，处理必须是能直接执行的命令；只写本任务范围内的问题。',
      'summary',
      { emphasis: ['现象', '原因', '处理命令'] },
    ),
  );
  pages.push(
    page(
      order++,
      '任务自评',
      '让学员对着清单自查：哪几条已经做到，哪几条要回去重做。',
      isNetwork
        ? '5 条可勾选的自评项，每条都能在设备命令行里验证。'
        : '5 条可勾选的自评项，每条都能在终端里验证。',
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
