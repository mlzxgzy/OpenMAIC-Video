import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

// scaffold.mjs 是命令行脚本（顶层执行、无导出），所以这里按真实用法跑一遍：
// 写一份最小 spec → 用 node 生成导入 JSON → 断言各平台 brief 的实验环境口径。
const SCRIPT = path.resolve(__dirname, '../../../scripts/gs2026/factory/scaffold.mjs');

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface ChapterDoc {
  items: { title: string; kind: string; brief: string }[];
}

function runScaffold(spec: Record<string, unknown>): { explain: string[]; lab: string[] } {
  const dir = mkdtempSync(path.join(tmpdir(), 'gs2026-scaffold-'));
  tempDirs.push(dir);
  const specPath = path.join(dir, 'spec.json');
  writeFileSync(specPath, JSON.stringify(spec), 'utf8');
  const outDir = path.join(dir, 'out');
  execFileSync(process.execPath, [SCRIPT, '--spec', specPath, '--out', outDir], { encoding: 'utf8' });

  const doc = JSON.parse(
    readFileSync(path.join(outDir, `${String(spec.module)}-c1.json`), 'utf8'),
  ) as ChapterDoc;
  return {
    explain: doc.items.filter((item) => item.kind === 'explain').map((item) => item.brief),
    lab: doc.items.filter((item) => item.kind === 'lab').map((item) => item.brief),
  };
}

const spec = (platform: string, name: string) => ({
  module: 'T',
  name,
  platform,
  chapters: [
    {
      code: 'c1',
      title: '第1章 设备基础',
      units: [
        {
          title: '1.1 命令行基础',
          objective: '熟悉命令行',
          topics: ['命令行', '视图'],
          commands: ['show version'],
        },
      ],
    },
  ],
});

describe('scaffold · Cisco brief 的实验环境口径', () => {
  it('讲解条目写 GNS3 2.2 的 c3725 与 vIOS-L2，不再写 IOSv 15.2', () => {
    const { explain, lab } = runScaffold(spec('cisco', '网络构建（Cisco）'));
    const brief = explain.join('\n');
    expect(brief).toContain('dynamips c3725');
    expect(brief).toContain('vIOS-L2');
    expect(brief).toContain('不使用 IOL/CSR/IOS-XE');
    expect(brief).not.toContain('IOSv 15.2');
    // 代码块语言标注与课件元素 language: cisco 对齐，避免模型写 cli
    expect(brief).toContain('语言标注 cisco');
    expect(brief).not.toContain('语言标注 cli');

    const labBrief = lab.join('\n');
    expect(labBrief).toContain('GNS3 2.2');
    expect(labBrief).toContain('c3725');
    expect(labBrief).not.toMatch(/EVE-NG|Packet Tracer/);
  });

  it('华为条目仍写 AR6120 / S5735 / V300R022（无回归）', () => {
    const { explain } = runScaffold(spec('huawei', '网络排错（华为 VRP）'));
    const brief = explain.join('\n');
    expect(brief).toContain('AR6120');
    expect(brief).toContain('S5735');
    expect(brief).toContain('V300R022');
    expect(brief).toContain('GNS3 2.2');
    expect(brief).not.toContain('c3725');
  });

  it('linux 条目不带 Cisco 实验环境字样（无回归）', () => {
    const { explain } = runScaffold(spec('linux', 'Linux 系统管理'));
    const brief = explain.join('\n');
    expect(brief).not.toContain('c3725');
    expect(brief).not.toContain('vIOS-L2');
  });
});
