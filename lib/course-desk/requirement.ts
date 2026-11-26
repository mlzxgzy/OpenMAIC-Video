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
 * 课件平台。Windows 课与 Linux 课的命令、提示符、版本口径完全不同，而 requirement
 * 是一段自然语言，没有结构化平台字段，只能按课程/条目的文本判定；判不出来就走 Linux
 * （历史行为，输出逐字节不变）。
 */
export type RequirementPlatform = 'linux' | 'windows';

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

/** 课程标题、目标、章节与条目标题、brief 里出现任一 Windows 特征即按 Windows 口径。 */
export function detectRequirementPlatform(input: ExplainRequirementInput): RequirementPlatform {
  const haystack = [
    input.course.title,
    input.course.goal ?? '',
    input.item.title,
    input.item.groupLabel ?? '',
    input.item.brief ?? '',
  ].join('\n');
  return WINDOWS_MARKERS.some((marker) => marker.test(haystack)) ? 'windows' : 'linux';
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
  const rules =
    detectRequirementPlatform(input) === 'windows' ? WINDOWS_DECK_RULES : LINUX_DECK_RULES;
  lines.push(
    '',
    '请按「任务式」课件产出这一节：这是一次完整的任务实训，不是知识点串讲。',
    '- 结构：第 1 页是封面（大背景 + 居中大标题：课程名 / 章名 / 本节标题，不是内容页）；第 2 页直接进入任务，固定五段：任务描述 → 任务分析 → 任务实施（3–4 页，每页一组命令与输出）→ 任务自评 → 任务拓展；',
    '- 每页一个要点，总页数 9–11 页；封面不要出现命令与步骤；',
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
