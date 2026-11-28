#!/usr/bin/env node
/**
 * 逐条体检一门课的讲解课件：封面、五段式、代码块、问候语、平台污染、旁白。
 *
 * 只读：GET 课程详情 + GET 每个条目的 stage（一并触发排产泵，和页面轮询一样）。
 *
 * 用法：
 *   node check-deck.mjs --course course-…                     # 全部讲解条目
 *   node check-deck.mjs --course course-… --chapter 第1章      # 只查某一章
 *   node check-deck.mjs --course course-… --platform windows|linux|huawei|cisco   # 强制平台口径
 *   node check-deck.mjs --course course-… --json /tmp/d.json   # 明细落盘
 *
 * 退出码：0 全过；1 有不合格条目；2 用法错误。
 */
import { writeFileSync } from 'node:fs';

import { api, cookieOf, parseArgs, log } from './lib.mjs';

/** 五段式：任务描述 → 任务分析 → 任务实施 → 任务自评 → 任务拓展。 */
const SECTIONS = ['任务描述', '任务分析', '任务实施', '任务自评', '任务拓展'];

const GREETING = /大家好|各位同学|同学们好|同学好|欢迎来到|我是[^，。]{0,8}老师|这节课我们|今天我们来/;

/** 平台污染：Windows 课件里不该出现的 Linux 痕迹，反过来也一样。 */
const LINUX_TRACES = /\bDebian\b|\bUbuntu\b|\bCentOS\b|\bRocky\b|\bbookworm\b|root@|\/etc\/|\bapt(-get)?\s+|\bsystemctl\b|\bifconfig\b|\biproute2\b|\bnetstat\b|\bbash\b|\bnano\b/;
const WINDOWS_TRACES =
  /\bWindows\b|PS C:\\|Get-(WindowsFeature|ADUser|Service|NetIP)|New-ADUser|Install-WindowsFeature|dism\b|\bwmic\b|C:\\Windows|服务器管理器/;
/** Cisco IOS 与华为 VRP 互斥：一家课里出现另一家的命令/提示符就算污染。 */
const CISCO_TRACES =
  /\bCisco\b|\bIOS\b|show running-config|configure terminal|enable secret|no shutdown|write memory|\bswitchport\b|ip route \d|router ospf|ip access-list/;
const HUAWEI_TRACES =
  /\bVRP\b|\bHuawei\b|华为|system-view|display current-configuration|\bsysname\b|undo shutdown|\bsave\b.*配置|\[AR\d|\[SW\d|<AR\d|<SW\d|gigabitethernet0\/0\/\d/i;

const WINDOWS_MARKERS = /\bwindows\b|winsrv|powershell|active directory|\bad ds\b|域控|组策略|hyper-?v|bitlocker|\bntfs\b|\biis\b|\bgpo\b/i;
const HUAWEI_MARKERS = /\bvrp\b|华为|huawei|system-view|\bAR\d{2,4}\b|display current-configuration|\[AR\d|<AR\d|5700|5735|6120/i;
const CISCO_MARKERS = /\bcisco\b|\bIOS\b|SW1>|R1\(config|show running-config|configure terminal|switchport|packet tracer/i;

/** 命令样文本：Windows 动词-名词、PS 提示符、盘符提示符；以及常见 CMD 命令。 */
const COMMAND_LINE = new RegExp(
  [
    '(?:^|\\n)\\s*PS [A-Z]:\\\\?[^\\n>]*>',
    '(?:^|\\n)\\s*[A-Z]:\\\\[^\\n>]*>',
    '[A-Z][a-z]+-[A-Z][A-Za-z]+', // Get-NetIPConfiguration 之类
    '\\b(?:netsh|diskpart|dism|bcdedit|wmic|reg|icacls|net user|net localgroup|gpupdate|gpresult|dcdiag|nltest|robocopy|schtasks|wevtutil)\\b',
    '\\b(?:system-view|sysname|display current-configuration|display version|undo (?:shutdown|vlan)|port link-type|port default vlan|ip route-static|vlan batch|stelnet server enable)\\b',
    '(?:^|\\n)\\s*(?:<[A-Z]{2,4}\\d|\\[[A-Z]{2,4}\\d)',
  ].join('|'),
);

/** code 元素的文本：新版用 lines[].content，老版可能直接放 content。 */
function codeTextOf(element) {
  if (Array.isArray(element.lines)) return element.lines.map((line) => String(line?.content ?? '')).join('\n');
  if (typeof element.content === 'string') return element.content;
  if (typeof element.code === 'string') return element.code;
  return JSON.stringify(element.content ?? element.code ?? '');
}

/** 交互式示例：进会话、开图形/文本菜单这类，必须带 PS C:\> 提示符。 */
const INTERACTIVE = /\b(Enter-PSSession|New-PSSession|Get-Credential|mstsc|winrm\s+invoke)\b/i;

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

const squash = (text) => stripTags(text).replace(/\s+/g, ' ');

function sceneText(scene) {
  const elements = scene?.content?.canvas?.elements ?? [];
  const code = [];
  const prose = [];
  for (const element of elements) {
    if (element.type === 'code') {
      code.push(codeTextOf(element));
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
  return { code, prose };
}

function narrationText(scene) {
  const actions = Array.isArray(scene?.actions) ? scene.actions : [];
  return actions
    .filter((action) => action.type === 'speech' || typeof action.text === 'string')
    .map((action) => String(action.text ?? ''))
    .join('\n')
    .trim();
}

function detectPlatform(course, item) {
  const blob = [course?.title, course?.goal, item.title, item.groupLabel, item.brief]
    .filter(Boolean)
    .join('\n');
  // 顺序与 lib/course-desk/requirement.ts 的 detectRequirementPlatform 保持一致。
  if (HUAWEI_MARKERS.test(blob)) return 'huawei';
  if (CISCO_MARKERS.test(blob)) return 'cisco';
  return WINDOWS_MARKERS.test(blob) ? 'windows' : 'linux';
}

/** 其它平台痕迹的并集：网络设备课里 Linux/Windows/另一家厂商都算污染。 */
function foreignTraces(platform) {
  const join = (...patterns) => new RegExp(patterns.map((p) => p.source).join('|'), 'i');
  if (platform === 'windows') return LINUX_TRACES;
  if (platform === 'huawei') return join(LINUX_TRACES, WINDOWS_TRACES, CISCO_TRACES);
  if (platform === 'cisco') return join(LINUX_TRACES, WINDOWS_TRACES, HUAWEI_TRACES);
  return WINDOWS_TRACES;
}

function checkItem({ course, item, scenes, platform }) {
  const problems = [];
  const notes = [];
  const ordered = [...scenes].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  if (ordered.length === 0) return { problems: ['没有页面'], pageCount: 0 };

  // 封面：第一页标题，或第一页正文里出现条目标题的关键词。
  const cover = ordered[0];
  const coverText = [cover.title, ...sceneText(cover).prose, narrationText(cover)].join('\n');
  const titleKey = String(item.title)
    .replace(/^[\d.]+\s*/, '')
    .split(/[：:（(]/)[0]
    .trim();
  if (titleKey && !coverText.includes(titleKey)) {
    problems.push(`封面未体现条目标题「${titleKey}」`);
  }
  if (!narrationText(cover)) problems.push('封面没有旁白');

  // 五段式：页面标题优先，正文兜底。
  const titles = ordered.map((scene) => squash(scene.title));
  const bodyAll = ordered.map((scene) => squash(sceneText(scene).prose.join(' '))).join('\n');
  const missingSections = SECTIONS.filter(
    (section) => !titles.some((title) => title.includes(section)) && !bodyAll.includes(section),
  );
  if (missingSections.length > 0) problems.push(`缺五段式：${missingSections.join('/')}`);

  // 代码块：code 元素优先，命令样文本兜底（deck.ts 抽不到命令时命令落在正文里）。
  const codeElements = ordered.flatMap((scene) =>
    (scene.content?.canvas?.elements ?? []).filter((element) => element.type === 'code'),
  );
  const codeLanguages = [...new Set(codeElements.map((element) => String(element.language ?? '无')).filter(Boolean))];
  const codeText = codeElements.map(codeTextOf).join('\n');
  const textLines = ordered.flatMap((scene) => {
    const { prose } = sceneText(scene);
    return prose.join('\n').split('\n');
  });
  const commandLines = textLines.filter((line) => COMMAND_LINE.test(line));
  const hasPowerShellPrompt = /PS [A-Z]:\\|(?:^|\n)\s*[A-Z]:\\[^\n]*>/.test(`${codeText}\n${textLines.join('\n')}`);
  if (codeElements.length === 0 && commandLines.length === 0) {
    problems.push('没有代码块，也没有命令样文本');
  }
  if (platform === 'windows') {
    const foreignLanguages = codeLanguages.filter((language) => !/powershell|cmd|ps1|bat/i.test(language));
    if (foreignLanguages.length > 0) {
      problems.push(`代码块语言不是 powershell/cmd：${foreignLanguages.join(',')}`);
    }
    if (codeElements.length > 0 && !hasPowerShellPrompt) {
      if (INTERACTIVE.test(codeText)) problems.push('交互式示例缺 PS C:\\ 提示符');
      else notes.push('纯 cmdlet 清单（无提示符），按口径可接受');
    }
  }
  if (platform === 'huawei' || platform === 'cisco') {
    const wantLanguage = platform === 'huawei' ? /vrp|text|shell|^sh$/i : /cisco|cli|text/i;
    const foreignLanguages = codeLanguages.filter((language) => !wantLanguage.test(language));
    if (foreignLanguages.length > 0) {
      problems.push(
        `代码块语言不是 ${platform === 'huawei' ? 'vrp（或 text）' : 'cisco（或 cli）'}：${foreignLanguages.join(',')}`,
      );
    }
    const promptRe =
      platform === 'huawei'
        ? /(?:^|\n)\s*(?:<AR\d|<SW\d|<CE\d|\[~?\*?AR\d|\[~?\*?SW\d|\[~?\*?CE\d)/
        : /(?:^|\n)\s*(?:[A-Z]{1,4}\d)(?:\(config[^)]*\))?[>#]/;
    if (codeElements.length > 0 && !promptRe.test(codeText)) {
      problems.push(
        `命令块缺提示符：${platform === 'huawei' ? '<AR1> / [AR1] / <CE1> / [~CE1]' : '设备提示符（如 SW1# / R1# / R1(config)#）'}`,
      );
    }
  }

  // 旁白：每页都要有，且不能是问候开场。
  const silentPages = ordered.filter((scene) => !narrationText(scene)).map((scene) => scene.order);
  if (silentPages.length > 0) problems.push(`无旁白的页：${silentPages.join(',')}`);
  const narration = ordered.map((scene) => narrationText(scene)).join('\n');
  if (GREETING.test(squash(cover.title)) || GREETING.test(narration.slice(0, 120))) {
    problems.push('开场像问候语');
  }

  // 平台污染。
  const all = `${bodyAll}\n${codeText}\n${narration}`;
  const traces = foreignTraces(platform);
  const hits = [...new Set((all.match(new RegExp(traces.source, 'g')) ?? []).map((hit) => hit.trim()))];
  if (hits.length > 0) problems.push(`平台污染：${hits.slice(0, 6).join('、')}`);

  return {
    problems,
    notes,
    pageCount: ordered.length,
    pageTitles: titles,
    codeElements: codeElements.length,
    codeLanguages,
    commandLines: commandLines.length,
    powerShellPrompt: hasPowerShellPrompt,
    narrationChars: narration.length,
    silentPages,
  };
}

async function main() {
  const args = parseArgs();
  const courseId = typeof args.course === 'string' ? args.course : null;
  if (!courseId) {
    console.error('用法：node check-deck.mjs --course course-… [--chapter 第1章] [--platform windows|linux|auto] [--json out.json]');
    process.exit(2);
  }
  const cookie = cookieOf(args);
  const chapter = typeof args.chapter === 'string' ? args.chapter : null;
  const forced = typeof args.platform === 'string' ? args.platform : 'auto';

  const detail = await api(`/api/courses/${courseId}`, { cookie });
  const course = detail.course;
  const items = (detail.items ?? []).filter(
    (item) => item.kind === 'explain' && (!chapter || String(item.groupLabel ?? '').includes(chapter)),
  );
  log(`课程《${course?.title}》${chapter ? ` · ${chapter}` : ''} · 讲解条目 ${items.length} 条`);

  const rows = [];
  for (const item of items) {
    if (item.status !== 'ready' || !item.stageId) {
      rows.push({ title: item.title, group: item.groupLabel, status: item.status, skipped: true, problems: ['未产出'] });
      continue;
    }
    const stage = await api(`/api/stages/${item.stageId}`, { cookie });
    const scenes = stage.scenes ?? stage.stage?.scenes ?? [];
    const platform = forced === 'auto' ? detectPlatform(course, item) : forced;
    const result = checkItem({ course, item, scenes, platform });
    rows.push({ title: item.title, group: item.groupLabel, status: item.status, platform, ...result });
  }

  for (const row of rows) {
    const marks = row.skipped ? '…' : row.problems.length === 0 ? '✓' : '✗';
    const summary = row.skipped
      ? `未完成(${row.status})`
      : `${row.pageCount}页 代码块${row.codeElements} 命令文本${row.commandLines} 旁白${row.narrationChars}字`;
    console.log(`${marks} [${row.group}] ${row.title} — ${summary}`);
    for (const problem of row.problems) console.log(`    · ${problem}`);
  }

  const checked = rows.filter((row) => !row.skipped);
  const bad = checked.filter((row) => row.problems.length > 0);
  const pages = checked.reduce((sum, row) => sum + (row.pageCount ?? 0), 0);
  log(
    `合计：已产出 ${checked.length}/${rows.length} 条，合格 ${checked.length - bad.length} 条，页数 ${pages}，代码块 ${checked.reduce(
      (sum, row) => sum + (row.codeElements ?? 0),
      0,
    )} 个`,
  );

  if (typeof args.json === 'string') {
    writeFileSync(args.json, `${JSON.stringify({ courseId, chapter, rows }, null, 2)}\n`);
    log(`明细已写入 ${args.json}`);
  }
  process.exit(bad.length > 0 ? 1 : 0);
}

await main();
