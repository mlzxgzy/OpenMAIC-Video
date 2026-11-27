#!/usr/bin/env node
// 把 capture.mjs 抓到的 transcript.json 转成 terminal-video/render.mjs 的「回放」spec。
//
// 用法：
//   node scripts/gs2026/net/transcript-to-spec.mjs \
//     --in docs/gs2026/net-captures/cisco-ch1/transcript.json \
//     --chapter 第1章 --title "1.x ..." --badge "Cisco IOS · 真机回放" \
//     --out docs/gs2026/net-captures/cisco-ch1/spec.json \
//     [--narration narration.json] [--node R1]
//
// narration.json：{"<命令>": "<旁白>"} 或 {"steps":[{"cmd":"...","narration":"..."}]}
//
// 输出 spec 的 steps[]：{prompt, cmd, output, narration, note}，不执行任何命令。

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
    if (next === undefined || next.startsWith('--')) {
      out[k] = true;
    } else {
      out[k] = next;
      i += 1;
    }
  }
  return out;
}

/** 控制台回显里去掉提示符 + 命令本体，只留设备输出。 */
export function stripEcho(output, prompt, command) {
  const text = String(output ?? '').replace(/\r/g, '');
  const lines = text.split('\n');
  const first = lines.findIndex((l) => {
    const s = l.trim();
    if (!s) return false;
    return s.endsWith(command.trim()) || s.includes(command.trim());
  });
  if (first >= 0 && first <= 2) return lines.slice(first + 1).join('\n');
  // 有些输出第一行就是提示符（命令被终端回显在上一段）
  if (lines.length && prompt && lines[0].trim().startsWith(prompt)) {
    const rest = lines[0].trim().slice(prompt.length).trim();
    const next = rest.startsWith(command.trim()) ? lines.slice(1) : lines;
    return dropPromptOnlyLines(next, prompt);
  }
  return dropPromptOnlyLines(lines, prompt);
}

/** 去掉只有提示符（或提示符+空白）的行，以及结尾的提示符行。 */
function dropPromptOnlyLines(lines, prompt) {
  const p = (prompt ?? '').trim();
  const kept = lines.filter((l) => {
    const s = l.trim();
    if (!s) return true;
    if (!p) return true;
    return !(s === p || s.replace(/\s+$/g, '') === p);
  });
  while (kept.length && !kept[kept.length - 1].trim()) kept.pop();
  return kept.join('\n');
}

function defaultNarration({ cmd, prompt, node, chapter }) {
  const p = prompt || node || '设备';
  return `在 ${p} 上执行 ${cmd}。`;
}

export function buildSpec(transcript, options = {}) {
  const nodes = Object.keys(transcript.nodes ?? {});
  const wantedNode = options.node;
  const steps = [];
  for (const step of transcript.steps ?? []) {
    if (wantedNode && step.node !== wantedNode) continue;
    for (const result of step.results ?? []) {
      const cmd = String(result.command ?? '').trim();
      if (!cmd) continue;
      const output = stripEcho(result.output, result.prompt, cmd);
      steps.push({
        node: step.node,
        caption: step.caption,
        prompt: result.prompt ?? (step.node ? `${step.node}#` : ''),
        cmd,
        output,
        narration: options.narrationOf?.(cmd, steps.length) ?? defaultNarration({ cmd, prompt: result.prompt, node: step.node, chapter: options.chapter }),
      });
    }
  }
  return {
    title: options.title ?? transcript.title ?? 'Cisco IOS 操作回放',
    chapter: options.chapter ?? '',
    barText: options.barText ?? `Cisco IOS 15.2 · ${wantedNode ?? (nodes.join('/') || 'R1')} · 真机回放`,
    steps,
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.in) throw new Error('缺少 --in transcript.json');
  const transcript = JSON.parse(readFileSync(resolve(ROOT, args.in), 'utf8'));

  let narrationMap = null;
  let narrationList = null;
  if (typeof args.narration === 'string') {
    const raw = JSON.parse(readFileSync(resolve(ROOT, args.narration), 'utf8'));
    if (Array.isArray(raw?.narrations)) narrationList = raw.narrations.map(String);
    narrationMap = new Map();
    if (Array.isArray(raw?.steps)) {
      for (const s of raw.steps) if (s?.cmd) narrationMap.set(String(s.cmd).trim(), s.narration ?? '');
    } else {
      for (const [k, v] of Object.entries(raw ?? {})) narrationMap.set(k.trim(), String(v));
    }
  }

  const spec = buildSpec(transcript, {
    chapter: typeof args.chapter === 'string' ? args.chapter : '',
    title: typeof args.title === 'string' ? args.title : undefined,
    node: typeof args.node === 'string' ? args.node : undefined,
    badge: typeof args.badge === 'string' ? args.badge : undefined,
    narrationOf: narrationList
      ? (cmd, index) => narrationList[index] ?? null
      : narrationMap
        ? (cmd) => narrationMap.get(cmd) ?? null
        : undefined,
  });

  const outPath = resolve(ROOT, args.out ?? 'docs/gs2026/net-captures/spec.json');
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(spec, null, 2) + '\n');
  const words = spec.steps.reduce((n, s) => n + (s.narration?.length ?? 0), 0);
  process.stdout.write(`spec → ${outPath}\n步骤 ${spec.steps.length} · 旁白 ${words} 字\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.dirname, 'transcript-to-spec.mjs')) {
  main();
}
