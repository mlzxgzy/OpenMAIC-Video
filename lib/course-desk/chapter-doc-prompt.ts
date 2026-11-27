/**
 * 章节手册的提示词（纯函数，不碰模型、不碰文件）。
 *
 * 手册与课件必须同口径：版本、提示符、命令、代码块语言都跟着平台走，平台判定复用
 * `requirement.ts` 的 `detectRequirementPlatform`（判不出来仍按 Linux，历史行为）。
 * 真正的模型调用留在 `lib/server/course-desk/chapter-docs.ts`，这里只拼字符串，
 * 这样四套口径可以直接单测，不用起服务、不用 mock LLM。
 */
import { detectRequirementPlatform, type RequirementPlatform } from '@/lib/course-desk/requirement';

/** 手册要写得出的条目信息（`CourseDeskItemView` 的结构子集）。 */
export interface ChapterDocItem {
  title: string;
  brief?: string | null;
  kind?: string | null;
}

/** 一章的清单：章节名 + 条目，足以判定平台。 */
export interface ChapterDocOutline {
  groupLabel: string;
  items: readonly ChapterDocItem[];
}

export interface ChapterDocCourse {
  title: string;
  goal: string | null;
}

interface DocProfile {
  /** 写进系统提示词：供 <course> 实训课使用。 */
  course: string;
  /** 版本口径：命令、路径与回显都按这个版本写。 */
  version: string;
  /** 操作步骤代码块的语言标注。 */
  fence: string;
  /** 本平台的提示符与关键命令，只写本家写法。 */
  commands: string;
  /** 具体写法：路径、设备名、接口名怎么落笔。 */
  concrete: string;
}

/**
 * 四套口径。每套只写自己平台的命令与提示符：别家的命令一个都不出现在这里，否则模型
 * 会照着提示词里的"反例"抄进手册。
 */
const DOC_PROFILES: Record<RequirementPlatform, DocProfile> = {
  linux: {
    course: 'Debian 13 系统管理',
    version: 'Debian 13.6（trixie）',
    fence: 'bash',
    commands: '命令按 Debian 13.6 真实可用来写，命令行提示符用 root@debian:~#',
    concrete: '路径与字段名写具体（如 /etc/passwd、UID_MIN）',
  },
  windows: {
    course: 'Windows Server 系统管理',
    version: 'Windows Server 2016（中文版）',
    fence: 'powershell',
    commands:
      '命令与路径按 Windows Server 2016（中文版）真实可用来写，命令行示例带 PS C:\\> 提示符，图形操作写「服务器管理器」里的中文界面路径',
    concrete: '路径用 C:\\ 开头（如 C:\\inetpub\\wwwroot），角色、服务与对话框写中文版名称',
  },
  cisco: {
    course: 'Cisco IOS 交换路由',
    version: 'GNS3 2.2 仿真：dynamips c3725（IOS 12.4）+ vIOS-L2（15.2）；不使用 IOL/CSR/IOS-XE',
    fence: 'cisco',
    commands:
      '提示符用 SW1>（用户模式）、SW1#（特权模式）、SW1(config)#（全局配置模式）；进配置先 enable 再 configure terminal，看配置用 show running-config，保存用 write memory',
    concrete: '设备名用 SW1/SW2/R1，接口写 GigabitEthernet0/0 这种 IOS 写法，回显按 IOS 分行保留',
  },
  huawei: {
    course: '华为 VRP 网络设备',
    version: '华为 VRP V300R022（AR6120 / S5735，GNS3 2.2）',
    fence: 'vrp',
    commands:
      '提示符用 <AR1>（用户视图）、[AR1]（系统视图）、[AR1-GigabitEthernet0/0/0]（接口视图）；进系统视图用 system-view，看配置用 display current-configuration，保存用 save，退回上一级用 quit',
    concrete:
      '设备名用 AR1/AR2/SW1，接口写 GigabitEthernet0/0/0 这种 VRP 写法，回显按 VRP 分行保留',
  },
};

/** 反混用规则：只点名平台，不点名别家命令，免得这些命令被模型当样例抄进去。 */
const NO_MIX_RULE =
  '- 不混用平台写法：只写本平台的命令、提示符与路径，Linux、Windows、Cisco IOS、华为 VRP 各按自己的写法写；';

/** 手册所属平台；判不出来按 Linux（与课件一致的历史行为）。 */
export function detectChapterPlatform(
  course: ChapterDocCourse,
  chapter: ChapterDocOutline,
): RequirementPlatform {
  return detectRequirementPlatform({
    course: { title: course.title, goal: course.goal?.trim() || null },
    item: {
      title: chapter.items.map((item) => item.title).join('\n'),
      brief: chapter.items
        .map((item) => item.brief?.trim() ?? '')
        .filter(Boolean)
        .join('\n'),
      groupLabel: chapter.groupLabel,
      kind: 'explain',
    },
  });
}

/** 手册草稿的系统提示词：只交代身份、平台与版本口径。 */
export function chapterDocDraftSystem(platform: RequirementPlatform): string {
  const profile = DOC_PROFILES[platform];
  return [
    '你是职业教育网络系统管理专业的教材编辑。',
    `根据本章的任务清单写一份学员手册（Markdown），供 ${profile.course}实训课使用，版本口径是 ${profile.version}。`,
    '只输出 Markdown 正文，不要解释、不要客套话、不要出现"作为 AI"。',
  ].join('\n');
}

/** 手册草稿的用户提示词：清单 + 骨架 + 本平台写法要求。 */
export function buildChapterDocDraftPrompt(input: {
  course: ChapterDocCourse;
  chapter: ChapterDocOutline;
  platform?: RequirementPlatform;
}): string {
  const platform = input.platform ?? detectChapterPlatform(input.course, input.chapter);
  const profile = DOC_PROFILES[platform];
  const { course, chapter } = input;
  return [
    `课程：${course.title}`,
    course.goal?.trim() ? `课程目标：${course.goal.trim()}` : '',
    `本章：${chapter.groupLabel}`,
    `本章任务清单：`,
    itemsOutline(chapter.items),
    '',
    '请按下面的骨架写一份完整的手册（1200–2200 字，具体到命令与输出）：',
    `# ${chapter.groupLabel}`,
    '## 本章概览',
    '## 学习目标',
    '## 任务一：<标题>（每个任务一节，节内用 ### 任务说明 / ### 操作步骤 / ### 验证方式）',
    '## 常见问题',
    '## 本章小结',
    '',
    `版本口径：${profile.version}；代码块一律用 \`\`\`${profile.fence}。`,
    '',
    '要求：',
    `- 操作步骤写成有序列表，每一步用一句动作说明 + \`\`\`${profile.fence} 代码块；${profile.commands}；`,
    `- 命令要能直接复制执行，${profile.concrete}；`,
    NO_MIX_RULE,
    '- 不写问候语与空话，不复述"本节将介绍"这类句子；',
    '- 章节标题用 #，任务用 ##，小节用 ###。',
  ]
    .filter(Boolean)
    .join('\n');
}

function itemsOutline(items: readonly ChapterDocItem[]): string {
  return items
    .map((item, index) => {
      const kind = item.kind === 'lab' ? '实操' : '讲解';
      return `${index + 1}. [${kind}] ${item.title}\n   说明：${item.brief?.trim() || '（未填写）'}`;
    })
    .join('\n');
}
