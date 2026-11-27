#!/usr/bin/env node
/**
 * net-check.mjs —— Cisco IOS / 华为 VRP 讲解课件的「平台一致性」校验（QA / 出片前自检）
 *
 * 一门网络设备课里只允许出现一家的命令、提示符与版本口径。本脚本只读课程台公开接口：
 * GET /api/courses/:id 拿课程与条目，再 GET /api/stages/:stageId 拿每条讲解课件的页面，
 * 逐条扫描代码块、正文与旁白，输出机器可读 JSON（stdout）与人类摘要（stderr）。
 *
 *   node scripts/gs2026/verify/net-check.mjs --course course-wruUio6BhwTV
 *   node scripts/gs2026/verify/net-check.mjs --course course-hJi404zu6I0T --json /tmp/m4.json
 *   node scripts/gs2026/verify/net-check.mjs --course course-… --platform cisco --strict
 *
 * 退出码：0 通过（或只有 warning）；1 有 blocker（--strict 时 warning 也算）；2 用法/取数错误。
 *
 * 严重度口径（详见同目录 README.md）：
 *   blocker —— 别家厂商的命令/提示符/厂商名、Linux/Windows 痕迹、代码块语言不符、
 *              本家核心提示符或进入配置模式的命令在整门课里缺失、某条视频的命令块里没有任何本家提示符；
 *   warning —— 版本口径未出现、辅助命令缺失、模拟器口径与本项目 GNS3 2.2 不一致、
 *              代码块没标注语言、条目尚未产出。
 *
 * Cookie 来自 --cookie 或 COURSE_DESK_COOKIE（浏览器 Application → Cookies → anonymous_id），
 * 必须与该课程 owner 一致，否则接口一律 404。--base 或 COURSE_DESK_BASE 指定课程台地址。
 *
 * 为方便 QA 单独拷走，本脚本不 import 仓库里的其它模块（与 lab-baseline.mjs 一致）。
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const DEFAULTS = {
  base: process.env.COURSE_DESK_BASE?.trim() || 'http://127.0.0.1:3000',
  course: '',
  cookie: '',
  platform: 'auto',
  chapter: '',
  json: '',
  strict: false,
  allowFail: false,
};

const USAGE = `用法: node scripts/gs2026/verify/net-check.mjs --course <courseId> [选项]

  --course <id>       必填，课程台课程 id（course-…）
  --platform <p>      auto|cisco|huawei，默认 auto（按课程标题/目标判，判不出报错）
  --chapter <关键字>  只查某一章（按条目 groupLabel 子串过滤）
  --cookie <cookie>   anonymous_id=…；缺省读 COURSE_DESK_COOKIE
  --base <url>        课程台地址，默认 ${DEFAULTS.base}
  --json <file>       额外把报告写到文件
  --strict            warning 也返回退出码 1（CI 用）
  --allow-fail        有 blocker 也返回 0（QA 汇总时用）
  --selftest          不连课程台，用内置样例自测规则表（含 Cisco 12.4 实拍用例）
  -h, --help          显示本帮助`;

/* ------------------------------------------------------------------ *
 * 平台规则：每家的提示符、必备命令、版本口径与「别家痕迹」。
 * 规则只用于网络设备课；Linux/Windows 课由 check-deck.mjs 负责。
 * ------------------------------------------------------------------ */

/**
 * 命令行的前缀：行首可带一个提示符（`<AR1>`、`[R1-GigabitEthernet0/0/0]`、`SW1(config)#`），
 * `save` / `quit` / `enable` 这类短命令因此必须按「行首 + 可选提示符」判，
 * 不能只认 `<AR1>save`——模型常写成 `[R1] save`。
 */
const PROMPT_PREFIX = String.raw`(?:^|\n)\s*(?:<[^>\n]+>|\[[^\]\n]+\]|[A-Za-z][\w()./-]*[>#])?\s*`;
const lineCommand = (command) => new RegExp(`${PROMPT_PREFIX}${command}(?=\\s|$|\\n)`);
/** 否定句标记：出现这些词的同一行是在「禁止」某写法，不能当成真的用了它。 */
const NEGATED_LINE = /不使用|不用|不要|不许|不得|禁止|避免|替代|而非|不支持|别用/;

const PLATFORM_RULES = {
  cisco: {
    label: 'Cisco IOS',
    language: /^(?:cisco|ios)$/i,
    languageText: 'cisco',
    languageHint: 'language: cisco',
    version:
      /IOSv[\s-]*15\.2|\bvIOS-L2\b|\bc3725\b|Cisco\s+IOS\s*(?:12\.4|15\.2)|\bIOS\s*(?:12\.4|15\.2)\b|\bVersion\s+(?:12\.4|15\.2)\(\d+\)/i,
    versionText: 'Cisco IOS（dynamips c3725 12.4 / vIOS-L2 15.2）',
    /** 本家提示符：按形状判（设备名另有一条 warning），整门课里至少各出现一次。 */
    prompts: [
      { id: 'SW1>', re: /(?:^|\n)\s*[A-Za-z][\w.-]*[A-Za-z0-9]>/ },
      { id: 'SW1#', re: /(?:^|\n)\s*[A-Za-z][\w.-]*[A-Za-z0-9]#/ },
      { id: 'SW1(config)#', re: /(?:^|\n)\s*[A-Za-z][\w.-]*\(config[^)]*\)#/ },
    ],
    /** 进入配置模式/保存配置这类「必须出现」的命令。 */
    requiredCommands: [
      { id: 'enable', label: 'enable', re: lineCommand('enable') },
      {
        id: 'configure terminal',
        label: 'configure terminal',
        re: lineCommand('configure\\s+terminal'),
      },
      { id: 'show running-config', label: 'show running-config', re: /\bshow\s+running-config\b/ },
      {
        id: 'write memory',
        label: 'write memory',
        re: /\bwrite\s+memory\b|\bcopy\s+running-config\s+startup-config\b/,
      },
    ],
    /** 别家厂商痕迹：出现即 blocker。 */
    forbidden: [
      { id: 'system-view', re: /\bsystem-view\b/i, why: '华为 VRP 的 system-view' },
      {
        id: 'display current-configuration',
        re: /\bdisplay\s+(?:current|saved)-configuration\b/i,
        why: '华为 VRP 的 display 配置命令',
      },
      { id: 'huawei', re: /\bHuawei\b|华为/i, why: '华为厂商名' },
      { id: 'ar-prompt', re: /<AR\d|\[AR\d/i, why: '华为设备提示符 <AR1> / [AR1]' },
      { id: 'sysname', re: /\bsysname\b/i, why: '华为 VRP 的 sysname' },
      { id: 'undo', re: /\bundo\s+(?:shutdown|vlan|port)\b/i, why: '华为 VRP 的 undo 写法' },
      { id: 'port-link-type', re: /\bport\s+link-type\b/i, why: '华为 VRP 的 port link-type' },
      {
        id: 'interface-huawei',
        re: /\[[A-Z]{2,4}\d+-GigabitEthernet/i,
        why: '华为接口视图提示符 [AR1-GigabitEthernet0/0/0]',
      },
      {
        id: 'iol',
        re: /\bIOL\b/,
        // 「IOL 一律不用」这类否定句是在禁止这些镜像，不算环境写错。
        ignoreLineWith: NEGATED_LINE,
        why: 'IOL 镜像（本项目 Cisco 实验环境只用 GNS3 2.2 的 dynamips c3725 与 vIOS-L2）',
      },
      {
        id: 'csr',
        re: /\bCSR\b|\bCSR\d{3,4}v?\b/i,
        ignoreLineWith: NEGATED_LINE,
        why: 'CSR 路由器（本项目 Cisco 实验环境只用 GNS3 2.2 的 dynamips c3725 与 vIOS-L2）',
      },
      {
        id: 'ios-xe',
        re: /\bIOS[\s-]?XE\b/i,
        ignoreLineWith: NEGATED_LINE,
        why: 'IOS-XE 版本（本项目 Cisco 实验环境是 IOS 12.4 / 15.2）',
      },
    ],
  },
  huawei: {
    label: '华为 VRP',
    language: /^vrp$/i,
    languageText: 'vrp',
    languageHint: 'language: vrp',
    version: /VRP\s*V?300R0\d{2}|V300R0\d{2}/i,
    versionText: '华为 VRP V300R022',
    prompts: [
      { id: '<AR1>', re: /(?:^|\n)\s*<[^>\n]+>/ },
      { id: '[AR1]', re: /(?:^|\n)\s*\[[A-Za-z][^\]\n-]*\]/ },
      {
        id: '[AR1-GigabitEthernet0/0/0]',
        re: /(?:^|\n)\s*\[[^\]\n]+-GigabitEthernet\d+\/\d+\/\d+\]/,
      },
    ],
    requiredCommands: [
      { id: 'system-view', label: 'system-view', re: lineCommand('system-view') },
      {
        id: 'display current-configuration',
        label: 'display current-configuration',
        re: /\bdisplay\s+current-configuration\b/,
      },
      { id: 'save', label: 'save', re: lineCommand('save') },
      { id: 'quit', label: 'quit', re: lineCommand('quit') },
    ],
    forbidden: [
      {
        id: 'configure terminal',
        re: /\bconfigure\s+terminal\b/i,
        why: 'Cisco IOS 的 configure terminal',
      },
      { id: 'write memory', re: /\bwrite\s+memory\b/i, why: 'Cisco IOS 的 write memory' },
      {
        id: 'show running-config',
        re: /\bshow\s+running-config\b/i,
        why: 'Cisco IOS 的 show running-config',
      },
      { id: 'cisco', re: /\bCisco\b|思科/, why: 'Cisco 厂商名' },
      { id: 'iosv', re: /\bIOSv?\b|\bIOS-XE\b/, why: 'Cisco IOS 版本口径' },
      {
        id: 'cisco-prompt',
        re: /(?:^|\n)\s*[A-Z]{2,3}\d(?:\(config[^)]*\))?[>#]/,
        why: 'Cisco 提示符 SW1# / SW1(config)# / R1>',
      },
      { id: 'switchport', re: /\bswitchport\b/i, why: 'Cisco IOS 的 switchport' },
      { id: 'no shutdown', re: /\bno\s+shutdown\b/i, why: 'Cisco IOS 的 no shutdown' },
      { id: 'hostname', re: /(?:^|\n)\s*hostname\b/i, why: 'Cisco IOS 的 hostname' },
    ],
  },
};

/** 两家都不能沾的操作系统痕迹。 */
const OS_FORBIDDEN = [
  {
    id: 'linux',
    re: /\bDebian\b|\bUbuntu\b|\bCentOS\b|\bRocky\b|\bbookworm\b|\btrixie\b|root@/i,
    why: 'Linux 痕迹（发行版/root@）',
  },
  {
    id: 'windows',
    re: /PowerShell|Windows\s+Server|PS\s+[A-Z]:\\/i,
    why: 'Windows 痕迹（PowerShell / Windows Server）',
  },
];

/** 中性代码块语言：主机提示符、回显、纯文本，既不是本家命令也不是别家痕迹。 */
const NEUTRAL_LANGUAGE = /^(?:text|plaintext|txt|output)$/i;

/** 模拟器口径：本项目统一 GNS3 2.2，出现别的模拟器只算 warning。 */
const SIMULATOR = /eNSP|EVE-NG|Packet\s+Tracer/i;
const PROJECT_SIMULATOR = /GNS3/i;

/* ------------------------------------------------------------------ *
 * 取数与文本抽取
 * ------------------------------------------------------------------ */
function parseArgs(argv) {
  const opts = { ...DEFAULTS };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => {
      const v = argv[i + 1];
      if (v === undefined) throw new Error(`参数 ${a} 缺少取值`);
      i += 1;
      return v;
    };
    if (a === '--course') opts.course = next();
    else if (a === '--platform') opts.platform = next();
    else if (a === '--chapter') opts.chapter = next();
    else if (a === '--cookie') opts.cookie = next();
    else if (a === '--base') opts.base = next();
    else if (a === '--json') opts.json = next();
    else if (a === '--strict') opts.strict = true;
    else if (a === '--allow-fail') opts.allowFail = true;
    else if (a === '--selftest') opts.selftest = true;
    else if (a === '-h' || a === '--help') {
      console.log(USAGE);
      process.exit(0);
    } else throw new Error(`未知参数 ${a}`);
  }
  if (opts.selftest) return opts;
  if (!opts.course) throw new Error('缺少 --course');
  if (!['auto', 'cisco', 'huawei'].includes(opts.platform)) {
    throw new Error('--platform 只接受 auto|cisco|huawei');
  }
  opts.cookie = opts.cookie || process.env.COURSE_DESK_COOKIE?.trim() || '';
  if (!opts.cookie) {
    throw new Error('缺少 Cookie：传 --cookie "anonymous_id=…" 或设 COURSE_DESK_COOKIE');
  }
  opts.base = opts.base.replace(/\/+$/, '');
  return opts;
}

async function api(base, path, cookie) {
  const res = await fetch(`${base}${path}`, { headers: { cookie }, cache: 'no-store' });
  const text = await res.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = { raw: text };
  }
  if (!res.ok) {
    const message = payload?.error?.message || payload?.error || res.statusText;
    throw new Error(`GET ${path} → ${res.status}: ${message}`);
  }
  return payload;
}

const stripTags = (html) =>
  String(html ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[ \t]+/g, ' ')
    .trim();

/** code 元素的文本：新版用 lines[].content，老版可能直接放 content/code。 */
function codeTextOf(element) {
  if (Array.isArray(element.lines))
    return element.lines.map((line) => String(line?.content ?? '')).join('\n');
  if (typeof element.content === 'string') return element.content;
  if (typeof element.code === 'string') return element.code;
  return '';
}

/** 一页里的代码块与文字。代码块单独收，正文与旁白合并进 text。 */
function readScene(scene) {
  const elements = scene?.content?.canvas?.elements ?? [];
  const codes = [];
  const prose = [];
  for (const element of elements) {
    if (element.type === 'code') {
      codes.push({ language: String(element.language ?? '').trim(), text: codeTextOf(element) });
      continue;
    }
    if (typeof element.content === 'string') prose.push(stripTags(element.content));
    else if (typeof element.content === 'object' && element.content) {
      for (const value of Object.values(element.content)) {
        if (typeof value === 'string') prose.push(stripTags(value));
        else if (Array.isArray(value)) {
          for (const cell of value) prose.push(stripTags(cell));
        }
      }
    }
  }
  const actions = Array.isArray(scene?.actions) ? scene.actions : [];
  const narration = actions
    .filter((action) => action.type === 'speech' || typeof action.text === 'string')
    .map((action) => String(action.text ?? ''))
    .join('\n');
  return { codes, text: [...prose, narration].filter(Boolean).join('\n') };
}

/** 按平台的提示符/命令/禁止项逐条判，返回 { blockers, seen }。 */
function scanText({ platform, codeText, proseText }) {
  const rules = PLATFORM_RULES[platform];
  const blockers = [];
  const seen = { prompts: [], commands: [], devices: [] };
  const all = `${codeText}\n${proseText}`;

  for (const rule of [...rules.forbidden, ...OS_FORBIDDEN]) {
    const hit = rule.ignoreLineWith
      ? all.split('\n').some((line) => rule.re.test(line) && !rule.ignoreLineWith.test(line))
      : rule.re.test(all);
    if (hit) {
      blockers.push(`出现${rule.why || rule.id}（${rule.id}）`);
    }
  }
  for (const prompt of rules.prompts) {
    if (prompt.re.test(codeText)) seen.prompts.push(prompt.id);
  }
  for (const command of rules.requiredCommands) {
    if (command.re.test(codeText)) seen.commands.push(command.label);
  }
  seen.devices = deviceNamesIn(codeText);
  return { blockers, seen };
}

/** 代码块里出现的设备名（从 `<R1>`、`[R1-GigabitEthernet0/0/0]`、`SW1(config)#` 里取）。 */
function deviceNamesIn(codeText) {
  const names = new Set();
  const token = /<([^>\n]+)>|\[([^\]\n]+)\]|(?:^|\n)\s*([A-Za-z][\w()./-]*)[>#]/g;
  for (const match of codeText.matchAll(token)) {
    const raw = match[1] ?? match[2] ?? match[3] ?? '';
    const base = String(raw).split(/[-(\s]/)[0];
    if (/^[A-Z]{1,3}\d+$/.test(base)) names.add(base);
  }
  return [...names];
}

/** 本课约定的设备名（从条目 brief / 课程目标里取，如 AR1/AR2/SW1/SW2）。 */
function expectedDeviceNames(blob) {
  const names = new Set();
  for (const match of blob.matchAll(/(?<![\w-])(?:AR|SW|R|S)\d{1,2}(?![\w])/g)) names.add(match[0]);
  return names;
}

/** 课程级判定：整门课必须覆盖本家核心提示符与关键命令；版本口径缺失只记 warning。 */
function courseFindings({ platform, courseBlob, producedCodeText }) {
  const rules = PLATFORM_RULES[platform];
  const findings = [];
  const missingPrompts = rules.prompts
    .filter((prompt) => !prompt.re.test(producedCodeText))
    .map((p) => p.id);
  if (missingPrompts.length === rules.prompts.length) {
    findings.push({
      id: 'prompts.missing',
      severity: 'blocker',
      message: `整门课没有 ${rules.label} 的提示符（${rules.prompts.map((p) => p.id).join(' / ')}）`,
    });
  } else if (missingPrompts.length > 0) {
    findings.push({
      id: 'prompts.partial',
      severity: 'warning',
      message: `提示符只覆盖了一部分，缺 ${missingPrompts.join(' / ')}`,
    });
  }

  const missingCommands = rules.requiredCommands.filter(
    (command) => !command.re.test(producedCodeText),
  );
  const modeCommand = platform === 'cisco' ? 'configure terminal' : 'system-view';
  const missingMode = missingCommands.find((command) => command.label === modeCommand);
  if (missingMode) {
    findings.push({
      id: 'commands.mode',
      severity: 'blocker',
      message: `整门课没有 ${modeCommand}（进入配置/系统视图的命令）`,
    });
  }
  const otherMissing = missingCommands.filter((command) => command.label !== modeCommand);
  if (otherMissing.length > 0) {
    findings.push({
      id: 'commands.partial',
      severity: 'warning',
      message: `关键命令不全，缺 ${otherMissing.map((command) => command.label).join(' / ')}`,
    });
  }

  if (rules.version.test(`${courseBlob}\n${producedCodeText}`)) {
    findings.push({
      id: 'version.ok',
      severity: 'info',
      message: `版本口径出现：${rules.versionText}`,
    });
  } else {
    findings.push({
      id: 'version.missing',
      severity: 'warning',
      message: `没有出现版本口径「${rules.versionText}」（课件/条目 brief 都没写）`,
    });
  }

  if (SIMULATOR.test(courseBlob)) {
    const hits = [...new Set(courseBlob.match(SIMULATOR) ?? [])];
    findings.push({
      id: 'simulator',
      severity: 'warning',
      message: `环境口径提到 ${hits.join(' / ')}，本项目统一 GNS3 2.2`,
    });
  } else if (!PROJECT_SIMULATOR.test(courseBlob)) {
    findings.push({
      id: 'simulator.missing',
      severity: 'warning',
      message: '整门课没提到 GNS3 2.2（实验环境口径缺失）',
    });
  }

  return findings;
}

/* ------------------------------------------------------------------ *
 * 自测：不连课程台，用内置样例校验规则表本身（--selftest）。
 * 重点是 Cisco 的两套镜像口径——dynamips c3725 只有 IOS 12.4，
 * `show version` 的 "Version 12.4(15)T14" 必须算版本口径达标；
 * IOL / CSR / IOS-XE 才是要拦的错环境。
 * ------------------------------------------------------------------ */
const SELFTEST_CASES = [
  {
    name: 'Cisco 12.4 实拍（dynamips c3725，show version 12.4(15)T14）',
    platform: 'cisco',
    expectBlockers: [],
    expectVersion: true,
    codeText: [
      'SW1>enable',
      'SW1#show version',
      'Cisco IOS Software, C3725 Software (C3725-ADVENTERPRISEK9-M), Version 12.4(15)T14, RELEASE SOFTWARE (fc2)',
      'SW1#configure terminal',
      'SW1(config)#interface GigabitEthernet0/1',
      'SW1(config-if)#switchport mode trunk',
      'SW1(config-if)#exit',
      'SW1(config)#exit',
      'SW1#show running-config',
      'SW1#write memory',
    ].join('\n'),
  },
  {
    name: 'Cisco 15.2 实拍（vIOS-L2，show version 15.2(2)T）',
    platform: 'cisco',
    expectBlockers: [],
    expectVersion: true,
    codeText: [
      'SW1>enable',
      'SW1#show version',
      'Cisco IOS Software, IOSv Software (VIOS-ADVENTERPRISEK9-M), Version 15.2(2)T, RELEASE SOFTWARE (fc1)',
      'SW1#configure terminal',
      'SW1(config)#exit',
      'SW1#show running-config',
      'SW1#write memory',
    ].join('\n'),
  },
  {
    name: 'Cisco 环境写成 IOS-XE（应拦）',
    platform: 'cisco',
    expectBlockers: ['ios-xe'],
    expectVersion: false,
    codeText: [
      'SW1#show version',
      'Cisco IOS XE Software, Version 17.03.04',
      'SW1#show running-config',
    ].join('\n'),
  },
  {
    name: 'Cisco 环境写成 IOL（应拦）',
    platform: 'cisco',
    expectBlockers: ['iol'],
    expectVersion: false,
    codeText: [
      'SW1#show version',
      'Cisco IOS Software, Linux Software (I86BI_LINUXL2-ADVENTERPRISEK9-M), Version 15.2(CML_NIGHTLY_20190425)',
      '本课实验环境使用 GNS3 的 IOL 镜像搭建二层交换网络',
    ].join('\n'),
  },
  {
    name: 'Cisco 环境写成 CSR（应拦）',
    platform: 'cisco',
    expectBlockers: ['csr'],
    expectVersion: false,
    codeText: ['SW1#show version', 'CSR1000v 路由器（虚拟路由器）', 'SW1#show running-config'].join(
      '\n',
    ),
  },
  {
    name: 'Cisco 课件里写「IOL / CSR / IOS-XE 一律不用」（否定句不算污染）',
    platform: 'cisco',
    expectBlockers: [],
    expectVersion: true,
    codeText: [
      'SW1#show version',
      'Cisco IOS Software, C3725 Software (C3725-ADVENTERPRISEK9-M), Version 12.4(15)T14, RELEASE SOFTWARE (fc2)',
      '实验环境：GNS3 2.2 的 dynamips c3725 与 vIOS-L2；IOL、CSR、IOS-XE 一律不用。',
      'SW1#show running-config',
    ].join('\n'),
  },
  {
    name: '华为 V300R022（版本口径达标）',
    platform: 'huawei',
    expectBlockers: [],
    expectVersion: true,
    codeText: [
      '<AR1>system-view',
      '[AR1]display version',
      'VRP (R) software, Version 5.170 (AR6120 V300R022C00SPC100)',
      '[AR1]quit',
      '<AR1>display current-configuration',
      '<AR1>save',
    ].join('\n'),
  },
  {
    name: '华为课件混入 Cisco 命令（应拦）',
    platform: 'huawei',
    expectBlockers: ['configure terminal'],
    expectVersion: false,
    codeText: ['<AR1>system-view', '[AR1]sysname AR1', '[AR1]configure terminal'].join('\n'),
  },
];

function runSelftest() {
  const results = [];
  for (const testCase of SELFTEST_CASES) {
    const scan = scanText({
      platform: testCase.platform,
      codeText: testCase.codeText,
      proseText: '',
    });
    const findings = courseFindings({
      platform: testCase.platform,
      courseBlob: testCase.codeText,
      producedCodeText: testCase.codeText,
    });
    const blockerIds = scan.blockers.map(
      (line) => /\uff08([^\uff09]+)\uff09$/.exec(line)?.[1] ?? line,
    );
    const problems = [];
    for (const want of testCase.expectBlockers) {
      if (!blockerIds.includes(want)) {
        problems.push(`应报 blocker ${want}，实际 ${blockerIds.join(' / ') || '无'}`);
      }
    }
    for (const id of blockerIds) {
      if (!testCase.expectBlockers.includes(id)) problems.push(`误报 blocker ${id}`);
    }
    const versionOk = findings.some((finding) => finding.id === 'version.ok');
    if (testCase.expectVersion && !versionOk) problems.push('应认到版本口径，实际 version.missing');
    if (!testCase.expectVersion && versionOk) problems.push('不应认到版本口径');
    results.push({
      name: testCase.name,
      platform: testCase.platform,
      ok: problems.length === 0,
      problems,
    });
  }

  const failed = results.filter((result) => !result.ok);
  for (const result of results) {
    console.error(`${result.ok ? '  \u2713' : '  \u2717'} [${result.platform}] ${result.name}`);
    for (const problem of result.problems) console.error(`      ${problem}`);
  }
  const summary = {
    tool: 'gs2026-net-check-selftest',
    total: results.length,
    passed: results.length - failed.length,
    failed: failed.length,
    verdict: failed.length === 0 ? 'pass' : 'fail',
    cases: results,
  };
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  console.error(
    failed.length === 0
      ? `自测通过：${results.length}/${results.length}`
      : `自测失败：${failed.length}/${results.length}`,
  );
  return failed.length === 0 ? 0 : 1;
}

/* ------------------------------------------------------------------ *
 * 主流程
 * ------------------------------------------------------------------ */
async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(String(err.message));
    console.error(USAGE);
    process.exit(2);
  }

  if (opts.selftest) {
    process.exit(runSelftest());
  }

  let detail;
  try {
    detail = await api(opts.base, `/api/courses/${opts.course}`, opts.cookie);
  } catch (err) {
    console.error(`读取课程失败：${err.message}`);
    process.exit(2);
  }

  const course = detail.course ?? {};
  const allItems = detail.items ?? [];
  const courseBlob = [course.title, course.goal, ...allItems.map((item) => item.brief)]
    .filter(Boolean)
    .join('\n');

  let platform = opts.platform;
  let platformSource = 'flag';
  if (platform === 'auto') {
    // 只看标题与课程目标：brief 里常写着「不要出现 Cisco 的 …」这类反例，不能拿来判平台。
    const head = `${course.title ?? ''}\n${course.goal ?? ''}`;
    if (/\bhuawei\b|华为|\bVRP\b/i.test(head)) platform = 'huawei';
    else if (/\bcisco\b|思科|\bIOSv?\b/i.test(head)) platform = 'cisco';
    else {
      console.error(
        `判不出平台：课程标题/目标里没有 Cisco IOS 或华为 VRP 的痕迹，请用 --platform cisco|huawei 指定。`,
      );
      process.exit(2);
    }
    platformSource = 'auto';
  }

  const scoped = allItems.filter(
    (item) => !opts.chapter || String(item.groupLabel ?? '').includes(opts.chapter),
  );

  const rows = [];
  const expectedDevices = expectedDeviceNames(courseBlob);
  let producedCodeText = '';
  for (const item of scoped) {
    const row = {
      id: item.id,
      title: item.title,
      group: item.groupLabel,
      kind: item.kind,
      status: item.status,
      stageId: item.stageId ?? null,
      produced: false,
      pageCount: 0,
      codeBlocks: 0,
      languages: [],
      prompts: [],
      commands: [],
      devices: [],
      blockers: [],
      warnings: [],
    };

    if (!item.stageId || item.status !== 'ready') {
      row.warnings.push(`未产出（status=${item.status}），本次只扫 brief`);
      if (SIMULATOR.test(String(item.brief ?? ''))) {
        row.warnings.push(
          `brief 提到 ${[...new Set(String(item.brief).match(SIMULATOR) ?? [])].join(' / ')}，本项目统一 GNS3 2.2`,
        );
      }
      rows.push(row);
      continue;
    }

    let stage;
    try {
      stage = await api(opts.base, `/api/stages/${item.stageId}`, opts.cookie);
    } catch (err) {
      row.blockers.push(`读取课件失败：${err.message}`);
      rows.push(row);
      continue;
    }
    const scenes = (stage.scenes ?? stage.stage?.scenes ?? [])
      .slice()
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    row.produced = true;
    row.pageCount = scenes.length;

    const codes = [];
    const proseParts = [];
    for (const scene of scenes) {
      const { codes: sceneCodes, text } = readScene(scene);
      codes.push(...sceneCodes);
      if (text) proseParts.push(text);
    }
    const codeText = codes.map((code) => code.text).join('\n');
    const proseText = proseParts.join('\n');
    producedCodeText += `\n${codeText}`;

    row.codeBlocks = codes.length;
    row.languages = [...new Set(codes.map((code) => code.language || '（未标注）'))];

    const scan = scanText({ platform, codeText, proseText });
    row.blockers.push(...scan.blockers);
    row.prompts = scan.seen.prompts;
    row.commands = scan.seen.commands;
    row.devices = scan.seen.devices;
    const offSpec = scan.seen.devices.filter(
      (name) => expectedDevices.size > 0 && !expectedDevices.has(name),
    );
    if (offSpec.length > 0) {
      row.warnings.push(
        `提示符设备名 ${offSpec.map((name) => `<${name}>/[${name}]`).join('、')} 不在本课约定（${[...expectedDevices].join(' / ')}）内`,
      );
    }

    if (codes.length === 0) {
      row.warnings.push('课件没有代码块（命令落在正文里，无法用代码块语言判定）');
    } else {
      const rules = PLATFORM_RULES[platform];
      const foreign = row.languages.filter((language) => !rules.language.test(language));
      const unlabeled = foreign.filter((language) => language === '（未标注）');
      const neutral = foreign.filter((language) => NEUTRAL_LANGUAGE.test(language));
      const wrong = foreign.filter(
        (language) => language !== '（未标注）' && !NEUTRAL_LANGUAGE.test(language),
      );
      if (wrong.length > 0) {
        row.blockers.push(
          `代码块语言不符合平台：${wrong.join('、')}（应为 ${rules.languageHint}；主机提示符/回显类代码块用 text）`,
        );
      }
      if (neutral.length > 0) {
        row.warnings.push(
          `有代码块用 ${neutral.join('、')} 兜底（确认是主机提示符或回显，不是命令）`,
        );
      }
      if (unlabeled.length > 0) {
        row.warnings.push(`有代码块没标语言（应为 ${rules.languageHint}）`);
      }
      if (row.prompts.length === 0) {
        row.blockers.push(
          `命令块里没有任何 ${PLATFORM_RULES[platform].label} 提示符（应为 ${PLATFORM_RULES[platform].prompts.map((p) => p.id).join(' / ')}）`,
        );
      }
    }

    rows.push(row);
  }

  const courseLevel = courseFindings({ platform, courseBlob, producedCodeText });
  const blockerCount =
    rows.reduce((sum, row) => sum + row.blockers.length, 0) +
    courseLevel.filter((f) => f.severity === 'blocker').length;
  const warningCount =
    rows.reduce((sum, row) => sum + row.warnings.length, 0) +
    courseLevel.filter((f) => f.severity === 'warning').length;
  const producedRows = rows.filter((row) => row.produced);

  const report = {
    tool: 'gs2026-net-check',
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    base: opts.base,
    courseId: opts.course,
    courseTitle: course.title ?? '',
    platform,
    platformLabel: PLATFORM_RULES[platform].label,
    platformSource,
    standard: {
      version: PLATFORM_RULES[platform].versionText,
      language: PLATFORM_RULES[platform].languageText,
      prompts: PLATFORM_RULES[platform].prompts.map((prompt) => prompt.id),
      commands: PLATFORM_RULES[platform].requiredCommands.map((command) => command.label),
      forbidden: [...PLATFORM_RULES[platform].forbidden, ...OS_FORBIDDEN].map((rule) => rule.id),
    },
    summary: {
      items: rows.length,
      produced: producedRows.length,
      skipped: rows.length - producedRows.length,
      pages: producedRows.reduce((sum, row) => sum + row.pageCount, 0),
      blockers: blockerCount,
      warnings: warningCount,
      verdict: blockerCount === 0 ? 'pass' : 'fail',
    },
    courseFindings: courseLevel,
    items: rows,
  };

  const json = `${JSON.stringify(report, null, 2)}\n`;
  process.stdout.write(json);
  if (opts.json) {
    writeFileSync(resolve(opts.json), json, 'utf8');
    console.error(`已写入 ${resolve(opts.json)}`);
  }

  /* ---------------- 人类摘要（stderr） ---------------- */
  const bar = '─'.repeat(60);
  const mark = (row) =>
    row.blockers.length > 0 ? '✗' : row.warnings.length > 0 ? '!' : row.produced ? '✓' : '…';
  console.error(bar);
  console.error(`平台一致性校验  ${course.title ?? opts.course}`);
  console.error(
    `  ${opts.course} · 平台 ${PLATFORM_RULES[platform].label}（${platformSource === 'auto' ? '自动判定' : '命令行指定'}）`,
  );
  console.error(bar);
  for (const row of rows) {
    const summary = row.produced
      ? `${row.pageCount}页 ${row.codeBlocks}代码块 ${row.languages.join(',') || '—'}${
          row.prompts.length ? ` · ${row.prompts.join(' ')}` : ''
        }`
      : `未产出(${row.status})`;
    console.error(`${mark(row)} [${row.group ?? ''}] ${row.title} — ${summary}`);
    for (const problem of row.blockers) console.error(`    ⛔ ${problem}`);
    for (const problem of row.warnings) console.error(`    ⚠ ${problem}`);
  }
  console.error(bar);
  for (const finding of courseLevel) {
    const prefix =
      finding.severity === 'blocker' ? '⛔' : finding.severity === 'warning' ? '⚠' : '·';
    if (finding.severity === 'info') continue;
    console.error(`${prefix} 课程级 ${finding.id}：${finding.message}`);
  }
  console.error(
    `合计：条目 ${report.summary.items}（已产出 ${report.summary.produced} / 未产出 ${report.summary.skipped}）· 页面 ${report.summary.pages} · blockers ${blockerCount} · warnings ${warningCount}`,
  );
  const failed = blockerCount > 0 || (opts.strict && warningCount > 0);
  console.error(failed ? '结论：平台口径不一致 ❌' : '结论：平台口径一致 ✅');
  console.error(bar);

  process.exit(failed && !opts.allowFail ? 1 : 0);
}

main().catch((err) => {
  console.error(`校验失败：${err?.stack || err?.message || err}`);
  process.exit(2);
});
