#!/usr/bin/env node
// 为 terminal-video 回放 spec 生成中文旁白（百炼 qwen），输出 {narrations:[...]} 按步骤对齐。
//
// 用法：
//   node scripts/gs2026/net/narrate.mjs --spec docs/gs2026/net-captures/cisco-ch1/spec.json \
//     --course "网络构建（Cisco）" --chapter "第1章 网络基础与仿真环境" \
//     --out docs/gs2026/net-captures/cisco-ch1/narration.json
//
// 约束：每条 35-80 字，授课口吻，说明「这条命令做什么 + 输出里看什么」；
//       不写 Markdown、不加序号、不出现其他厂商命令。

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

function readEnvLocal() {
  const env = {};
  try {
    const text = readFileSync(resolve(ROOT, '.env.local'), 'utf8');
    for (const line of text.split('\n')) {
      const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch {}
  return env;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function chat(env, messages, { retries = 3 } = {}) {
  const base = env.BAILIAN_BASE_URL?.trim();
  const key = env.BAILIAN_API_KEY?.trim();
  if (!base || !key) throw new Error('缺少 BAILIAN_BASE_URL / BAILIAN_API_KEY');
  let lastError;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(`${base}/compatible-mode/v1/chat/completions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: 'qwen3.8-flash',
          messages,
          temperature: 0.4,
          response_format: { type: 'json_object' },
        }),
      });
      if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content ?? '';
      return JSON.parse(content);
    } catch (error) {
      lastError = error;
      await sleep(1200 * attempt);
    }
  }
  throw lastError;
}

function systemPrompt(minChars, maxChars) {
  return `你是上海工商职业技术学院网络系统管理集训课的授课教师，正在为 Cisco IOS 真机操作视频配音。
要求：
- 每条旁白 ${minChars}-${maxChars} 个汉字，口语、专业、克制，像老师在设备旁边讲解；
- 说明这条命令在做什么、参数的关键点，以及输出里学生应该看哪一行；
- 不念提示符、不念完整回显、不写序号/Markdown/括号注释；
- 只描述 Cisco IOS 命令与该设备的现象，不提及其它厂商；
- 输出 JSON：{"narrations":["第1条","第2条", ...]}，条数与输入步骤数严格一致。`;
}

function buildUserPrompt({ course, chapter, steps }) {
  const lines = steps.map((s, i) => {
    const out = String(s.output ?? '').replace(/\r/g, '').split('\n').slice(0, 8).join(' / ').slice(0, 500);
    return `${i + 1}. 提示符 ${s.prompt || '-'} | 命令：${s.cmd}\n   输出节选：${out || '（无输出）'}`;
  });
  return `课程：${course}\n章节：${chapter}\n共 ${steps.length} 步，请为每一步写一条旁白。\n\n${lines.join('\n')}`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.spec) throw new Error('缺少 --spec spec.json');
  const spec = JSON.parse(readFileSync(resolve(ROOT, args.spec), 'utf8'));
  const env = readEnvLocal();
  const minChars = Number(args['min-chars'] ?? 35);
  const maxChars = Number(args['max-chars'] ?? 80);
  const payload = await chat(env, [
    { role: 'system', content: systemPrompt(minChars, maxChars) },
    {
      role: 'user',
      content: buildUserPrompt({
        course: typeof args.course === 'string' ? args.course : '网络构建（Cisco）',
        chapter: typeof args.chapter === 'string' ? args.chapter : spec.chapter ?? '',
        steps: spec.steps,
      }),
    },
  ]);
  const narrations = payload?.narrations;
  if (!Array.isArray(narrations) || narrations.length !== spec.steps.length) {
    throw new Error(`旁白条数不符：期望 ${spec.steps.length}，实际 ${Array.isArray(narrations) ? narrations.length : 'n/a'}`);
  }
  for (const [i, text] of narrations.entries()) {
    const len = String(text).length;
    if (len < Math.min(15, minChars) || len > maxChars + 8) throw new Error(`第 ${i + 1} 条旁白长度异常：${len}（期望 ${minChars}-${maxChars}）`);
  }
  const outPath = resolve(ROOT, args.out ?? 'docs/gs2026/net-captures/narration.json');
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify({ narrations }, null, 2) + '\n');
  const total = narrations.reduce((n, s) => n + String(s).length, 0);
  process.stdout.write(`旁白 → ${outPath}\n${narrations.length} 条 · ${total} 字\n`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
