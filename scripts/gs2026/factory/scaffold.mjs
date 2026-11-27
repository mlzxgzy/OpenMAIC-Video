#!/usr/bin/env node
// 课程条目脚手架：把「章-单元」模板数据变成课程台可导入的 items JSON。
//
// 用法：
//   node scripts/gs2026/factory/scaffold.mjs --spec scripts/gs2026/chapters/linux-m2.json --out docs/gs2026/import
//
// 输入 spec 结构：
//   { module, name, chapters: [{ code, title, units: [{ title, objective, topics[], commands[], lab }] }] }
// 输出：
//   <out>/<module>-<chapterCode>.json  单章导入文件
//   <out>/<module>.json                全模块导入文件（合并所有章）
//
// 约定：每个单元生成一条 explain 条目；每章末尾再加一条 lab 条目（终端操作视频）。
// brief 由目标、知识点、关键命令拼成，供生成器直接使用。
//
// 平台：spec.platform 缺省为 linux（输出与历史版本逐字节一致）；spec.platform = "windows"
// 时改用 Windows Server / PowerShell 口径，spec.platform = "huawei" 时改用华为 VRP 口径，
// 并在 brief 里显式声明平台，覆盖 requirement 里硬编码的 Debian 措辞。
//
// 视频单元：unit.explain === false 的知识单元只进手册、不生成讲解条目（缺省 true，历史行为不变）。

import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      args[arg.slice(2)] = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

// 课程性质从 spec.name 取：「网络排错（华为 VRP）」→「网络排错」。括号里是平台说明，
// 不进正文；平台声明因此跟着 spec 走，换一门华为/思科课不会还写着「网络排错课」。
function courseKindOf(name) {
  return String(name ?? '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .trim();
}

function explainBrief(chapter, unit, platform = 'linux', courseKind = '') {
  const commands = unit.commands?.slice(0, 8).join('；') ?? '';
  const tail =
    platform === 'windows'
      ? [
          '平台声明：本课是 Windows Server（2016/2019/2022）系统管理课，全部操作用 Windows PowerShell 5.1 或 CMD 完成；',
          '不要套用 Linux 课程的命令、路径与提示符（发行版名、apt、systemctl、bash、iproute2、/etc/ 之类），也不要把命令行风格写成 Linux。',
          '代码块给出可在中文版 Windows Server 2016 上直接执行的命令与真实输出，术语按 Windows Server 现行写法（例如查地址用 Get-NetIPConfiguration 而非 ipconfig）。',
          '实验环境：DC01（Windows Server 2016 域控）、SRV01（Windows Server 2016 成员服务器）、CL01（Windows 10 客户端），网段 192.168.10.0/24，域名 gs2026.local；宿主机只说到「运行虚拟化平台的物理服务器」，不要给它指定具体的操作系统或发行版名称。',
          '凡是要重启才生效的步骤（装 AD DS/DNS/DHCP/IIS 角色、加入域、改主机名等），必须把「重启」和「重启后怎么验证（用什么命令、看到什么结果）」都讲完，不能停在重启前。',
        ]
      : platform === 'cisco'
        ? [
            '平台声明：本课是 Cisco 网络构建课，全部操作在 Cisco IOS 命令行完成，提示符形如 SW1>、SW1#、SW1(config)#；',
            '不得出现其它平台或厂商的命令、路径与提示符；术语用 Cisco 官方叫法（interface、switchport、VLAN、Trunk、SVI、OSPF、ACL 等）。',
            '代码块给出可直接在 IOS 上执行或可验证的完整命令与真实回显，命令与回显分行，回显保留 IOS 的提示符与缩进风格。',
            '实验环境：SW1/SW2（Cisco 二层交换机，GNS3 2.2 里用 vIOS-L2 跑 IOS 15.2）、R1/R2（Cisco 路由器，用 dynamips c3725 跑 IOS 12.4），LAN 192.168.10.0/24、192.168.20.0/24，互联段 10.0.0.0/30；不使用 IOL/CSR/IOS-XE。',
            '讲到验证时必须给出具体的 show 命令与关键回显行（例如 show ip interface brief 的 up/up 列），不能只写「验证成功」。',
          ]
        : platform === 'huawei'
          ? [
              `平台声明：本课是华为 VRP（AR 系列路由器、S 系列交换机）${courseKind ? `${courseKind}课` : '设备课'}，全部操作在设备命令行完成；`,
              '提示符写成 <AR1>（用户视图）、[AR1]（系统视图）、[AR1-GigabitEthernet0/0/0]（接口视图），用 system-view 进系统视图、display current-configuration 看当前配置、save 保存配置、quit 退回上一级；',
              '不要出现 Cisco IOS 命令（show running-config、configure terminal、hostname、no shutdown、enable），也不要出现其它操作系统的命令、路径与提示符（sudo、apt、systemctl、root@、/etc/ 之类）。',
              '实验环境：AR1/AR2（华为 AR6120 路由器，VRP V300R022）、SW1/SW2（华为 S5735 交换机），基于 GNS3 2.2 搭建；设备互联 192.168.12.0/24，管理网段 192.168.10.0/24，AS 65001/65002。',
            ]
          : ['术语按 Debian 12 现行版本，避免过时写法（ifconfig、netstat 等）。'];
  const skeleton =
    platform === 'windows'
      ? [
          '要求：以真实可复现的命令为主线，代码块给出完整命令与预期输出（语言标注 powershell 或 cmd，示例带 PS C:\\> 提示符）；',
          '页数 9-11 页；骨架固定：封面 → 任务描述 → 任务分析 → 任务实施（准备环境 / 核心操作 / 验证结果）→ 任务自评 → 任务拓展；',
        ]
      : platform === 'cisco'
        ? [
            '要求：以真实可复现的 IOS 命令为主线，代码块语言标注 cisco（与课件元素 language: cisco 一致），命令与回显分行并带 SW1(config)# 之类提示符；',
            '页数 9-11 页；骨架固定：封面 → 任务描述 → 拓扑与地址规划 → 任务实施（准备环境 / 核心配置命令 / 验证回显）→ 任务自评 → 任务拓展；',
          ]
        : platform === 'huawei'
          ? [
              '要求：以真实可复现的 VRP 命令为主线，代码块语言标注 vrp，命令与 display 回显分行，带 <AR1> / [AR1] 之类提示符；',
              '页数 9-11 页；骨架固定：封面 → 任务描述 → 任务分析 → 任务实施（准备环境 / 核心配置命令 / 验证回显）→ 任务自评 → 任务拓展；',
            ]
          : ['要求：以真实可复现的命令为主线，代码块给出完整命令与预期输出；', '页数 10-12 页；开头一页本节导览，结尾一页常见错误与排查；'];
  return [
    `${chapter.title}·${unit.title}。`,
    unit.objective ? `目标：${unit.objective}。` : '',
    unit.topics?.length ? `覆盖：${unit.topics.join('、')}。` : '',
    commands ? `关键命令：${commands}。` : '',
    ...skeleton,
    ...tail,
  ]
    .filter(Boolean)
    .join('');
}

function labBrief(chapter, platform = 'linux') {
  const topics = chapter.units.flatMap((unit) => unit.topics ?? []).slice(0, 4).join('、');
  if (platform === 'windows') {
    return `实操：${chapter.title.replace(/^第.+?章\s*/, '')}综合演练。在 Windows Server 真实桌面上完成本章核心操作（${topics}）并逐条验证：界面操作走「服务器管理器 / 事件查看器 / 图形对话框」，命令行走 PowerShell 或 CMD；录制为屏幕操作视频，界面截图与命令输出必须真实，不得使用 Linux 终端。`;
  }
  if (platform === 'cisco') {
    return `实操：${chapter.title.replace(/^第.+?章\s*/, '')}综合演练。在 Cisco IOS 设备（真实设备，或 GNS3 2.2 里的 dynamips c3725 与 vIOS-L2）上完成本章核心操作（${topics}）并逐条验证：命令与回显必须真实，代码块用 IOS 提示符（SW1#、R1(config)#），录制为终端操作视频；不得混入其它平台或厂商的命令与提示符。`;
  }
  if (platform === 'huawei') {
    return `实操：${chapter.title.replace(/^第.+?章\s*/, '')}综合演练。在华为 VRP 设备（真实设备或 GNS3 2.2 中的 AR6120 / S5735）上完成本章核心操作（${topics}）并逐条验证：命令与回显必须真实，代码块用 VRP 提示符（<AR1>、[AR1]），用 display 命令确认结果，录制为设备命令行操作视频；不得混入 Cisco IOS 或其它操作系统的命令与提示符。`;
  }
  return `实操：${chapter.title.replace(/^第.+?章\s*/, '')}综合演练。以真实终端完成本章核心操作（${topics}）并逐条验证；录制为终端操作视频，命令与输出必须真实。`;
}

function buildChapterItems(chapter, platform = 'linux', courseKind = '') {
  // unit.explain === false 的知识单元只进手册（不生成讲解课件）；缺省 true，历史输出不变。
  const items = chapter.units
    .filter((unit) => unit.explain !== false)
    .map((unit) => ({
      title: unit.title,
      kind: 'explain',
      groupLabel: chapter.title,
      brief: explainBrief(chapter, unit, platform, courseKind),
    }));
  items.push({
    title: `实操：${chapter.title.replace(/^第.+?章\s*/, '')}综合演练`,
    kind: 'lab',
    groupLabel: chapter.title,
    brief: labBrief(chapter, platform),
  });
  return { version: 1, module: chapter.code, chapter: chapter.title, items };
}

const args = parseArgs(process.argv.slice(2));
const specPath = args.spec;
const outDir = args.out ?? 'docs/gs2026/import';
if (!specPath) {
  console.error('用法: node scaffold.mjs --spec <chapters.json> [--out docs/gs2026/import]');
  process.exit(1);
}

const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
if (!Array.isArray(spec.chapters) || spec.chapters.length === 0) {
  console.error('spec 里没有 chapters');
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });

const platform =
  spec.platform === 'windows'
    ? 'windows'
    : spec.platform === 'cisco'
      ? 'cisco'
      : spec.platform === 'huawei'
        ? 'huawei'
        : 'linux';
const courseKind = courseKindOf(spec.name);
const all = [];
for (const chapter of spec.chapters) {
  if (!chapter.code || !chapter.title || !Array.isArray(chapter.units)) {
    console.error(`章节缺字段: ${JSON.stringify(chapter)?.slice(0, 80)}`);
    process.exit(1);
  }
  const doc = buildChapterItems(chapter, platform, courseKind);
  const file = path.join(outDir, `${spec.module ?? 'module'}-${chapter.code}.json`);
  fs.writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  all.push(...doc.items);
  console.log(`${file}  ${doc.items.length} 条`);
}

const moduleFile = path.join(outDir, `${spec.module ?? 'module'}.json`);
fs.writeFileSync(
  moduleFile,
  `${JSON.stringify({ version: 1, module: spec.module, name: spec.name, items: all }, null, 2)}\n`,
  'utf8',
);
const explain = all.filter((item) => item.kind === 'explain').length;
const platformTag =
  platform === 'windows' || platform === 'cisco' || platform === 'huawei' ? `  platform=${platform}` : '';
console.log(
  `${moduleFile}  共 ${all.length} 条（讲解 ${explain} / 实操 ${all.length - explain}）${platformTag}`,
);
