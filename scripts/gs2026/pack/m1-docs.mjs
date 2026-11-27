#!/usr/bin/env node
/**
 * M1（course-SIL5iQWNkhjF）逐章文档产线：题库 / 试题册 / 实训任务书 / 评分细则。
 *
 * 用法：
 *   node scripts/gs2026/pack/m1-docs.mjs --chapter 1            # 生成 JSON + 渲染 docx/xlsx/pdf
 *   node scripts/gs2026/pack/m1-docs.mjs --chapter 1 --gen-only # 只生成 JSON（不渲染）
 *   node scripts/gs2026/pack/m1-docs.mjs --chapter 1 --build-only
 *
 * 产物：
 *   scripts/gs2026/{taskbook,scoring,quiz}/m1-chapter<N>.json
 *   docs/gs2026/samples/M1-CH0<N>/M1-CH0<N>-{TASKBOOK,EXAM}-V1.0.{docx,pdf}
 *   docs/gs2026/samples/M1-CH0<N>/M1-CH0<N>-{QUIZ,SCORING}-V1.0.xlsx
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const COURSE_ID = 'course-SIL5iQWNkhjF';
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
if (!chapterNo || chapterNo < 1 || chapterNo > 6) {
  console.error('用法：node m1-docs.mjs --chapter <1-6> [--gen-only|--build-only]');
  process.exit(2);
}
const tag = `M1-CH${String(chapterNo).padStart(2, '0')}`;
const stageDir = join(ROOT, 'docs/gs2026/samples', tag);
const jsonPaths = {
  taskbook: join(ROOT, `scripts/gs2026/taskbook/m1-chapter${chapterNo}.json`),
  scoring: join(ROOT, `scripts/gs2026/scoring/m1-chapter${chapterNo}.json`),
  quiz: join(ROOT, `scripts/gs2026/quiz/m1-chapter${chapterNo}.json`),
};
const TYPE_POINTS = { 单选题: 2.5, 多选题: 2.5, 判断题: 2.5 };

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
  const data = await res.json();
  return data.items ?? [];
}

function chapterInfo(items, no) {
  const inChapter = items.filter((it) => String(it.groupLabel || '').startsWith(`第${no}章`));
  const explains = inChapter.filter((it) => it.kind === 'explain');
  const lab = inChapter.find((it) => it.kind === 'lab');
  if (!explains.length) throw new Error(`chapter ${no} has no explain items`);
  return {
    no,
    label: inChapter[0].groupLabel,
    explains: explains.map((it) => ({ id: it.id, title: it.title, brief: it.brief || '' })),
    lab: lab ? { id: lab.id, title: lab.title } : null,
  };
}

const SYSTEM = `你是上海工商职业技术学院「世赛网络系统管理集训」的课程内容专家，负责 Windows 模块（Windows Server 2016）M1 课程的章节文档编写。
要求：
1. 全部中文，面向高职学生集训，术语准确；命令必须在 Windows Server 2016（中文版，PowerShell 5.1 / CMD）上真实可执行，不编造 cmdlet、角色名、路径。
2. 题目答案唯一且正确；解析必须是「结论式」短解析（40-100 字），直接说明正确依据与错误选项的问题。
3. 禁止自问自答、反复改口、自我怀疑（如"让我们重新审视""修正思考""其实""等等""我不确定""综上"）。
4. 只输出一个 JSON 对象，不要 Markdown 代码围栏，不要任何解释文字。
5. 严禁出现 Linux 内容：不得出现 Debian/Ubuntu/CentOS 发行版名、apt/systemctl/bash、/etc/ 路径、root@ 提示符；界面操作按 Windows Server 2016 中文版描述。`;

function unitsText(ch) {
  return ch.explains
    .map((e) => `- ${e.title}\n  覆盖要点：${e.brief.replace(/\s+/g, ' ').slice(0, 320)}`)
    .join('\n');
}

function promptQuiz(ch) {
  return `课程：Windows Server 系统管理（M1 · 全 6 章）
章节：${ch.label}

本章讲解单元：
${unitsText(ch)}

请出 25 道章节题，返回 JSON：
{"title":"第${ch.no}章 章节题库","chapter":"M1 第${ch.no}章","items":[
 {"no":1,"type":"单选题","unit":"1.1","difficulty":"易","stem":"题干","A":"选项A","B":"选项B","C":"选项C","D":"选项D","answer":"B","explain":"结论式解析","points":2.5}
]}
硬性要求：
- 恰好 25 题，严格按下面顺序和题型输出，不得多也不得少：
  第 1-15 题 = 单选题（15 道）；第 16-20 题 = 多选题（5 道）；第 21-25 题 = 判断题（5 道）。每题 points=2.5。
- 每道题（含多选题）都只有 A、B、C、D 四个选项，绝不允许出现 E 选项；多选题正确项 2-4 个。
- 单选题 answer 为一个字母；多选题 answer 为 2-4 个按字母升序的字母（如 "ACD"）；判断题不带选项字段，answer 为 "对" 或 "错"。
- unit 写本章单元号（如 ${ch.explains[0].title.slice(0, 3)}）或 "综合"；difficulty 取 易/中/难。
- 题干不超过 140 字，解析 40-100 字、结论式。`;
}

function promptTask(ch) {
  return `课程：Windows Server 系统管理（M1 · 全 6 章）
章节：${ch.label}
实验条目：${ch.lab ? ch.lab.title : '无'}

本章讲解单元：
${unitsText(ch)}

请生成本章「实训任务书 taskbook」与「评分细则 scoring」两份数据，返回 JSON：
{
 "taskbook":{
  "meta":{"series":"上海工商职业技术学院 · 世赛网络系统管理集训资源","title":"实训任务书：章名","code":"GS-2026-WIN-M1-C${ch.no}-LAB","version":"V1.0","date":"2026-11-26","module":"模块一 Windows Server 系统管理","chapter":"${ch.label}"},
  "background":"不少于 120 字的业务背景：接手什么主机、要完成什么目标、有哪些约束",
  "objectives":["6 条可衡量的训练目标"],
  "environment":{"image":"gs2026-winsrv2016（Windows Server 2016 实机，图形界面）","host":"在 Windows Server 2016 实机桌面操作（服务器管理器 / PowerShell），实验前后用 init 快照复位","network":"实验网 192.168.10.0/24，域 gs2026.local，主机 DC01（域控）、SRV01（成员服务器）、CL01（客户端）","reset":"实验前恢复 init 快照","accounts":[{"user":"Administrator","password":"实机口令","role":"本地管理员"}],"notes":["至少 2 条环境注意事项"]},
  "tasks":[{"no":"任务一","title":"任务名","brief":"目标与边界（80-150 字）","designMinutes":15,"deliverable":"交付证据","steps":[{"text":"操作说明","command":"真实命令（至少一半步骤带命令）"}]}],
  "verify":[{"no":1,"check":"检查项","command":"验证命令","expected":"期望结果"}],
  "scoring":{"total":100,"dimensions":["配置正确性 40","功能可达性 30","安全与规范性 20","记录与可复核 10"],"note":"计分方式说明"},
  "submit":["至少 4 条提交物清单"]
 },
 "scoring":{
  "meta":{"title":"评分细则：章名","code":"GS-2026-WIN-M1-C${ch.no}-SCORE","version":"V1.0","date":"2026-11-26","total":100,"dimensions":[{"name":"配置正确性","points":40},{"name":"功能可达性","points":30},{"name":"安全与规范性","points":20},{"name":"记录与可复核","points":10}]},
  "tasks":[{"no":"任务一","title":"任务名","points":15,"minutes":15}],
  "rows":[{"id":"T1-1","task":"任务一","point":"判分点描述","check":"验证命令","expected":"期望结果","points":5,"kind":"客观","dim":"配置正确性"}],
  "notes":["至少 4 条判分说明"]
 }
}
硬性要求：
- taskbook.tasks 恰好 6 个任务，覆盖本章全部讲解单元并含 1 个综合任务；每个任务 steps 3-5 条。
- taskbook.verify 至少 8 条；objectives 6 条；submit 至少 4 条；background 不少于 120 字。
- scoring.tasks 与 taskbook.tasks 一一对应（no/title 一致），points 合计 100。
- scoring.rows 至少 20 行、points 合计 100；kind 只能取"客观"或"主观"；dim 必须是 dimensions 中的 name；task 与 tasks 的 no 一致。
- 命令与界面全部为 Windows Server 2016 写法（PowerShell 5.1 cmdlet 如 Get-ADUser/New-SmbShare/Install-WindowsFeature，CMD 如 ipconfig/sconfig，图形界面如服务器管理器、AD 用户和计算机、组策略管理、IIS 管理器），不要出现任何 Linux 命令或发行版名。`;
}

async function chat(env, messages, attempt) {
  const base = env.BAILIAN_BASE_URL.replace(/\/$/, '');
  const body = JSON.stringify({
    model: args.model || 'qwen3.8-flash',
    messages,
    temperature: attempt > 1 ? 0.15 : 0.4,
    response_format: { type: 'json_object' },
    enable_thinking: false,
  });
  let lastErr;
  for (let k = 1; k <= 4; k += 1) {
    try {
      const res = await fetch(`${base}/compatible-mode/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${env.BAILIAN_API_KEY}` },
        body,
      });
      if (!res.ok) throw new Error(`LLM ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const data = await res.json();
      return data.choices?.[0]?.message?.content ?? '';
    } catch (e) {
      lastErr = e;
      if (k < 4) await new Promise((r) => setTimeout(r, 2000 * k));
    }
  }
  throw lastErr;
}

function parseJson(text) {
  let t = String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no JSON object in reply');
  return JSON.parse(t.slice(start, end + 1));
}

async function generate(env, label, prompt, validateFn, maxTries = 3) {
  const messages = [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: prompt },
  ];
  let lastErr = '';
  for (let attempt = 1; attempt <= maxTries; attempt += 1) {
    const t0 = Date.now();
    const text = await chat(env, messages, attempt);
    console.log(`  [${label}] LLM 第 ${attempt} 次：${text.length} 字，${((Date.now() - t0) / 1000).toFixed(1)}s`);
    let payload;
    try {
      payload = parseJson(text);
    } catch (e) {
      lastErr = `JSON 解析失败：${e.message}`;
      messages.push({ role: 'assistant', content: text }, { role: 'user', content: `JSON 解析失败：${e.message}。请重新输出完整 JSON 对象，不要代码围栏。` });
      continue;
    }
    const errs = validateFn(payload);
    if (!errs.length) return payload;
    lastErr = errs.join('；');
    console.log(`  [${label}] 校验未过：${lastErr.slice(0, 400)}`);
    messages.push({ role: 'assistant', content: text }, {
      role: 'user',
      content: `上次输出有这些问题：\n- ${errs.slice(0, 14).join('\n- ')}\n请修正后重新输出完整 JSON。注意：每题只有 A/B/C/D 四个选项，答案不得含 E；解析 40-100 字；题型顺序必须是第1-12题单选、第13-16题多选、第17-20题判断。若涉及评分表：rows 的 task 只能取 tasks 里已有的"任务一…任务六"，不得出现"通用/全局"；rows.points 合计必须精确等于 100，tasks.points 合计也必须等于 100。`,
    });
  }
  throw new Error(`[${label}] 生成失败：${lastErr}`);
}

function validateQuiz(payload) {
  const errs = [];
  const items = payload.items ?? [];
  if (items.length !== 25) errs.push(`quiz.items 应为 25，实际 ${items.length}`);
  const byType = { 单选题: 0, 多选题: 0, 判断题: 0 };
  items.forEach((it, idx) => {
    byType[it.type] = (byType[it.type] ?? 0) + 1;
    const n = it.no ?? idx + 1;
    const stem = String(it.stem || '');
    const ex = String(it.explain || '');
    if (stem.length < 6) errs.push(`第 ${n} 题题干过短`);
    if (stem.length > 170) errs.push(`第 ${n} 题题干过长（${stem.length} 字）`);
    if (!ex) errs.push(`第 ${n} 题缺解析`);
    if (ex.length > 160) errs.push(`第 ${n} 题解析过长（${ex.length} 字）`);
    if (/(让我们|重新审视|修正思考|我不确定|综上|另一方面)/.test(ex)) errs.push(`第 ${n} 题解析含自我推理文字`);
    if (it.type === '单选题') {
      if (!['A', 'B', 'C', 'D'].includes(String(it.answer))) errs.push(`第 ${n} 题单选答案非法：${it.answer}`);
      for (const k of ['A', 'B', 'C', 'D']) if (!it[k]) errs.push(`第 ${n} 题缺选项 ${k}`);
    } else if (it.type === '多选题') {
      if (!/^[ABCD]{2,4}$/.test(String(it.answer))) errs.push(`第 ${n} 题多选答案非法：${it.answer}`);
      for (const k of ['A', 'B', 'C', 'D']) if (!it[k]) errs.push(`第 ${n} 题缺选项 ${k}`);
      if (it.E) errs.push(`第 ${n} 题出现 E 选项，本课程题库只支持 A-D`);
    } else if (it.type === '判断题') {
      if (!['对', '错'].includes(String(it.answer))) errs.push(`第 ${n} 题判断答案非法：${it.answer}`);
    } else {
      errs.push(`第 ${n} 题题型非法：${it.type}`);
    }
  });
  if (byType.单选题 !== 15 || byType.多选题 !== 5 || byType.判断题 !== 5) errs.push(`题型配比不符：${JSON.stringify(byType)}（要求顺序：1-15 单选、16-20 多选、21-25 判断）`);
  const expected = [...Array(15).fill('单选题'), ...Array(5).fill('多选题'), ...Array(5).fill('判断题')];
  items.forEach((it, i) => {
    if (expected[i] && it.type !== expected[i]) errs.push(`第 ${it.no ?? i + 1} 题应为 ${expected[i]}，实际 ${it.type}（严格按 1-15 单选、16-20 多选、21-25 判断）`);
  });
  return errs;
}

function validateTask(payload) {
  const errs = [];
  const tb = payload.taskbook, sc = payload.scoring;
  if (!tb || typeof tb !== 'object') errs.push('taskbook 缺失');
  if (!sc || typeof sc !== 'object') errs.push('scoring 缺失');
  if (errs.length) return errs;
  if (String(tb.background || '').length < 80) errs.push('taskbook.background 过短（<80 字）');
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
  const scTasks = sc.tasks ?? [];
  const rows = sc.rows ?? [];
  if (rows.length < 18) errs.push(`scoring.rows 少于 18 行（${rows.length}）`);
  const dims = (sc.meta?.dimensions ?? []).map((d) => d.name);
  rows.forEach((r) => {
    if (!['客观', '主观'].includes(r.kind)) errs.push(`评分点 ${r.id} kind 非法：${r.kind}`);
    if (dims.length && !dims.includes(r.dim)) errs.push(`评分点 ${r.id} 维度 ${r.dim} 不在 dimensions`);
  });
  if (scTasks.length && rows.length) {
    const taskNos = new Set(scTasks.map((t) => t.no));
    rows.forEach((r) => {
      const global = /通用|全局/.test(String(r.task));
      if (!taskNos.has(r.task) && !global) errs.push(`评分点 ${r.id} 的 task ${r.task} 不在 tasks（通用项请写"通用"）`);
    });
  }
  return errs;
}

function normalize(payload, ch) {
  const items = payload.items
    .filter((it) => ['单选题', '多选题', '判断题'].includes(it.type))
    .map((it, i) => {
      const clean = { no: i + 1, type: it.type, unit: String(it.unit || '综合'), difficulty: it.difficulty || '中', stem: String(it.stem).trim(), answer: String(it.answer).trim().toUpperCase(), explain: String(it.explain).trim(), points: TYPE_POINTS[it.type] };
      if (it.type !== '判断题') for (const k of ['A', 'B', 'C', 'D']) clean[k] = String(it[k] ?? '').trim();
      if (it.type === '判断题') clean.answer = it.answer === '对' ? '对' : '错';
      return clean;
    });
  return {
    title: `第${ch.no}章 ${ch.label.replace(/^第\d+章\s*/, '')} · 章节题库`,
    chapter: `M1 第${ch.no}章`,
    items,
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

function buildStaged(ch, tagName, stageDirPath) {
  mkdirSync(stageDirPath, { recursive: true });
  const run = (cmd, argv) => execFileSync(cmd, argv, { cwd: ROOT, stdio: 'inherit' });
  const tbDocx = join(stageDirPath, `${tagName}-TASKBOOK-V1.0.docx`);
  const exDocx = join(stageDirPath, `${tagName}-EXAM-V1.0.docx`);
  const qzXlsx = join(stageDirPath, `${tagName}-QUIZ-V1.0.xlsx`);
  const scXlsx = join(stageDirPath, `${tagName}-SCORING-V1.0.xlsx`);
  run('node', ['scripts/gs2026/taskbook/build.mjs', '--content', jsonPaths.taskbook, '--out', tbDocx]);
  run('node', ['scripts/gs2026/exam/build.mjs', '--content', jsonPaths.quiz, '--out', exDocx]);
  run('python3', ['scripts/gs2026/quiz/build.py', '--data', jsonPaths.quiz, '--out', qzXlsx]);
  run('python3', ['scripts/gs2026/scoring/build.py', '--content', jsonPaths.scoring, '--out', scXlsx]);
  run('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', stageDirPath, tbDocx, exDocx]);
  return {
    docx: [tbDocx, exDocx],
    xlsx: [qzXlsx, scXlsx],
    pdf: [tbDocx.replace(/\.docx$/, '.pdf'), exDocx.replace(/\.docx$/, '.pdf')],
  };
}

function buildQuizArtifacts(tagName, stageDirPath) {
  mkdirSync(stageDirPath, { recursive: true });
  const run = (cmd, argv) => execFileSync(cmd, argv, { cwd: ROOT, stdio: 'inherit' });
  const exDocx = join(stageDirPath, `${tagName}-EXAM-V1.0.docx`);
  const qzXlsx = join(stageDirPath, `${tagName}-QUIZ-V1.0.xlsx`);
  run('node', ['scripts/gs2026/exam/build.mjs', '--content', jsonPaths.quiz, '--out', exDocx]);
  run('python3', ['scripts/gs2026/quiz/build.py', '--data', jsonPaths.quiz, '--out', qzXlsx]);
  run('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', stageDirPath, exDocx]);
  return { xlsx: qzXlsx, docx: exDocx, pdf: exDocx.replace(/\.docx$/, '.pdf') };
}

const main = async () => {
  const items = await courseItems();
  const ch = chapterInfo(items, chapterNo);
  console.log(`[${tag}] ${ch.label}`);
  console.log(`  单元：${ch.explains.map((e) => e.title).join('；')}`);
  if (ch.lab) console.log(`  实操：${ch.lab.title} (${ch.lab.id})`);

  if (!args['build-only']) {
    const env = loadEnv();
    if (!env.BAILIAN_BASE_URL || !env.BAILIAN_API_KEY) throw new Error('缺少 BAILIAN_* 环境变量');
    const quiz = await generate(env, 'quiz', promptQuiz(ch), validateQuiz);
    const quizDoc = normalize(quiz, ch);
    writeFileSync(jsonPaths.quiz, JSON.stringify(quizDoc, null, 1) + '\n');
    console.log(`  quiz OK：${quizDoc.items.length} 题 → ${jsonPaths.quiz}`);

    if (args['quiz-only']) {
      const out = buildQuizArtifacts(tag, stageDir);
      console.log(`  quiz-only 重建：${out.xlsx}`);
      console.log(`  quiz-only 重建：${out.docx} / ${out.pdf}`);
      return;
    }

    const task = await generate(env, 'taskbook+scoring', promptTask(ch), validateTask);
    task.taskbook.meta = { series: '上海工商职业技术学院 · 世赛网络系统管理集训资源', title: `实训任务书：${ch.label.replace(/^第\d+章\s*/, '')}`, code: `GS-2026-WIN-M1-C${chapterNo}-LAB`, version: 'V1.0', date: '2026-11-26', module: '模块一 Windows Server 系统管理', chapter: ch.label, ...task.taskbook.meta };
    task.scoring.meta = { ...task.scoring.meta, title: `评分细则：${ch.label.replace(/^第\d+章\s*/, '')}`, code: `GS-2026-WIN-M1-C${chapterNo}-SCORE`, version: 'V1.0', date: '2026-11-26' };
    const sums = balanceScoring(task.scoring);
    console.log(`  scoring 归一：tasks=${sums.t} 分，rows=${sums.r} 分`);
    writeFileSync(jsonPaths.taskbook, JSON.stringify(task.taskbook, null, 1) + '\n');
    writeFileSync(jsonPaths.scoring, JSON.stringify(task.scoring, null, 1) + '\n');
    console.log(`  taskbook/scoring OK → ${jsonPaths.taskbook} 等 2 份`);
  }

  if (!args['gen-only']) {
    const out = buildStaged(ch, tag, stageDir);
    console.log(`  docx: ${out.docx.join(', ')}`);
    console.log(`  xlsx: ${out.xlsx.join(', ')}`);
    console.log(`  pdf : ${out.pdf.join(', ')}`);
  }
};

main().catch((e) => { console.error('[m1-docs] FAILED:', e.stack || e.message); process.exit(1); });
