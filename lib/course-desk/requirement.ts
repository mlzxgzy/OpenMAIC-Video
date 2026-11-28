/**
 * 一条讲解课件的生成需求（纯函数）。
 *
 * 生成器的 requirement 是一段自然语言，不是结构化字段：标题与章节给上下文，
 * brief 是用户的真实意图，最后一段是课程台对"一节课件"的固定要求。素材不在这里
 * 展开（由 `materialIds` 单独传给生成器分析），只说明有素材可依据。
 */
import type { CourseDeskItemKind } from './types';

export const MAX_EXPLAIN_REQUIREMENT_CHARS = 20000;

export interface ExplainRequirementInput {
  course: { title: string; goal: string | null };
  item: {
    title: string;
    brief: string | null;
    groupLabel: string | null;
    kind: CourseDeskItemKind;
  };
  materialCount?: number;
}

/**
 * 课件平台。Windows 课、Linux 课与网络设备课（Cisco IOS / 华为 VRP）的命令、提示符、
 * 版本口径完全不同，而 requirement 是一段自然语言，没有结构化平台字段，只能按课程/
 * 条目的文本判定；判不出来就走 Linux（历史行为，输出逐字节不变）。
 *
 * 判定顺序：Windows → 华为 → Cisco 品牌词 → Linux → Cisco 通用网络词。两条理由：
 * 1) 华为先于 Cisco——「华为交换机」同时命中两家的词，只有厂商词能定归属（模块4 是
 *    VRP 课，章节标题里却写着 VLAN/STP 这些 Cisco 也有的词）；
 * 2) Linux 词挡在通用网络词前面——模块2 的「1.3 网络配置」「2.2 文件权限、ACL 与特殊
 *    权限」里有 路由/ACL，那是 ip route 与 setfacl，不是 Cisco 的 ACL。
 */
export type RequirementPlatform = 'linux' | 'windows' | 'cisco' | 'huawei';

const WINDOWS_MARKERS: readonly RegExp[] = [
  /\bwindows\b/i,
  /winsrv/i,
  /powershell/i,
  /active directory/i,
  /\bad ds\b/i,
  /域控/,
  /组策略/,
  /hyper-v/i,
  /bitlocker/i,
  /\bntfs\b/i,
  /\biis\b/i,
  /\bgpo\b/i,
];

/** 华为 VRP 特征：厂商词、VRP 专有视图名与命令，以及现役型号 AR6120 / S5735。 */
const HUAWEI_MARKERS: readonly RegExp[] = [
  /\bhuawei\b/i,
  /华为/,
  /\bvrp\b/i,
  /\bsystem-view\b/i,
  // 光秃秃的 display 是普通英文词，只有跟 VRP 的 display 子命令连用才算华为。
  /\bdisplay\s+(?:current-configuration|saved-configuration|version|ip|interface|vlan|stp|ospf|bgp|this|users?)\b/i,
  /\bar\s*\d{3,4}\b/i,
  /\bar\s*(?:路由器|router)/i,
  /\bs\s?57\d{2}\b/i,
];

/** Cisco IOS 明确品牌特征：出现即可断定，不会被 Linux 的 ip route / FACL 干扰。 */
const CISCO_BRAND_MARKERS: readonly RegExp[] = [
  /\bcisco\b/i,
  /思科/,
  /\bios\b/i,
  /\biosv\b/i,
  /\bios-xe\b/i,
  /\bconfigure\s+terminal\b/i,
  /\bswitchport\b/i,
];

/** 交换机/路由课通用词：Cisco 讲义最常见的写法，但要让位给 Linux 课的 ip route 与 FACL。 */
const CISCO_NETWORK_MARKERS: readonly RegExp[] = [
  /交换机/,
  /路由/,
  /\bospf\b/i,
  /\bbgp\b/i,
  /\bvlan\b/i,
  /\btrunk\b/i,
  /\bstp\b/i,
  /\brstp\b/i,
  /\bmstp\b/i,
  /\bhsrp\b/i,
  /\bvrrp\b/i,
  /\bacl\b/i,
  /端口安全/,
  /\brunning-config\b/i,
  /\bstartup-config\b/i,
];

/** Linux 课的明确特征：用来兜住 Linux 文本里的 路由/ACL 这些与网络设备重名的词。 */
const LINUX_MARKERS: readonly RegExp[] = [
  /linux/i,
  /debian/i,
  /ubuntu/i,
  /centos/i,
  /\brhel\b/i,
  /red\s*hat/i,
  /红帽/,
  /麒麟/,
  /统信/,
  /\bsystemctl\b/i,
  /\b(?:apt|apt-get|dpkg)\b/i,
  /\b(?:setfacl|getfacl)\b/i,
  /\bbash\b/i,
];

function matchesAny(markers: readonly RegExp[], haystack: string): boolean {
  return markers.some((marker) => marker.test(haystack));
}

/**
 * 课程标题、目标、章节与条目标题、brief 里出现哪家特征就按哪家口径；都判不出来按 Linux。
 *
 * 注意 course.goal 也参与判定：模块3/模块4 的条目大多只写 VLAN、STP 这类通用词，
 * 「Cisco IOS」「华为 VRP 平台」只出现在课程目标里。
 */
export function detectRequirementPlatform(input: ExplainRequirementInput): RequirementPlatform {
  const haystack = [
    input.course.title,
    input.course.goal ?? '',
    input.item.title,
    input.item.groupLabel ?? '',
    input.item.brief ?? '',
  ].join('\n');
  if (matchesAny(WINDOWS_MARKERS, haystack)) return 'windows';
  if (matchesAny(HUAWEI_MARKERS, haystack)) return 'huawei';
  if (matchesAny(CISCO_BRAND_MARKERS, haystack)) return 'cisco';
  if (matchesAny(LINUX_MARKERS, haystack)) return 'linux';
  if (matchesAny(CISCO_NETWORK_MARKERS, haystack)) return 'cisco';
  return 'linux';
}

interface DeckRules {
  implementation: string;
  codeBlock: string;
  selfCheck: string;
  terms: string;
}

const LINUX_DECK_RULES: DeckRules = {
  implementation:
    '- 任务实施每页放命令原文、执行结果、参数含义与常见报错，命令要能照着敲；输出示例必须是 Debian 12（bookworm）的真实结果，不要出现 CentOS/RHEL/Ubuntu 的版本号、提示符或包管理器；',
  codeBlock:
    '- 命令一律用代码块元素（type=code、language=bash、一行一条命令）呈现，不要塞进文字段落；命令块占满内容区宽度（约 860–900，画布宽 1000），每页最多一个命令块，高度不小于 120，不要塞进两列或三列卡片；',
  selfCheck: '- 任务自评给 5 条能在终端验证的勾选项；任务拓展给 1–2 个相邻场景的思考题；',
  terms: '- 术语准确，版本按 Debian 12，不依赖学员登录或联网环境；',
};

const WINDOWS_DECK_RULES: DeckRules = {
  implementation:
    '- 任务实施每页放命令原文、执行结果、参数含义与常见报错，命令要能照着敲；输出示例必须是 Windows Server 2016（中文版）的真实结果，提示符用 PS C:\\>（PowerShell）或 C:\\>（CMD），不要出现 Linux 发行版的版本号、root@xxxx 提示符、/etc/ 路径或 apt、systemctl 之类的命令；',
  codeBlock:
    '- 命令一律用代码块元素（type=code、language=powershell，纯 CMD 命令用 language=cmd、一行一条命令）呈现，不要塞进文字段落；命令块占满内容区宽度（约 860–900，画布宽 1000），每页最多一个命令块，高度不小于 120，不要塞进两列或三列卡片；',
  selfCheck:
    '- 任务自评给 5 条能在 PowerShell 或服务器管理器里验证的勾选项；任务拓展给 1–2 个相邻场景的思考题；',
  terms:
    '- 术语准确，版本按 Windows Server 2016，文件路径用 C:\\ 开头，不依赖学员登录或联网环境；',
};

const CISCO_DECK_RULES: DeckRules = {
  implementation:
    '- 任务实施每页放命令原文、执行结果、参数含义与常见报错，命令要能照着敲；输出示例必须是 Cisco IOS 的真实结果（GNS3 2.2 仿真：dynamips c3725 跑 IOS 12.4，vIOS-L2 跑 15.2；仿真器只用 GNS3 2.2，IOL、CSR、IOS-XE 一律不用，课件正文与旁白也不许出现这三个字样），提示符用 SW1>（用户模式）、SW1#（特权模式）、SW1(config)#（全局配置模式），进配置用 enable 再 configure terminal，看配置用 show running-config，保存用 write memory；只按 Cisco IOS 的写法，提示符、命令与模式名不许混进别家厂商的写法；',
  codeBlock:
    '- 命令一律用代码块元素（type=code、language=cisco、一行一条命令）呈现，不要塞进文字段落；命令块占满内容区宽度（约 860–900，画布宽 1000），每页最多一个命令块，高度不小于 120，不要塞进两列或三列卡片；',
  selfCheck:
    '- 任务自评给 5 条能在 Cisco IOS 命令行里用 show 命令族验证的勾选项；任务拓展给 1–2 个相邻场景的思考题；',
  terms:
    '- 术语准确，版本按 Cisco IOS（GNS3 2.2 仿真：dynamips c3725 的 IOS 12.4、vIOS-L2 的 15.2，两套镜像的版本号都可以出现在示例里），接口写 GigabitEthernet0/0，不依赖学员登录或联网环境；',
};

const HUAWEI_DECK_RULES: DeckRules = {
  implementation:
    '- 任务实施每页放命令原文、执行结果、参数含义与常见报错，命令要能照着敲；输出示例必须是华为 VRP（GNS3 2.2 + AR6120 / S5735）的真实结果，提示符用 <AR1>（用户视图）、[AR1]（系统视图）、[AR1-GigabitEthernet0/0/0]（接口视图），进配置用 system-view，看配置用 display current-configuration，保存用 save，退回上一级用 quit；只按华为 VRP 的写法，提示符、命令与视图名不许混进别家厂商的写法；',
  codeBlock:
    '- 命令一律用代码块元素（type=code、language=vrp、一行一条命令）呈现，不要塞进文字段落；命令块占满内容区宽度（约 860–900，画布宽 1000），每页最多一个命令块，高度不小于 120，不要塞进两列或三列卡片；',
  selfCheck:
    '- 任务自评给 5 条能在华为 VRP 命令行里用 display 命令族验证的勾选项；任务拓展给 1–2 个相邻场景的思考题；',
  terms:
    '- 术语准确，版本按华为 VRP（AR6120 / S5735），接口写 GigabitEthernet0/0/0，不依赖学员登录或联网环境；',
};

/** 平台 → 该平台的命令/提示符口径；判不出来按 Linux（历史行为）。 */
function deckRulesOf(platform: RequirementPlatform): DeckRules {
  switch (platform) {
    case 'windows':
      return WINDOWS_DECK_RULES;
    case 'cisco':
      return CISCO_DECK_RULES;
    case 'huawei':
      return HUAWEI_DECK_RULES;
    default:
      return LINUX_DECK_RULES;
  }
}

export function buildExplainRequirement(input: ExplainRequirementInput): string {
  const { course, item } = input;
  const lines: string[] = [`课程：${course.title.trim()}`];
  const goal = course.goal?.trim();
  if (goal) lines.push(`课程目标：${goal}`);
  const group = item.groupLabel?.trim();
  if (group) lines.push(`所属章节：${group}`);
  lines.push(`本节：${item.title.trim()}`);
  const brief = item.brief?.trim();
  lines.push(`本节要求：${brief || '（未填写，按标题展开）'}`);
  if ((input.materialCount ?? 0) > 0) {
    lines.push(`参考素材：已附 ${input.materialCount} 份，请优先依据素材内容组织讲解。`);
  }
  const rules = deckRulesOf(detectRequirementPlatform(input));
  lines.push(
    '',
    '请按「任务式」课件产出这一节：这是一次完整的任务实训，不是知识点串讲。',
    '- 结构：第 1 页是封面（大背景 + 居中大标题：课程名 / 章名 / 本节标题，不是内容页）；第 2 页直接进入任务：任务描述 → 任务分析 → 准备环境 → 核心操作（一）（二）→ 验证结果 → 注意事项与易错点 → 常见问题与排错 → 任务自评 → 任务拓展；',
    '- 每页一个要点，总页数 11–13 页；封面不要出现命令与步骤；',
    '- 每个实施页在命令之外补一行「易错点：…」（≤30 字），只写本页实际会踩的坑；',
    '- 注意事项页写 3 条：参数、权限/状态、执行顺序各一条，每条给出判断依据；',
    '- 排错页写 2–3 条，固定「现象：… / 原因：… / 处理：`命令`」三行，处理命令必须能直接执行；',
    '- 任务描述写清最终状态与验收标准；任务分析给出步骤清单与依赖；任务描述页只放三块卡片（背景 / 最终状态 / 验收标准），每块正文不超过 20 个字、最多两行，卡片高度不小于 150；',
    rules.implementation,
    rules.codeBlock,
    rules.selfCheck,
    rules.terms,
    '',
    '写法和语感（重要，不要写成 AI 范文）：',
    '- 旁白口语化、句子短，8–25 字为主，长句偶尔出现；每页 3–6 句；',
    '- 不要「大家好 / 各位同学好 / 我是某某老师」这类客套开场；导览页用「这一节我们做…」「本节属于…」自然交代，进入任务页后直接说屏幕上的问题或操作；',
    '- 不要「首先 / 其次 / 最后 / 综上所述 / 值得注意的是」这类连接词，用具体动作过渡；',
    '- 每个要点落到命令、路径、字段名、数值或报错原文上，不要堆形容词；',
    '- 「我们」每页最多一次，多用「你」或直接下指令；',
    '- 页面上写命令和输出，旁白解释为什么、哪里容易错，不要逐字念屏幕；',
    '- 结论页不要复述「本节讲了…」，用一句具体的提醒或下一步收束。',
  );
  const text = lines.join('\n');
  return text.length > MAX_EXPLAIN_REQUIREMENT_CHARS
    ? text.slice(0, MAX_EXPLAIN_REQUIREMENT_CHARS)
    : text;
}
