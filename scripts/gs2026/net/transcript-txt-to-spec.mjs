#!/usr/bin/env node
// 把 infra 产出的 `docs/gs2026/net/transcripts/cisco-chN.txt`（真机回放文本）解析成
// terminal-video/render.mjs 的回放 spec。
//
// 文本格式：
//   ## [R1] ch1 Cisco IOS 命令行基础与设备管理
//   R1# terminal length 0
//   R1#
//   R1# show version
//   Cisco IOS Software, ...
//   R1#
//
// 用法：
//   node scripts/gs2026/net/transcript-txt-to-spec.mjs \
//     --in docs/gs2026/net/transcripts/cisco-ch1.txt \
//     --chapter "第1章 网络基础与仿真环境" --title "M3 第1章 实操：网络基础与仿真环境综合演练" \
//     --badge "Cisco IOS · EVE-NG 真机回放" --bar "R1 · c3725 · IOS 12.4(15)T14" \
//     --out docs/gs2026/net-captures/cisco-ch1/spec.json
//   可选：--node R1（只要某台设备）、--max-output-lines 18（每条输出截断，默认 18）

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../../..');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (!t.startsWith('--')) continue;
    const eq = t.indexOf('=');
    if (eq > 0) {
      out[t.slice(2, eq)] = t.slice(eq + 1);
      continue;
    }
    const k = t.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[k] = true;
    else {
      out[k] = next;
      i += 1;
    }
  }
  return out;
}

const PROMPT_RE = /^([A-Za-z][\w.-]{0,20})(\([^)]*\))?([>#])\s?(.*)$/;

/** 依据命令流推导 IOS 提示符（transcript 里统一记成 `<node>#`，配置态需还原）。 */
const SUB_MODES = [
  [/^interface\s+/i, 'config-if'],
  [/^router\s+(ospf|bgp|eigrp|rip)\b/i, 'config-router'],
  [/^line\s+(con|vty|aux)/i, 'config-line'],
  [/^vlan\s+\d+/i, 'config-vlan'],
  [/^ip\s+dhcp\s+pool\b/i, 'config-dhcp'],
  [/^ip\s+access-list\s+extended\b/i, 'config-ext-nacl'],
  [/^ip\s+access-list\s+standard\b/i, 'config-std-nacl'],
];

function derivePrompts(steps) {
  let mode = 'priv';
  const out = [];
  for (const step of steps) {
    const node = step.node || 'R1';
    const cmd = step.cmd.trim();
    const suffix = { 'user': '', 'priv': '', 'config': '(config)', 'config-if': '(config-if)', 'config-router': '(config-router)', 'config-line': '(config-line)', 'config-vlan': '(config-vlan)', 'config-dhcp': '(config-dhcp)', 'config-ext-nacl': '(config-ext-nacl)', 'config-std-nacl': '(config-std-nacl)' }[mode] ?? '';
    const delimiter = mode === 'user' ? '>' : '#';
    out.push({ ...step, prompt: `${node}${suffix}${delimiter}`, rawPrompt: step.prompt });

    const lower = cmd.toLowerCase();
    if (lower === 'enable' || lower === 'enable 15') { mode = 'priv'; continue; }
    if (lower === 'disable') { mode = 'user'; continue; }
    if (lower === 'end') { mode = 'priv'; continue; }
    if (lower === 'exit') {
      mode = mode.startsWith('config-') ? 'config' : mode === 'config' ? 'priv' : mode;
      continue;
    }
    if (/^configure\s+(terminal|term|t)\b/.test(lower)) { mode = 'config'; continue; }
    if (mode === 'config') {
      const hit = SUB_MODES.find(([re]) => re.test(cmd));
      if (hit) mode = hit[1];
    }
  }
  return out;
}

/** 解析一段「真机回放」文本为 [{prompt, cmd, output, node, caption}]。 */
export function parseTranscriptText(text, { node = null, maxOutputLines = 18 } = {}) {
  const steps = [];
  let sectionNode = null;
  let caption = '';
  let current = null;
  const push = () => {
    if (!current) return;
    const lines = current.output
      .split('\n')
      .map((l) => l.replace(/\s+$/g, ''))
      .filter((l) => l.trim() !== '');
    let kept = lines;
    if (maxOutputLines && lines.length > maxOutputLines) {
      kept = [...lines.slice(0, maxOutputLines - 4), '…', ...lines.slice(-3)];
    }
    steps.push({
      node: current.node,
      caption: current.caption,
      prompt: current.prompt,
      cmd: current.cmd,
      output: kept.join('\n'),
    });
    current = null;
  };

  for (const rawLine of text.replace(/\r/g, '').split('\n')) {
    const line = rawLine;
    const heading = /^##\s*\[([^\]]+)\]\s*(.+)$/.exec(line.trim());
    if (heading) {
      push();
      sectionNode = heading[1].trim();
      caption = heading[2].trim();
      continue;
    }
    if (/^#\s/.test(line.trim())) continue; // 文件头注释
    const m = PROMPT_RE.exec(line);
    if (m) {
      const prompt = `${m[1]}${m[2] ?? ''}${m[3]}`;
      const cmd = m[4].trim();
      push();
      if (!cmd) continue; // 空闲提示符
      current = { node: sectionNode, caption, prompt, cmd, output: '' };
      continue;
    }
    if (current) current.output += (current.output ? '\n' : '') + line;
  }
  push();

  const derived = derivePrompts(steps);
  return node ? derived.filter((s) => s.node === node) : derived;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (typeof args.in !== 'string') throw new Error('缺少 --in cisco-chN.txt');
  const text = readFileSync(resolve(ROOT, args.in), 'utf8');
  const steps = parseTranscriptText(text, {
    node: typeof args.node === 'string' ? args.node : null,
    maxOutputLines: args['max-output-lines'] ? Number(args['max-output-lines']) : 18,
  });
  if (steps.length === 0) throw new Error('没有解析到任何命令步骤');

  const spec = {
    title: typeof args.title === 'string' ? args.title : `Cisco IOS 真机回放 · ${args.in}`,
    chapter: typeof args.chapter === 'string' ? args.chapter : '',
    badge: typeof args.badge === 'string' ? args.badge : 'Cisco IOS · EVE-NG 真机回放',
    barText: typeof args.bar === 'string' ? args.bar : 'EVE-NG · dynamips c3725 · 真机回放',
    steps: steps.map((s, i) => ({
      ...s,
      step: i + 1,
      narration: '',
      cwd: '',
      note: undefined,
    })),
  };

  const outPath = resolve(ROOT, args.out ?? 'docs/gs2026/net-captures/spec.json');
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(spec, null, 2) + '\n');
  const nodes = [...new Set(steps.map((s) => s.node).filter(Boolean))].join('/');
  process.stdout.write(`spec → ${outPath}\n${steps.length} 步 · 设备 ${nodes || '-'}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.dirname, 'transcript-txt-to-spec.mjs')) {
  main();
}
