#!/usr/bin/env node
/**
 * 把一章的 DOCX / PDF / XLSX 上传到课程台，界面「文档」里即可打开。
 *
 * 用法：
 *   COURSE_DESK_COOKIE="anonymous_id=..." node scripts/gs2026/factory/attach-docs.mjs \
 *     --course course-xxxx --dir docs/gs2026/samples --pattern '2-'
 *
 * 同名文件覆盖，重新生成文档后重跑即可。
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) {
  args.set(process.argv[i].replace(/^--/, ''), process.argv[i + 1]);
}
const course = args.get('course');
const dir = args.get('dir') ?? 'docs/gs2026/samples';
const pattern = args.get('pattern') ?? '';
const base = process.env.COURSE_DESK_BASE ?? 'http://127.0.0.1:3000';
const cookie = process.env.COURSE_DESK_COOKIE ?? '';

if (!course) {
  console.error('缺少 --course');
  process.exit(1);
}

const allowed = new Set(['.docx', '.pdf', '.xlsx', '.zip']);
const names = (await fs.readdir(dir))
  .filter((name) => name.includes(pattern) && allowed.has(path.extname(name).toLowerCase()))
  .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));

if (names.length === 0) {
  console.error(`目录里没有匹配 ${pattern || '*'} 的文档`);
  process.exit(1);
}

let failed = 0;
for (const name of names) {
  const body = await fs.readFile(path.join(dir, name));
  const url = `${base}/api/courses/${encodeURIComponent(course)}/documents?fileName=${encodeURIComponent(name)}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', ...(cookie ? { cookie } : {}) },
    body,
  });
  if (!response.ok) {
    failed += 1;
    console.error(`✗ ${name} → ${response.status} ${(await response.text()).slice(0, 120)}`);
    continue;
  }
  console.log(`✓ ${name} (${(body.byteLength / 1024).toFixed(1)} KB)`);
}

if (failed > 0) process.exit(1);
