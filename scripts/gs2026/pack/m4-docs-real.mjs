#!/usr/bin/env node
/**
 * M4（course-hJi404zu6I0T · 网络排错 华为 VRP）逐章文档产线：
 *   题库 / 试题册 / 实训任务书 / 评分细则（30 题/章，VRP 口径）。
 *
 * 用法：
 *   node scripts/gs2026/pack/m4-docs.mjs --chapter 1            # 生成 JSON + 渲染 docx/xlsx/pdf
 *   node scripts/gs2026/pack/m4-docs.mjs --chapter 1 --gen-only # 只生成 JSON
 *   node scripts/gs2026/pack/m4-docs.mjs --chapter 1 --build-only
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const COURSE_ID = 'course-hJi404zu6I0T';
const COOKIE = process.env.COURSE_DESK_COOKIE || 'anonymous_id=b4b00be5-bdec-478f-8d14-3541262bf619';
const BASE = process.env.COURSE_BASE || 'http://127.0.0.1:3000';

const args = {};
for (let i = 2; i < process.argv.length; i += 1) {
  const a = process.argv[i];
  if (a.startsWith('--')) {
    const next = process.argv[i + 1];
    if (next && !next.startsWith('--')) { args[a.slice(2)] = next; i += 1; } else args[a.slice(2)] = true;
  }
}
const chapterNo = Number(args.chapter);
if (!chapterNo || chapterNo < 1 || chapterNo > 7) {
  console.error('用法：node m4-docs.mjs --chapter <1-7> [--gen-only|--build-only]');
  process.exit(2);
}
const tag = `M4-CH${String(chapterNo).padStart(2, '0')}`;
const stageDir = join(ROOT, 'docs/gs2026/samples', tag);
const jsonPaths = {
  taskbook: join(ROOT, `scripts/gs2026/taskbook/m4-chapter${chapterNo}.json`),
  scoring: join(ROOT, `scripts/gs2026/scoring/m4-chapter${chapterNo}.json`),
  quiz: join(ROOT, `scripts/gs2026/quiz/m4-chapter${chapterNo}.json`),
};

const ENV_LINE = '实验环境（真机，唯一正确口径）：EVE-NG 真机采集环境，只有 1 台华为 AR1000V 路由器（设备名 AR1，VRP 5.170，V300R022C00SPC100）和 1 台华为 CE6800 交换机（设备名 CE1，YunShan V300R025）；AR1 与 CE1 通过 GE0/0/0(AR1)—GE1/0/1(CE1) 互联，网段 10.0.12.0/24（AR1=10.0.12.1，CE1=10.0.12.2），管理网段 192.168.10.0/24；AR1 子接口 GE0/0/0.10=10.10.10.1/24、GE0/0/0.20=10.20.20.1/24（按本章需要）；提示符：路由器 <AR1> / [AR1] / [AR1-GigabitEthernet0/0/0]，交换机 <CE1> / [~CE1] / [~CE1-GE1/0/1]，交换机每条配置后必须 commit；严禁出现 GNS3、eNSP、AR6120、S5735、SW1、SW2、AR2、IOSv、192.168.12.0/24、Cisco；凡涉及双机/双交换机的任务，一律改写成「单台 CE6800 内部 VLAN + 单台 AR1000V 子接口」的等价任务，或明确写「设备受限，仅演示等价配置」。';

function loadEnv() {
  const env = {};
  const file = join(ROOT, '.env.local');
  if (!existsSync(file)) return env;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return env;
}

async function courseItems() {
  const res = await fetch(`${BASE}/api/courses/${COURSE_ID}`, { headers: { cookie: COOKIE } });
  if (!res.ok) throw new Error(`GET course ${res.status}`);
  return (await res.json()).items ?? [];
}

function chapterInfo(items, no) {
  const inChapter = items.filter((it) => String(it.groupLabel || '').startsWith(`第${no}章`));
  const explains = inChapter.filter((it) => it.kind === 'explain');
  if (!explains.length) throw new Error(`chapter ${no} has no explain items`);
  return { no, label: inChapter[0].groupLabel, explains: explains.map((it) => ({ id: it.id, title: it.title, brief: it.brief || '' })) };
}

const SYSTEM = `你是上海工商职业技术学院「世赛网络系统管理集训」的课程内容专家，负责华为网络排错模块（M4）的章节文档编写。
要求：
1. 全部中文，面向高职学生集训；设备只用华为 VRP 命令（AR1/AR2/SW1/SW2），不编造命令或回显。
2. ${ENV_LINE}
3. 严禁出现 Cisco IOS/思科、Linux/Windows/Debian 字样与命令（注意：注意事项、解析、干扰项等任何位置都不得出现 Cisco/思科 一词）：不得出现 show running-config、configure terminal、enable、no shutdown、hostname、show ip route 等 Cisco 写法，也不得出现 apt/systemctl/bash/PowerShell。
4. 题目答案唯一且正确；解析是「结论式」短解析（40-100 字）。
5. 只输出一个 JSON 对象，不要 Markdown 代码围栏，不要解释文字。`;

function unitsText(ch) {
  return ch.explains.map((e) => `- ${e.title}\n  覆盖要点：${e.brief.replace(/\s+/g, ' ').slice(0, 320)}`).join('\n');
}

function promptQuiz(ch) {
  return `课程：网络排错（华为 VRP）（M4 · 全 7 章）
章节：${ch.label}

本章讲解单元：
${unitsText(ch)}

请出 30 道章节题，返回 JSON：
{"title":"第${ch.no}章 章节题库","chapter":"M4 第${ch.no}章","items":[
 {"no":1,"type":"单选题","unit":"1.1","difficulty":"易","stem":"题干","A":"选项A","B":"选项B","C":"选项C","D":"选项D","answer":"B","explain":"结论式解析","points":2.5}
]}
硬性要求：
- 题量硬性：恰好 30 题，不足或多出都判不通过；若知识点不够，就从不同命令/回显角度补题。严格按顺序：第 1-18 题 = 单选题（18 道）；第 19-24 题 = 多选题（6 道）；第 25-30 题 = 判断题（6 道）。每题 points=2.5。
- 只有 A、B、C、D 四个选项，绝不出现 E 选项。
- 单选 answer 一个字母；多选 answer 2-4 个升序字母（如 "ACD"）；判断题不带选项，answer 为 "对" 或 "错"。
- 题目围绕华为 VRP 配置与 display 命令回显（如 display vlan、display ip routing-table、display ospf peer、display bgp peer）。
- 题干不超过 140 字，解析 40-100 字、结论式（不要超过 100 字）。
- 题干、选项与解析一律不得出现 Cisco 命令或厂商名（即使是错误选项、也不得作为对比说明出现，例如不要写「configure terminal 是其他厂商命令」）：干扰项只用 VRP 内的错误写法（如 system、display、vlan batch 拼接错误）。
- 拓扑只允许 1 台 AR1000V（AR1）+ 1 台 CE6800（CE1）：严禁 GNS3、eNSP、AR6120、S5735、SW1、SW2、AR2、IOSv、192.168.12.0/24；涉及交换的题一律用 CE1 与 <CE1>/[~CE1] 提示符，涉及路由的题用 AR1 与 <AR1>/[AR1-…]。`;
}

function promptTask(ch) {
  return `课程：网络排错（华为 VRP）（M4 · 全 7 章）
章节：${ch.label}

本章讲解单元：
${unitsText(ch)}

请生成「实训任务书 taskbook」与「评分细则 scoring」，返回 JSON：
{
 "taskbook":{
  "meta":{"series":"上海工商职业技术学院 · 世赛网络系统管理集训资源","title":"实训任务书：章名","code":"GS-2026-NET-M4-C${ch.no}-LAB","version":"V1.0","date":"2026-11-28","module":"模块四 网络排错（华为 VRP）","chapter":"${ch.label}"},
  "background":"不少于 120 字的业务背景：给出现有拓扑（AR1000V AR1 + CE6800 CE1）、地址规划（10.0.12.0/24 互联，10.10.10.0/24、10.20.20.0/24 业务）与本次目标",
  "objectives":["6 条可衡量的训练目标"],
  "environment":{"image":"EVE-NG 真机：AR1000V（VRP 5.170，V300R022C00SPC100）+ CE6800（YunShan V300R025）","host":"EVE-NG 实验环境 console 接入：路由器登录后处于 <AR1> 用户视图，system-view 进入 [AR1]；交换机登录后处于 <CE1>，system-view 进入 [~CE1]，配置后必须 commit；开工前恢复 lab 快照","network":"AR1 GE0/0/0 与 CE1 GE1/0/1 互联 10.0.12.0/24（AR1=10.0.12.1，CE1=10.0.12.2）；AR1 子接口 10.10.10.1/24、10.20.20.1/24；管理网段 192.168.10.0/24","reset":"实验前在 EVE-NG 恢复 lab 快照","accounts":[{"user":"console","password":"—","role":"设备控制台"}],"notes":["CE6800 每条配置后必须 commit，未提交不生效","只有 1 台路由器 AR1 与 1 台交换机 CE1，不要按双机拓扑设计"]},
  "tasks":[{"no":"任务一","title":"任务名","brief":"目标与边界（80-150 字）","designMinutes":15,"deliverable":"交付证据","steps":[{"text":"操作说明","command":"真实 VRP 命令（至少一半步骤带命令）"}]}],
  "verify":[{"no":1,"check":"检查项","command":"display 验证命令","expected":"期望输出要点"}],
  "scoring":{"total":100,"dimensions":["配置正确性 40","功能可达性 30","安全与规范性 20","记录与可复核 10"],"note":"计分方式说明"},
  "submit":["至少 4 条提交物清单"]
 },
 "scoring":{
  "meta":{"title":"评分细则：章名","code":"GS-2026-NET-M4-C${ch.no}-SCORE","version":"V1.0","date":"2026-11-28","total":100,"dimensions":[{"name":"配置正确性","points":40},{"name":"功能可达性","points":30},{"name":"安全与规范性","points":20},{"name":"记录与可复核","points":10}]},
  "tasks":[{"no":"任务一","title":"任务名","points":15,"minutes":15}],
  "rows":[{"id":"T1-1","task":"任务一","point":"判分点描述","check":"display 验证命令","expected":"期望输出","points":5,"kind":"客观","dim":"配置正确性"}],
  "notes":["至少 4 条判分说明"]
 }
}
硬性要求：
- taskbook.tasks 恰好 6 个，覆盖本章全部讲解单元并含 1 个综合任务；每任务 steps 3-5 条。
- taskbook.verify 至少 8 条；objectives 6 条；submit 至少 4 条；background 不少于 120 字。
- scoring.tasks 与 taskbook.tasks 一一对应；scoring.rows 至少 20 行。
- 判分点必须对应 display 命令回显（如 display vlan 中 VLAN 10 存在且接口 Gi0/0/1 属于该 VLAN）。
${ENV_LINE}`;
}

async function chat(env, messages, attempt) {
  const base = env.BAILIAN_BASE_URL.replace(/\/$/, '');
  const res = await fetch(`${base}/compatible-mode/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env.BAILIAN_API_KEY}` },
    body: JSON.stringify({ model: args.model || 'qwen3.8-flash', messages, temperature: attempt > 1 ? 0.15 : 0.4, response_format: { type: 'json_object' }, enable_thinking: false }),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()).choices?.[0]?.message?.content ?? '';
}

function parseJson(text) {
  const t = String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const start = t.indexOf('{'); const end = t.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no JSON object in reply');
  return JSON.parse(t.slice(start, end + 1));
}

async function generate(env, label, prompt, validateFn, maxTries = 3) {
  const messages = [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }];
  let lastErr = '';
  for (let attempt = 1; attempt <= maxTries; attempt += 1) {
    const t0 = Date.now();
    const text = await chat(env, messages, attempt);
    console.log(`  [${label}] LLM 第 ${attempt} 次：${text.length} 字，${((Date.now() - t0) / 1000).toFixed(1)}s`);
    let payload;
    try { payload = parseJson(text); } catch (e) {
      lastErr = `JSON 解析失败：${e.message}`;
      messages.push({ role: 'assistant', content: text }, { role: 'user', content: `JSON 解析失败：${e.message}。请重新输出完整 JSON。` });
      continue;
    }
    payload = sanitize(payload);
    const errs = validateFn(payload);
    if (!errs.length) return payload;
    lastErr = errs.join('；');
    console.log(`  [${label}] 校验未过：${lastErr.slice(0, 400)}`);
    messages.push({ role: 'assistant', content: text }, { role: 'user', content: `上次输出有这些问题：\n- ${errs.slice(0, 12).join('\n- ')}\n请修正后重新输出完整 JSON。` });
  }
  throw new Error(`[${label}] 生成失败：${lastErr}`);
}

const BANNED_CMD = /\b(IOSv?|IOS-XE|CSR1000v?|IOL|c3725|Debian|Ubuntu|PowerShell|systemctl|apt-get|apt|Cisco|思科)\b|I86BI|show running-config|configure terminal|show ip route|\/etc\//i;

const AUTO_FIX = [
  [/\bIOSv?\b/gi, 'VRP'],
  [/IOS-XE/gi, 'VRP'],
  [/CSR1000v?/gi, 'AR6120'],
  [/I86BI[\w-]*/gi, 'S5735'],
  [/\bvIOS-L2\b/gi, 'S5735'],
  [/\bc3725\b/gi, 'AR6120'],
  [/\bGNS3\s*2\.[0-9]+/g, 'GNS3 2.2'],
  [/严禁使用\s*Cisco\s*VRP\s*命令/g, '严禁使用非 VRP 命令'],
  [/\bCisco\s*/gi, ''],
  [/\b思科\s*/gi, ''],
];

/** 把「设备/镜像命名」类字样就地修正，其余平台污染留给校验报错。 */
function sanitize(value) {
  if (typeof value === 'string') {
    let out = value;
    for (const [re, to] of AUTO_FIX) out = out.replace(re, to);
    return out;
  }
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === 'object') {
    const o = {};
    for (const [k, v] of Object.entries(value)) o[k] = sanitize(v);
    return o;
  }
  return value;
}

function offending(text) {
  const m = String(text).match(BANNED_CMD);
  if (!m) return null;
  const idx = m.index ?? 0;
  return `${m[0]}（…${String(text).slice(Math.max(0, idx - 30), idx + 30).replace(/\s+/g, ' ')}…）`;
}

function validateQuiz(payload) {
  const errs = [];
  const items = payload.items ?? [];
  if (items.length !== 30) errs.push(`quiz.items 应为 30，实际 ${items.length}`);
  const expected = [...Array(18).fill('单选题'), ...Array(6).fill('多选题'), ...Array(6).fill('判断题')];
  items.forEach((it, i) => {
    const n = it.no ?? i + 1;
    if (expected[i] && it.type !== expected[i]) errs.push(`第 ${n} 题应为 ${expected[i]}，实际 ${it.type}`);
    const stem = String(it.stem || ''); const ex = String(it.explain || '');
    if (stem.length < 6) errs.push(`第 ${n} 题题干过短`);
    if (stem.length > 170) errs.push(`第 ${n} 题题干过长（${stem.length}）`);
    if (!ex) errs.push(`第 ${n} 题缺解析`);
    if (ex.length > 160) errs.push(`第 ${n} 题解析过长（${ex.length}）`);
    if (/(让我们|重新审视|修正思考|我不确定|综上|另一方面)/.test(ex)) errs.push(`第 ${n} 题解析含自我推理文字`);
    const bad = offending(`${stem}${ex}${it.A}${it.B}${it.C}${it.D}`);
    if (bad) errs.push(`第 ${n} 题含禁用平台字样：${bad}`);
    if (it.type === '单选题') { if (!['A','B','C','D'].includes(String(it.answer))) errs.push(`第 ${n} 题单选答案非法：${it.answer}`); for (const k of ['A','B','C','D']) if (!it[k]) errs.push(`第 ${n} 题缺选项 ${k}`); }
    else if (it.type === '多选题') { if (!/^[ABCD]{2,4}$/.test(String(it.answer))) errs.push(`第 ${n} 题多选答案非法：${it.answer}`); for (const k of ['A','B','C','D']) if (!it[k]) errs.push(`第 ${n} 题缺选项 ${k}`); if (it.E) errs.push(`第 ${n} 题出现 E 选项`); }
    else if (it.type === '判断题') { if (!['对','错'].includes(String(it.answer))) errs.push(`第 ${n} 题判断答案非法：${it.answer}`); }
    else errs.push(`第 ${n} 题题型非法：${it.type}`);
  });
  return errs;
}

function validateTask(payload) {
  const errs = [];
  const tb = payload.taskbook, sc = payload.scoring;
  if (!tb || typeof tb !== 'object') errs.push('taskbook 缺失');
  if (!sc || typeof sc !== 'object') errs.push('scoring 缺失');
  if (errs.length) return errs;
  if (String(tb.background || '').length < 80) errs.push('taskbook.background 过短');
  if ((tb.objectives ?? []).length < 4) errs.push('taskbook.objectives 少于 4 条');
  if ((tb.submit ?? []).length < 3) errs.push('taskbook.submit 少于 3 条');
  const tasks = tb.tasks ?? [];
  if (tasks.length !== 6) errs.push(`taskbook.tasks 应为 6，实际 ${tasks.length}`);
  tasks.forEach((t) => {
    if (!t.no || !t.title) errs.push('taskbook 任务缺 no/title');
    if (!Array.isArray(t.steps) || t.steps.length < 2) errs.push(`${t.no} steps 过少`);
    if (t.steps && t.steps.filter((s) => s.command).length < 1) errs.push(`${t.no} 缺命令`);
  });
  if ((tb.verify ?? []).length < 6) errs.push('taskbook.verify 少于 6 条');
  const rows = sc.rows ?? [];
  if (rows.length < 20) errs.push(`scoring.rows 少于 20 行（${rows.length}）`);
  const bad = offending(JSON.stringify(payload));
  if (bad) errs.push(`命令/环境含禁用平台字样：${bad}`);
  const dims = (sc.meta?.dimensions ?? []).map((d) => d.name);
  rows.forEach((r) => {
    if (!['客观','主观'].includes(r.kind)) errs.push(`评分点 ${r.id} kind 非法`);
    if (dims.length && !dims.includes(r.dim)) errs.push(`评分点 ${r.id} 维度 ${r.dim} 不在 dimensions`);
  });
  return errs;
}

function normalizeQuiz(payload, ch) {
  return {
    title: `第${ch.no}章 ${ch.label.replace(/^第\d+章\s*/, '')} · 章节题库`,
    chapter: `M4 第${ch.no}章`,
    items: payload.items.map((it, i) => {
      const clean = { no: i + 1, type: it.type, unit: String(it.unit || '综合'), difficulty: it.difficulty || '中', stem: String(it.stem).trim(), answer: it.type === '判断题' ? (it.answer === '对' ? '对' : '错') : String(it.answer).trim().toUpperCase(), explain: String(it.explain).trim(), points: 2.5 };
      if (it.type !== '判断题') for (const k of ['A','B','C','D']) clean[k] = String(it[k] ?? '').trim();
      return clean;
    }),
  };
}

function balance(items, total = 100) {
  const sum = items.reduce((s, i) => s + Number(i.points || 0), 0) || 1;
  const raw = items.map((i) => (Number(i.points || 0) * total) / sum);
  const out = raw.map((v) => Math.floor(v));
  let rest = total - out.reduce((a, b) => a + b, 0);
  const frac = raw.map((v, i) => ({ i, f: v - Math.floor(v) })).sort((a, b) => b.f - a.f);
  for (let k = 0; k < rest; k += 1) out[frac[k % frac.length].i] += 1;
  items.forEach((it, i) => { it.points = out[i]; });
  return out.reduce((a, b) => a + b, 0);
}

function balanceScoring(sc) {
  const t = balance(sc.tasks ?? []);
  const r = balance(sc.rows ?? []);
  sc.meta = sc.meta ?? {};
  sc.meta.total = 100;
  sc.meta.note = `${sc.meta.note ? sc.meta.note + ' ' : ''}（分值已按 100 分制归一：任务小计 ${t}、评分点小计 ${r}）`;
  return { t, r };
}

function buildStaged(tagName, dir) {
  mkdirSync(dir, { recursive: true });
  const run = (cmd, argv) => execFileSync(cmd, argv, { cwd: ROOT, stdio: 'inherit' });
  const tbDocx = join(dir, `${tagName}-TASKBOOK-V1.0.docx`);
  const exDocx = join(dir, `${tagName}-EXAM-V1.0.docx`);
  const qzXlsx = join(dir, `${tagName}-QUIZ-V1.0.xlsx`);
  const scXlsx = join(dir, `${tagName}-SCORING-V1.0.xlsx`);
  run('node', ['scripts/gs2026/taskbook/build.mjs', '--content', jsonPaths.taskbook, '--out', tbDocx]);
  run('node', ['scripts/gs2026/exam/build.mjs', '--content', jsonPaths.quiz, '--out', exDocx]);
  run('python3', ['scripts/gs2026/quiz/build.py', '--data', jsonPaths.quiz, '--out', qzXlsx]);
  run('python3', ['scripts/gs2026/scoring/build.py', '--content', jsonPaths.scoring, '--out', scXlsx]);
  run('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', dir, tbDocx, exDocx]);
  return { docx: [tbDocx, exDocx], xlsx: [qzXlsx, scXlsx], pdf: [tbDocx.replace(/\.docx$/, '.pdf'), exDocx.replace(/\.docx$/, '.pdf')] };
}

const main = async () => {
  const items = await courseItems();
  const ch = chapterInfo(items, chapterNo);
  console.log(`[${tag}] ${ch.label}`);
  console.log(`  单元：${ch.explains.map((e) => e.title).join('；')}`);

  if (!args['build-only']) {
    const env = loadEnv();
    if (!env.BAILIAN_BASE_URL || !env.BAILIAN_API_KEY) throw new Error('缺少 BAILIAN_* 环境变量');
    const quiz = await generate(env, 'quiz', promptQuiz(ch), validateQuiz);
    const quizDoc = normalizeQuiz(quiz, ch);
    writeFileSync(jsonPaths.quiz, JSON.stringify(quizDoc, null, 1) + '\n');
    console.log(`  quiz OK：${quizDoc.items.length} 题 → ${jsonPaths.quiz}`);
    const task = await generate(env, 'taskbook+scoring', promptTask(ch), validateTask);
    task.taskbook.meta = { series: '上海工商职业技术学院 · 世赛网络系统管理集训资源', title: `实训任务书：${ch.label.replace(/^第\d+章\s*/, '')}`, code: `GS-2026-NET-M4-C${chapterNo}-LAB`, version: 'V1.0', date: '2026-11-28', module: '模块四 网络排错（华为 VRP）', chapter: ch.label, ...task.taskbook.meta };
    task.scoring.meta = { ...task.scoring.meta, title: `评分细则：${ch.label.replace(/^第\d+章\s*/, '')}`, code: `GS-2026-NET-M4-C${chapterNo}-SCORE`, version: 'V1.0', date: '2026-11-28' };
    const sums = balanceScoring(task.scoring);
    console.log(`  scoring 归一：tasks=${sums.t} 分，rows=${sums.r} 分`);
    writeFileSync(jsonPaths.taskbook, JSON.stringify(task.taskbook, null, 1) + '\n');
    writeFileSync(jsonPaths.scoring, JSON.stringify(task.scoring, null, 1) + '\n');
    console.log(`  taskbook/scoring OK → ${jsonPaths.taskbook}`);
  }

  if (!args['gen-only']) {
    const out = buildStaged(tag, stageDir);
    console.log(`  docx: ${out.docx.join(', ')}`);
    console.log(`  xlsx: ${out.xlsx.join(', ')}`);
    console.log(`  pdf : ${out.pdf.join(', ')}`);
  }
};

main().catch((e) => { console.error('[m4-docs] FAILED:', e.stack || e.message); process.exit(1); });
