#!/usr/bin/env node
// 终端操作片渲染器（B7a 打样版）
//
// 用法：
//   node scripts/gs2026/terminal-video/render.mjs \
//     --spec scripts/gs2026/terminal-video/chapter2-lab.json \
//     --out docs/gs2026/samples/2.4-lab.mp4
//
// 两种执行模式：
//   docker（默认）：docker exec 进 gs2026-lab 容器
//   ssh：--host root@192.168.90.45 直接 ssh 到实机执行（15048 Linux 实验机）
//
// 流程：逐条执行命令（docker exec 或 ssh）→ Playwright 截终端画面 → 百炼 TTS 旁白 →
//       ffmpeg 每步合成 → concat 成片。
//
// 用法（ssh 模式）：
//   node scripts/gs2026/terminal-video/render.mjs \
//     --spec scripts/gs2026/terminal-video/chapter1-lab.json \
//     --host root@192.168.90.45 --label root@debian13 --badge 'Debian 13 · 真实命令回放' \
//     --out docs/gs2026/samples/M2-1-lab-ssh.mp4
//
// 约定：spec.steps[].cmd 是真实命令；narration 是旁白；spec.prepare 可选（录制前准备，
//       如安装本章所需软件包）；spec.reset 是录制前清理，均允许失败。

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const ROOT = resolve(import.meta.dirname, '../../..');
const WORK = resolve(ROOT, '.tmp/gs2026-terminal');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const eq = token.indexOf('=');
    if (eq > 0) {
      out[token.slice(2, eq)] = token.slice(eq + 1);
      continue;
    }
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      out[key] = true;
      continue;
    }
    out[key] = next;
    i++;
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

function sh(cmd, args, opts = {}) {
  return execFileSync(cmd, args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
  });
}

function quotePosix(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

/** 远端执行的包裹：LANG 固定、cd 到工作目录、stderr 合并进 stdout，与 docker 模式一致。 */
function wrapCommand(cmd, cwd) {
  const dir = cwd && String(cwd).trim() ? String(cwd).trim() : null;
  const cd = dir ? `cd ${quotePosix(dir)} 2>/dev/null || { echo "[无法进入目录 ${dir}]"; exit 90; }; ` : '';
  return `export LANG=C.UTF-8 LC_ALL=C.UTF-8; ${cd}{ ${cmd} ; } 2>&1`;
}

function runDocker(container, cmd, cwd) {
  return sh('docker', ['exec', '-w', cwd ?? '/root', container, 'bash', '-lc', wrapCommand(cmd, null)]);
}

function runSsh(host, cmd, cwd, timeoutMs) {
  const sshArgs = [
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=10',
    '-o',
    'LogLevel=ERROR',
    host,
    'bash',
    '-lc',
    quotePosix(wrapCommand(cmd, cwd)),
  ];
  try {
    return { output: sh('ssh', sshArgs, { timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe'] }), ok: true };
  } catch (error) {
    const stdout = error.stdout ? String(error.stdout) : '';
    const stderr = error.stderr ? String(error.stderr) : '';
    const merged = `${stdout}${stderr}`;
    if (error.code === 'ETIMEDOUT' || error.signal) {
      return {
        output: `${merged}\n[超时：${Math.round(timeoutMs / 1000)} 秒未完成，已中止]`,
        ok: false,
      };
    }
    if (error.status === 255) {
      return {
        output: `${merged}\n[ssh 执行失败：无法连接 ${host}（BatchMode 下需免密密钥）或远端 ssh 返回 255]`,
        ok: false,
      };
    }
    return { output: merged || `[命令失败：exit ${error.status ?? '?'}]`, ok: false };
  }
}

function escapeHtml(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function trimOutput(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  if (lines.length <= 26) return lines;
  return [...lines.slice(0, 20), '…', ...lines.slice(-6)];
}

function frameHtml({ title, chapter, step, total, command, output, cwd, note, label, badge, promptLine, barText, annotation }) {
  const cmdLine = escapeHtml(command).replace(/\n/g, '<br/>');
  const out = trimOutput(output)
    .map((line) => {
      const safe = escapeHtml(line);
      if (/^[^\s@]+@[^\s@]+:.*[#$]/.test(line) || line.startsWith('root@'))
        return `<div class="line prompt">${safe}</div>`;
      return `<div class="line">${safe || '&nbsp;'}</div>`;
    })
    .join('');

  return `<!doctype html><html><head><meta charset="utf-8"/>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; width: 1920px; height: 1080px; }
  body {
    background: #0b1220;
    color: #d7e3f4;
    font-family: "Noto Sans CJK SC", "Source Han Sans SC", "DejaVu Sans", sans-serif;
    padding: 56px 72px 150px;
    display: flex; flex-direction: column; gap: 24px;
  }
  .head { display: flex; align-items: baseline; justify-content: space-between; }
  .brand { font-size: 26px; letter-spacing: .18em; color: #6ea8fe; font-weight: 700; }
  .chapter { font-size: 24px; color: #8ea3c2; }
  .win {
    flex: 1; border-radius: 18px; overflow: hidden;
    background: #101a2e; border: 1px solid #23324d;
    box-shadow: 0 30px 80px rgba(0,0,0,.45);
    display: flex; flex-direction: column;
  }
  .bar {
    height: 54px; display: flex; align-items: center; gap: 12px; padding: 0 22px;
    background: #16233b; border-bottom: 1px solid #23324d; color: #8ea3c2; font-size: 20px;
  }
  .dot { width: 14px; height: 14px; border-radius: 50%; display: inline-block; }
  .dot.r { background: #ff5f57; } .dot.y { background: #febc2e; } .dot.g { background: #28c840; }
  .bar .spacer { flex: 1; }
  .term {
    flex: 1; padding: 30px 36px; overflow: hidden;
    font-family: "DejaVu Sans Mono", "JetBrains Mono", "Noto Sans Mono", monospace;
    font-size: 25px; line-height: 1.55; white-space: pre-wrap; word-break: break-all;
  }
  .line { color: #c8d6ea; }
  .line.prompt { color: #8ea3c2; }
  .cmd {
    color: #0b1220; background: #6ea8fe; display: inline-block;
    padding: 2px 10px; border-radius: 6px; font-weight: 700;
  }
  .cmdwrap { margin-bottom: 14px; }
  .cmdline { color: #6ea8fe; font-weight: 700; }
  .note { margin-top: 10px; color: #7f93b3; font-size: 22px; font-family: inherit; }
  .foot { display: flex; justify-content: space-between; color: #6b7f9e; font-size: 20px; }
  .badge { color: #0b1220; background: #7ee787; border-radius: 999px; padding: 3px 14px; font-weight: 700; }
  .annot { margin: -4px 0 0; padding: 10px 18px; border-radius: 12px; background: #4a2b12; border: 1px solid #8a5a24; color: #ffcf8f; font-size: 21px; }
</style></head><body>
  <div class="head">
    <div class="brand">OPENMAIC · 终端实操</div>
    <div class="chapter">${escapeHtml(chapter)}</div>
  </div>
  ${annotation ? `<div class="annot">⚠ ${escapeHtml(annotation)}</div>` : ''}
  <div class="win">
    <div class="bar">
      <span class="dot r"></span><span class="dot y"></span><span class="dot g"></span>
      <span>${escapeHtml(label)}${cwd ? ` — ${escapeHtml(cwd)}` : ''}</span>
      <span class="spacer"></span><span>${escapeHtml(barText ?? 'bash · 1920×1080 · 录制中')}</span>
    </div>
    <div class="term">
      <div class="cmdwrap"><span class="cmdline">${escapeHtml(promptLine ?? `${label}:${cwd}#`)}</span> <span class="cmd">${cmdLine}</span></div>
      ${note ? `<div class="note">${escapeHtml(note)}</div>` : ''}
      <div class="out">${out}</div>
    </div>
  </div>
  <div class="foot">
    <div>${escapeHtml(title)}</div>
    <div>步骤 ${step} / ${total}</div>
    <div class="badge">${escapeHtml(badge)}</div>
  </div>
</body></html>`;
}

async function tts(text, env, outPath) {
  const base = env.BAILIAN_BASE_URL?.trim();
  const key = env.BAILIAN_API_KEY?.trim();
  if (!base || !key) throw new Error('缺少 BAILIAN_BASE_URL / BAILIAN_API_KEY（.env.local）');
  const res = await fetch(`${base}/api/v1/services/aigc/multimodal-generation/generation`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'qwen3-tts-flash',
      input: { text, voice: 'Ethan', language_type: 'Chinese' },
      parameters: { rate: 1 },
    }),
  });
  if (!res.ok) throw new Error(`TTS ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  const url = data?.output?.audio?.url;
  if (!url) throw new Error(`TTS 无音频地址: ${JSON.stringify(data).slice(0, 300)}`);
  const audio = Buffer.from(await (await fetch(url)).arrayBuffer());
  writeFileSync(outPath, audio);
  return outPath;
}

function audioDuration(path) {
  try {
    const out = sh('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      path,
    ]).trim();
    return Number.parseFloat(out) || 0;
  } catch {
    return 0;
  }
}

/** 字幕切分：按标点切成 ≤maxChars 的单行 cue（默认 16–20 字），返回 [{text, chars}]。 */
function splitSubtitleCues(text, maxChars = 20) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const pieces = clean.split(/(?<=[。！？；，、,.!?;])/).filter((x) => x.trim());
  const cues = [];
  let buf = '';
  for (const piece of pieces) {
    if (buf && (buf + piece).length > maxChars) {
      cues.push(buf);
      buf = '';
    }
    // 中文开头、且整句只比上限长一点的，整句成一条（避免把英文命令切成两半）
    if (piece.length > maxChars && /^[\u4e00-\u9fa5]/.test(piece) && piece.length <= maxChars * 1.7) {
      cues.push(piece);
      buf = '';
      continue;
    }
    if (piece.length > maxChars) {
      let rest = piece;
      while (rest.length > maxChars) {
        let cut = rest.lastIndexOf(' ', maxChars);
        if (cut < maxChars * 0.4) cut = maxChars;
        cues.push(rest.slice(0, cut));
        rest = rest.slice(cut).replace(/^\s+/, '');
      }
      buf = rest;
    } else {
      buf += piece;
    }
  }
  if (buf.trim()) cues.push(buf);
  // 收尾整理：避免出现「以小写英文开头」的碎片 cue（会把命令切成 brief。 这类残句），
  // 碎片并入上一条；纯标点 cue 丢弃。
  const merged = [];
  for (const raw of cues.map((t) => t.trim()).filter(Boolean)) {
    const prev = merged[merged.length - 1];
    const fragment = /^[a-z0-9]/.test(raw) || raw.length < 6;
    if (prev && fragment) {
      merged[merged.length - 1] = `${prev}${raw}`;
      continue;
    }
    merged.push(raw);
  }
  return merged.filter((t) => /[\u4e00-\u9fa5A-Za-z0-9]/.test(t));
}

function assTime(seconds) {
  const total = Math.max(0, seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = Math.floor(total % 60);
  const cs = Math.round((total - Math.floor(total)) * 100);
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return `${h}:${pad(m)}:${pad(sec)}.${pad(Math.min(cs, 99))}`;
}

/** 生成单段字幕 ASS：白字黑边、底部居中，cue 时长按字数比例铺满该步时长。 */
function writeAss(path, narration, duration) {
  const cues = splitSubtitleCues(narration);
  if (!cues.length) return null;
  const totalChars = cues.reduce((a, c) => a + c.length, 0) || 1;
  const usable = Math.max(0.6, duration - 0.3);
  const events = [];
  let t = 0.15;
  for (const cue of cues) {
    const span = Math.max(0.9, (cue.length / totalChars) * usable);
    const end = Math.min(duration - 0.1, t + span);
    if (end <= t) break;
    events.push(
      `Dialogue: 0,${assTime(t)},${assTime(end)},Default,,0,0,0,,${cue.replaceAll('{', '(').replaceAll('}', ')')}`,
    );
    t = end;
  }
  const ass = `[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Noto Sans CJK SC,48,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,0,2,80,80,46,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join('\n')}
`;
  writeFileSync(path, ass, 'utf8');
  return path;
}

/** 真机 transcript 切段：支持「提示符+命令同一行」与「提示符单独一行、下一行才是命令」，跳过注释与分节线。 */
/** 真机 transcript 切段：支持「提示符+命令同一行」与「提示符单独一行、下一行才是命令」，跳过注释与分节线。 */
function parseTranscript(text, fallbackPrompt = '<AR1>') {
  // 提示符可带空格也可紧贴命令（真机 transcript 里常见 [AR1]save）
  const PROMPT_ANY = /^\s*(<[^<>\n]{1,40}>|\[[^\[\]\n]{1,80}\])\s*(.*)$/;
  const LOG_LINE = /^\s*[A-Z][a-z]{2}\s+\d{1,2}\s+\d{4}\s+\d{2}:\d{2}:\d{2}|%%\d{2}/;
  const lines = text.replace(/\r/g, '').split('\n');
  const steps = [];
  let cur = null;
  let pendingPrompt = null;
  const flush = () => {
    if (cur && cur.cmd) steps.push({ ...cur, output: cur.output.replace(/\n+$/, '') });
    cur = null;
  };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) {
      if (cur && cur.output) cur.output += '\n';
      continue;
    }
    if (/^\s*#/.test(line) || /^\s*={3,}/.test(line)) continue;
    const pm = PROMPT_ANY.exec(line);
    if (pm && pm[2].trim()) {
      flush();
      cur = { prompt: pm[1], cmd: pm[2].trim(), output: '' };
      pendingPrompt = null;
      continue;
    }
    if (pm) {
      // 提示符单独一行：只记录，等下一行真正的命令；中间可能夹设备异步日志
      pendingPrompt = pm[1];
      continue;
    }
    if (pendingPrompt && LOG_LINE.test(line)) {
      if (cur) cur.output += (cur.output ? '\n' : '') + line;
      continue;
    }
    if (pendingPrompt) {
      flush();
      cur = { prompt: pendingPrompt, cmd: line.trim(), output: '' };
      pendingPrompt = null;
      continue;
    }
    if (cur) {
      cur.output += (cur.output ? '\n' : '') + line;
    } else {
      cur = { prompt: fallbackPrompt, cmd: line.trim(), output: '' };
    }
  }
  flush();
  if (!steps.length) {
    for (const block of text.replace(/\r/g, '').split(/\n\s*\n/)) {
      const ls = block.split('\n').filter((x) => x.trim() && !/^\s*#/.test(x) && !/^\s*={3,}/.test(x));
      if (!ls.length) continue;
      steps.push({ prompt: fallbackPrompt, cmd: ls[0].trim(), output: ls.slice(1).join('\n') });
    }
  }
  return steps
    .filter((x) => x.cmd)
    .map((x) => ({ prompt: x.prompt, cmd: x.cmd, output: x.output }));
}

function purposesForChapter(transcriptDir) {
  const candidates = [
    resolve(transcriptDir, '..', 'chapters.json'),
    resolve(ROOT, 'scripts/gs2026/huawei-real/chapters.json'),
  ];
  const dirName = basename(transcriptDir);
  const chapterNo = Number((dirName.match(/(\d+)/) ?? [])[1] ?? 0);
  for (const file of candidates) {
    try {
      const data = JSON.parse(readFileSync(file, 'utf8'));
      const list = Array.isArray(data.chapters) ? data.chapters : [];
      const entry = list.find((c) => Number(c.chapter) === chapterNo) ?? list[0];
      if (!entry) continue;
      const map = new Map();
      for (const cmds of Object.values(entry.devices ?? {})) {
        for (const pair of Array.isArray(cmds) ? cmds : []) {
          if (Array.isArray(pair) && pair[0]) map.set(String(pair[0]).trim(), String(pair[1] ?? ''));
        }
      }
      if (map.size) return { map, title: entry.title ?? '', chapterNo: Number(entry.chapter) || chapterNo };
    } catch { /* ignore */ }
  }
  return { map: new Map(), title: '', chapterNo };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const specPath = resolve(ROOT, args.spec ?? 'scripts/gs2026/terminal-video/chapter2-lab.json');
  const outPath = resolve(ROOT, args.out ?? 'docs/gs2026/samples/2.4-lab.mp4');
  const transcriptPath = typeof args.transcript === 'string' ? resolve(ROOT, args.transcript) : null;
  const transcriptDir = typeof args['transcript-dir'] === 'string' ? resolve(ROOT, args['transcript-dir']) : null;
  const replay = Boolean(transcriptPath || transcriptDir);
  const host = typeof args.host === 'string' ? args.host : typeof args.ssh === 'string' ? args.ssh : null;
  const timeoutMs = Math.max(5, Number(args.timeout ?? 180)) * 1000;
  const container = process.env.TERM_CONTAINER ?? 'gs2026-lab';
  const env = readEnvLocal();
  const readJsonIfExists = (path) => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return {}; } };

  let spec;
  if (transcriptDir) {
    const meta = readJsonIfExists(resolve(transcriptDir, 'meta.json'));
    const raw = readFileSync(resolve(transcriptDir, 'transcript.txt'), 'utf8');
    const narrations = (() => {
      try {
        return readFileSync(resolve(transcriptDir, 'narration.txt'), 'utf8')
          .split('\n')
          .map((x) => x.trim())
          .filter((x) => x && !x.startsWith('#'));
      } catch { return []; }
    })();
    const parsed = parseTranscript(raw, meta.prompt ?? '<AR1>');
    const { map: purposeMap, title: chapterTitle, chapterNo } = purposesForChapter(transcriptDir);
    const fallbackNarration = (step) => {
      const purpose = purposeMap.get(step.cmd);
      return purpose ? `${purpose}，输入 ${step.cmd}。` : `输入命令 ${step.cmd}。`;
    };
    spec = {
      title: meta.title ?? (chapterTitle ? `M4 · 第${chapterNo}章 ${chapterTitle}` : 'M4 · 真机 transcript'),
      chapter: meta.chapter ?? '',
      label: meta.label ?? 'AR1',
      badge: meta.badge ?? 'AR1000V · VRP V300R022 · 真机回放',
      barText: meta.barText ?? '真机 transcript · 按提示符回放',
      annotation: meta.annotation,
      minSeconds: meta.minSeconds ?? 4.5,
      steps: parsed.map((step, i) => ({
        ...step,
        narration: narrations[i] ?? step.narration ?? fallbackNarration(step),
      })),
    };
    process.stdout.write(`[transcript-dir] ${transcriptDir} → ${spec.steps.length} 步\n`);
  } else {
    spec = JSON.parse(readFileSync(transcriptPath ?? specPath, 'utf8'));
  }

  const label = typeof args.label === 'string' ? args.label : (spec.label ?? 'root@debian13');
  const badge = typeof args.badge === 'string' ? args.badge : (spec.badge ?? 'Debian 13 · 真实命令回放');
  const mode = transcriptDir
    ? `transcript-dir（回放真机 transcript，不执行命令）`
    : transcriptPath
      ? 'transcript（回放已录制输出，不执行命令）'
      : host
        ? `ssh ${host}`
        : `docker exec ${container}`;
  process.stdout.write(`[mode] ${mode}（单条超时 ${timeoutMs / 1000}s）\n`);

  const run = (cmd, cwd) => {
    if (host) return runSsh(host, cmd, cwd, timeoutMs);
    try {
      return { output: runDocker(container, cmd, cwd), ok: true };
    } catch (error) {
      const merged = `${error.stdout ?? ''}${error.stderr ?? ''}`;
      return { output: merged || String(error.message), ok: false };
    }
  };

  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(WORK, { recursive: true });
  mkdirSync(dirname(outPath), { recursive: true });

  if (!replay && Array.isArray(spec.prepare)) {
    for (const cmd of spec.prepare) {
      const result = run(cmd, '/root');
      process.stdout.write(`[prepare] ${cmd.split('\n')[0].slice(0, 70)} → ${result.ok ? 'ok' : '失败（忽略）'}\n`);
    }
  }

  if (!replay && Array.isArray(spec.reset)) {
    for (const cmd of spec.reset) {
      run(cmd, '/root');
    }
    process.stdout.write(`[reset] ${spec.reset.length} 条清理命令\n`);
  }

  // 1) 逐条执行命令，采集真实输出（transcript 模式直接回放）
  const steps = [];
  if (replay) {
    for (const step of spec.steps) steps.push({ ...step, output: step.output ?? '' });
    process.stdout.write(`[transcript] 回放 ${steps.length} 步：${transcriptDir ?? transcriptPath}\n`);
  } else for (let i = 0; i < spec.steps.length; i++) {
    const step = spec.steps[i];
    const cmd = step.cmd.trim();
    const result = run(cmd, step.cwd ?? '/root');
    const output = result.output;
    steps.push({ ...step, output });
    process.stdout.write(
      `[run ${i + 1}/${spec.steps.length}]${result.ok ? '' : ' (非零退出)'} ${cmd.split('\n')[0]}\n`,
    );
  }

  // 2) 截图 + TTS
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome-stable',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const segments = [];

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const html = frameHtml({
      title: spec.title,
      chapter: spec.chapter ?? '',
      step: i + 1,
      total: steps.length,
      command: step.cmd,
      output: step.output,
      cwd: step.cwd ?? spec.cwd ?? '/root',
      note: step.note,
      label: step.node ?? label,
      badge,
      promptLine: step.prompt,
      barText: spec.barText,
      annotation: spec.annotation,
    });
    const framePath = resolve(WORK, `frame-${String(i + 1).padStart(2, '0')}.png`);
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(() => {
      const term = document.querySelector('.term');
      if (!term) return;
      let size = 25;
      while (size > 14 && term.scrollHeight > term.clientHeight) {
        size -= 1;
        term.style.fontSize = `${size}px`;
      }
    });
    await page.screenshot({ path: framePath });

    const audioPath = resolve(WORK, `tts-${String(i + 1).padStart(2, '0')}.wav`);
    let audio = 0;
    if (step.narration) {
      try {
        await tts(step.narration, env, audioPath);
        audio = audioDuration(audioPath);
      } catch (error) {
        process.stdout.write(`  TTS 失败，使用静音：${error.message}\n`);
      }
    }
    const minHold = Number(step.seconds ?? spec.minSeconds ?? 4.5);
    const duration = Math.max(minHold, audio > 0 ? audio + 1.0 : 0);
    // 中文字幕：每步一段 ASS，cue 时间轴铺满该步时长（可用 --subs off 关闭）
    const subPath = args.subs === 'off' || !step.narration
      ? null
      : writeAss(resolve(WORK, `sub-${String(i + 1).padStart(2, '0')}.ass`), step.narration, duration);
    segments.push({ framePath, audioPath: audio > 0 ? audioPath : null, duration, subPath });
    process.stdout.write(`  frame ${i + 1}: ${duration.toFixed(1)}s\n`);
  }
  await browser.close();

  // 3) 每步合成 → concat
  const listFile = resolve(WORK, 'segments.txt');
  const lines = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const segPath = resolve(WORK, `seg-${String(i + 1).padStart(2, '0')}.mp4`);
    const ffArgs = ['-y', '-loop', '1', '-framerate', '30', '-i', seg.framePath];
    if (seg.audioPath) ffArgs.push('-i', seg.audioPath);
    // 无旁白时补一条静音音轨；输入必须写在输出参数之前
    else ffArgs.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
    if (seg.audioPath) ffArgs.push('-af', 'apad');
    if (seg.subPath) {
      const filterPath = seg.subPath.replaceAll('\\', '/').replaceAll("'", "'\\''").replaceAll(':', '\\:');
      ffArgs.push('-vf', `subtitles=filename='${filterPath}'`);
    }
    ffArgs.push(
      '-t',
      seg.duration.toFixed(2),
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-r',
      '30',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-ar',
      '48000',
      '-ac',
      '2',
    );
    ffArgs.push(segPath);
    sh('ffmpeg', ffArgs, { stdio: 'ignore' });
    lines.push(`file '${segPath}'`);
  }
  writeFileSync(listFile, lines.join('\n') + '\n');
  sh('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', outPath], {
    stdio: 'ignore',
  });

  const total = sh('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'default=noprint_wrappers=1:nokey=1',
    outPath,
  ]).trim();
  process.stdout.write(`\n成片：${outPath}\n时长：${Number(total).toFixed(1)} 秒\n`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
