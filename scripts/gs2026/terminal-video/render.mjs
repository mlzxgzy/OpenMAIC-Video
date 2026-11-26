#!/usr/bin/env node
// 终端操作片渲染器（B7a 打样版）
//
// 用法：
//   node scripts/gs2026/terminal-video/render.mjs \
//     --spec scripts/gs2026/terminal-video/chapter2-lab.json \
//     --out docs/gs2026/samples/2.4-lab.mp4
//
// 流程：docker exec 逐条执行命令 → Playwright 截终端画面 → 百炼 TTS 旁白 →
//       ffmpeg 每步合成 → concat 成片。
//
// 约定：spec.steps[].cmd 是真实命令；narration 是旁白。容器默认 gs2026-lab（Debian 12）。

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const ROOT = resolve(import.meta.dirname, '../../..');
const WORK = resolve(ROOT, '.tmp/gs2026-terminal');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    out[key] = argv[i + 1];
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

function escapeHtml(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function trimOutput(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  if (lines.length <= 20) return lines;
  return [...lines.slice(0, 14), '…', ...lines.slice(-4)];
}

function frameHtml({ title, chapter, step, total, command, output, cwd, note }) {
  const cmdLine = escapeHtml(command).replace(/\n/g, '<br/>');
  const out = trimOutput(output)
    .map((line) => {
      const safe = escapeHtml(line);
      if (/^[^\s@]+@[^\s@]+:.*\$/.test(line) || line.startsWith('root@debian'))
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
    padding: 56px 72px;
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
</style></head><body>
  <div class="head">
    <div class="brand">OPENMAIC · 终端实操</div>
    <div class="chapter">${escapeHtml(chapter)}</div>
  </div>
  <div class="win">
    <div class="bar">
      <span class="dot r"></span><span class="dot y"></span><span class="dot g"></span>
      <span>root@debian12 — ${escapeHtml(cwd)}</span>
      <span class="spacer"></span><span>bash · 1920×1080 · 录制中</span>
    </div>
    <div class="term">
      <div class="cmdwrap"><span class="cmdline">root@debian12:${escapeHtml(cwd)}#</span> <span class="cmd">${cmdLine}</span></div>
      <div class="out">${out}</div>
      ${note ? `<div class="note">${escapeHtml(note)}</div>` : ''}
    </div>
  </div>
  <div class="foot">
    <div>${escapeHtml(title)}</div>
    <div>步骤 ${step} / ${total}</div>
    <div class="badge">Debian 12 · 真实命令回放</div>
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const specPath = resolve(ROOT, args.spec ?? 'scripts/gs2026/terminal-video/chapter2-lab.json');
  const outPath = resolve(ROOT, args.out ?? 'docs/gs2026/samples/2.4-lab.mp4');
  const container = process.env.TERM_CONTAINER ?? 'gs2026-lab';
  const env = readEnvLocal();
  const spec = JSON.parse(readFileSync(specPath, 'utf8'));

  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(WORK, { recursive: true });
  mkdirSync(dirname(outPath), { recursive: true });

  if (Array.isArray(spec.reset)) {
    for (const cmd of spec.reset) {
      try {
        sh('docker', ['exec', '-w', '/root', container, 'bash', '-lc', cmd], { stdio: 'ignore' });
      } catch {
        /* reset 命令允许失败：首次运行时对象本就不存在 */
      }
    }
    process.stdout.write(`[reset] ${spec.reset.length} 条清理命令\n`);
  }

  // 1) 逐条执行命令，采集真实输出
  const steps = [];
  for (let i = 0; i < spec.steps.length; i++) {
    const step = spec.steps[i];
    const cmd = step.cmd.trim();
    let output = '';
    try {
      output = sh('docker', [
        'exec',
        '-w',
        step.cwd ?? '/root',
        container,
        'bash',
        '-lc',
        `export LANG=C.UTF-8 LC_ALL=C.UTF-8; { ${cmd} ; } 2>&1`,
      ]);
    } catch (error) {
      output = `${error.stdout ?? ''}${error.stderr ?? ''}` || String(error.message);
    }
    steps.push({ ...step, output });
    process.stdout.write(`[run ${i + 1}/${spec.steps.length}] ${cmd.split('\n')[0]}\n`);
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
      cwd: step.cwd ?? '/root',
      note: step.note,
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
    const duration = Math.max(4.5, audio > 0 ? audio + 1.0 : 0);
    segments.push({ framePath, audioPath: audio > 0 ? audioPath : null, duration });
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
    if (seg.audioPath) ffArgs.push('-af', 'apad', '-shortest');
    else ffArgs.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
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
