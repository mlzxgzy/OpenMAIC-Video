#!/usr/bin/env node
// 15047 Windows 操作片合成器：frames.json → 1920x1080 mp4（标注 + TTS 旁白）
//
//   node scripts/gs2026/win/compose.mjs --work .tmp/winvids/ch1 \
//     --out docs/gs2026/deliver/M1-CH01/01-教学资源包/视频/M1-CH01-VIDEO-LAB-系统部署与基础环境综合实操.mp4
//
// 每步把采集到的 PNG 按步时长均分（25fps / libx264），叠加顶部章节条、底部中文字幕、
// 右上角实验标记；旁白用百炼 qwen3-tts-flash（Ethan），失败则补静音。分段 concat 后混音频。
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../../..');
const FONT = '/usr/share/fonts/adobe-source-han-sans/SourceHanSansCN-Regular.otf';
const FONT_BOLD = '/usr/share/fonts/adobe-source-han-sans/SourceHanSansCN-Bold.otf';
const FPS = 25;
const W = 1920;
const H = 1080;

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (!t.startsWith('--')) continue;
    const eq = t.indexOf('=');
    if (eq > 0) out[t.slice(2, eq)] = t.slice(eq + 1);
    else out[t.slice(2)] = argv[++i];
  }
  return out;
}

function envLocal() {
  const env = {};
  const p = resolve(ROOT, '.env.local');
  if (!existsSync(p)) return env;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return env;
}

async function tts(text, env, outPath) {
  const base = env.BAILIAN_BASE_URL?.trim();
  const key = env.BAILIAN_API_KEY?.trim();
  if (!base || !key) throw new Error('缺少 BAILIAN_BASE_URL / BAILIAN_API_KEY');
  const res = await fetch(`${base}/api/v1/services/aigc/multimodal-generation/generation`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'qwen3-tts-flash',
      input: { text, voice: 'Ethan', language_type: 'Chinese' },
      parameters: { rate: 1 },
    }),
  });
  if (!res.ok) throw new Error(`TTS ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  const url = data?.output?.audio?.url;
  if (!url) throw new Error(`TTS 无音频: ${JSON.stringify(data).slice(0, 200)}`);
  writeFileSync(outPath, Buffer.from(await (await fetch(url)).arrayBuffer()));
  return outPath;
}

const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });

function durationOf(file) {
  const out = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  return Number.parseFloat(out.trim()) || 0;
}

function esc(text) {
  return String(text)
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, '\u2019')
    .replace(/%/g, '\\%')
    .replace(/\n/g, ' ');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.work || !args.out) {
    console.error('用法: compose.mjs --work <frames.json 所在目录> --out <mp4> [--speed 1.0]');
    process.exit(2);
  }
  const work = resolve(ROOT, args.work);
  const manifest = JSON.parse(readFileSync(resolve(work, 'frames.json'), 'utf8'));
  const out = resolve(ROOT, args.out);
  mkdirSync(resolve(out, '..'), { recursive: true });
  const segDir = resolve(work, 'segments');
  rmSync(segDir, { recursive: true, force: true });
  mkdirSync(segDir, { recursive: true });
  const env = envLocal();

  const steps = manifest.steps.filter((s) => s.frames.filter((f) => existsSync(f)).length > 0);
  const total = steps.length;
  const plans = [];
  const segFiles = [];

  for (let n = 0; n < steps.length; n++) {
    const step = steps[n];
    const frames = step.frames.filter((f) => existsSync(f));
    const tag = String(step.index).padStart(2, '0');
    const ttsPath = resolve(segDir, `tts-${tag}.wav`);
    let audioDur = 0;
    if (step.narration) {
      try {
        await tts(step.narration, env, ttsPath);
        audioDur = durationOf(ttsPath);
      } catch (err) {
        console.error(`  TTS 失败（步骤 ${step.index}）：${String(err.message).slice(0, 140)} → 静音`);
      }
    }
    const stepDur = Math.max(3.4, audioDur + 0.9);
    const perFrame = stepDur / frames.length;
    const seq = n + 1;

    const header = `${manifest.title || ''}  ·  步骤 ${seq}/${total}`;
    const draw = [
      `drawbox=x=0:y=0:w=${W}:h=92:color=0x0d2b4e@0.92:t=fill`,
      `drawtext=fontfile=${FONT_BOLD}:text='${esc(header)}':fontcolor=white:fontsize=38:x=48:y=26`,
      `drawtext=fontfile=${FONT}:text='${esc(manifest.badge || '')}':fontcolor=0xbcd6f5:fontsize=26:x=w-text_w-48:y=34`,
      `drawbox=x=0:y=${H - 176}:w=${W}:h=176:color=0x000000@0.78:t=fill`,
      `drawtext=fontfile=${FONT_BOLD}:text='${esc(step.caption)}':fontcolor=0xffe08a:fontsize=40:x=(w-text_w)/2:y=${H - 146}`,
      `drawtext=fontfile=${FONT}:text='${esc(`实验 ${String(seq).padStart(2, '0')} / ${String(total).padStart(2, '0')}`)}':fontcolor=0x9db8d2:fontsize=24:x=48:y=${H - 58}`,
    ].join(',');

    for (let i = 0; i < frames.length; i++) {
      const seg = resolve(segDir, `s${tag}-${i + 1}.mp4`);
      run('ffmpeg', [
        '-y', '-loglevel', 'error',
        '-loop', '1', '-framerate', String(FPS), '-i', frames[i],
        '-t', perFrame.toFixed(3),
        '-vf', `scale=-2:${H}:flags=lanczos,pad=${W}:${H}:(ow-iw)/2:0:color=0x101010,${draw},format=yuv420p`,
        '-r', String(FPS), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20',
        '-movflags', '+faststart', seg,
      ]);
      segFiles.push(seg);
    }
    plans.push({ index: step.index, seq, frames: frames.length, stepDur, ttsPath: existsSync(ttsPath) ? ttsPath : null });
    console.error(`  步骤 ${seq}/${total}（原 ${step.index}）: ${frames.length} 帧 × ${perFrame.toFixed(2)}s = ${stepDur.toFixed(1)}s`);
  }

  const listPath = resolve(segDir, 'video.txt');
  writeFileSync(listPath, segFiles.map((f) => `file '${f}'`).join('\n') + '\n');
  const videoOnly = resolve(segDir, 'video-only.mp4');
  run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', videoOnly]);
  const totalDur = durationOf(videoOnly);

  const audioOut = resolve(segDir, 'audio.m4a');
  const inputs = [];
  const filters = [];
  plans.forEach((p, i) => {
    if (p.ttsPath) {
      inputs.push('-i', p.ttsPath);
      filters.push(`[${i}:a]apad=whole_dur=${p.stepDur.toFixed(3)},aresample=48000[a${i}]`);
    } else {
      inputs.push('-f', 'lavfi', '-t', p.stepDur.toFixed(3), '-i', 'anullsrc=r=48000:cl=mono');
      filters.push(`[${i}:a]anull[a${i}]`);
    }
  });
  const concat = `${plans.map((_, i) => `[a${i}]`).join('')}concat=n=${plans.length}:v=0:a=1[aout]`;
  run('ffmpeg', [
    '-y', '-loglevel', 'error',
    ...inputs,
    '-filter_complex', `${filters.join(';')};${concat}`,
    '-map', '[aout]', '-t', totalDur.toFixed(3), '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', audioOut,
  ]);

  run('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-i', videoOnly, '-i', audioOut,
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-shortest',
    '-movflags', '+faststart', out,
  ]);

  const dur = durationOf(out);
  const probe = run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate', '-of', 'csv=p=0', out]).trim();
  console.error(`\n成片：${args.out}\n  ${dur.toFixed(1)}s / ${probe} / ${(readFileSync(out).length / 1048576).toFixed(2)} MB`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
