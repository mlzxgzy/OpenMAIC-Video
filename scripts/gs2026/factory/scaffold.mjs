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
// 时改用 Windows Server / PowerShell 口径，并在 brief 里显式声明平台，覆盖 requirement 里
// 硬编码的 Debian 措辞。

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

function explainBrief(chapter, unit, platform = 'linux') {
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
      : ['术语按 Debian 12 现行版本，避免过时写法（ifconfig、netstat 等）。'];
  const skeleton =
    platform === 'windows'
      ? [
          '要求：以真实可复现的命令为主线，代码块给出完整命令与预期输出（语言标注 powershell 或 cmd，示例带 PS C:\\> 提示符）；',
          '页数 9-11 页；骨架固定：封面 → 任务描述 → 任务分析 → 任务实施（准备环境 / 核心操作 / 验证结果）→ 任务自评 → 任务拓展；',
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
  return `实操：${chapter.title.replace(/^第.+?章\s*/, '')}综合演练。以真实终端完成本章核心操作（${topics}）并逐条验证；录制为终端操作视频，命令与输出必须真实。`;
}

function buildChapterItems(chapter, platform = 'linux') {
  const items = chapter.units.map((unit) => ({
    title: unit.title,
    kind: 'explain',
    groupLabel: chapter.title,
    brief: explainBrief(chapter, unit, platform),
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

const platform = spec.platform === 'windows' ? 'windows' : 'linux';
const all = [];
for (const chapter of spec.chapters) {
  if (!chapter.code || !chapter.title || !Array.isArray(chapter.units)) {
    console.error(`章节缺字段: ${JSON.stringify(chapter)?.slice(0, 80)}`);
    process.exit(1);
  }
  const doc = buildChapterItems(chapter, platform);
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
const platformTag = platform === 'windows' ? '  platform=windows' : '';
console.log(
  `${moduleFile}  共 ${all.length} 条（讲解 ${explain} / 实操 ${all.length - explain}）${platformTag}`,
);
