#!/usr/bin/env node
// 章节培训手册生成器（B3 打样版）
//
// 用法：
//   node scripts/gs2026/handbook/build.mjs \
//     --content scripts/gs2026/handbook/chapter2.json \
//     --out docs/gs2026/samples/2-用户权限与文件访问控制-培训手册.docx
//
// 输出：docx（封面 / 章概述 / 学习目标 / 知识地图 / 各单元 / 实操 / 验收清单 /
//       样题 / 附录），表格与代码块均使用 docx 原生能力，不依赖外部服务。

import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  PageBreak,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

const ROOT = resolve(import.meta.dirname, '../../..');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) out[argv[i].replace(/^--/, '')] = argv[i + 1];
  return out;
}

const FONT_BODY = 'Microsoft YaHei';
const FONT_MONO = 'JetBrains Mono';

function h1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 360, after: 160 },
    children: [new TextRun({ text, bold: true, size: 32, font: FONT_BODY, color: '1F3A5F' })],
  });
}
function h2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 260, after: 120 },
    children: [new TextRun({ text, bold: true, size: 26, font: FONT_BODY, color: '2E5C8A' })],
  });
}
function h3(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_3,
    spacing: { before: 200, after: 80 },
    children: [new TextRun({ text, bold: true, size: 23, font: FONT_BODY, color: '33566F' })],
  });
}
function p(text, opts = {}) {
  return new Paragraph({
    spacing: { after: 90, line: 320 },
    children: [new TextRun({ text, size: 21, font: FONT_BODY, ...opts })],
  });
}
function bullets(items) {
  return items.map(
    (text) =>
      new Paragraph({
        bullet: { level: 0 },
        spacing: { after: 40 },
        children: [new TextRun({ text, size: 21, font: FONT_BODY })],
      }),
  );
}
function numbered(items) {
  return items.map(
    (text, i) =>
      new Paragraph({
        spacing: { after: 60 },
        children: [
          new TextRun({ text: `${i + 1}. `, bold: true, size: 21, font: FONT_BODY }),
          new TextRun({ text, size: 21, font: FONT_BODY }),
        ],
      }),
  );
}
function code(text) {
  return new Paragraph({
    spacing: { before: 60, after: 120 },
    shading: { type: ShadingType.CLEAR, fill: 'F2F5F9' },
    border: {
      top: { style: BorderStyle.SINGLE, size: 2, color: 'D5DEE8' },
      bottom: { style: BorderStyle.SINGLE, size: 2, color: 'D5DEE8' },
      left: { style: BorderStyle.SINGLE, size: 2, color: 'D5DEE8' },
      right: { style: BorderStyle.SINGLE, size: 2, color: 'D5DEE8' },
    },
    children: String(text)
      .split(/\r?\n/)
      .flatMap((line, i) => [
        ...(i > 0 ? [new TextRun({ text: '', break: 1 })] : []),
        new TextRun({ text: line || ' ', font: FONT_MONO, size: 18, color: '1B2B40' }),
      ]),
  });
}

function table(headers, rows, widths) {
  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map(
      (text, i) =>
        new TableCell({
          width: { size: widths?.[i] ?? 25, type: WidthType.PERCENTAGE },
          shading: { type: ShadingType.CLEAR, fill: 'E8EFF7' },
          children: [
            new Paragraph({
              spacing: { before: 60, after: 60 },
              children: [new TextRun({ text, bold: true, size: 19, font: FONT_BODY })],
            }),
          ],
        }),
    ),
  });
  const bodyRows = rows.map(
    (row) =>
      new TableRow({
        children: row.map(
          (text, i) =>
            new TableCell({
              width: { size: widths?.[i] ?? 25, type: WidthType.PERCENTAGE },
              children: [
                new Paragraph({
                  spacing: { before: 50, after: 50 },
                  children: [new TextRun({ text: String(text), size: 19, font: FONT_BODY })],
                }),
              ],
            }),
        ),
      }),
  );
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 2, color: 'C9D4E0' },
      bottom: { style: BorderStyle.SINGLE, size: 2, color: 'C9D4E0' },
      left: { style: BorderStyle.SINGLE, size: 2, color: 'C9D4E0' },
      right: { style: BorderStyle.SINGLE, size: 2, color: 'C9D4E0' },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 2, color: 'DCE5EF' },
      insideVertical: { style: BorderStyle.SINGLE, size: 2, color: 'DCE5EF' },
    },
    rows: [headerRow, ...bodyRows],
  });
}

function cover(meta) {
  const lines = [
    new Paragraph({ spacing: { before: 1800 } }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: meta.series, size: 24, font: FONT_BODY, color: '6B7F9E' })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 200, after: 120 },
      children: [
        new TextRun({ text: meta.title, bold: true, size: 52, font: FONT_BODY, color: '1F3A5F' }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: meta.subtitle, size: 26, font: FONT_BODY, color: '2E5C8A' })],
    }),
    new Paragraph({ spacing: { before: 600 } }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          text: `${meta.version} · ${meta.date}`,
          size: 21,
          font: FONT_BODY,
          color: '6B7F9E',
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 120 },
      children: [
        new TextRun({
          text: '适用基线：Debian 12 / systemd 252 / bash 5.2',
          size: 19,
          font: FONT_BODY,
          color: '6B7F9E',
        }),
      ],
    }),
    new Paragraph({ children: [new PageBreak()] }),
  ];
  return lines;
}

function build(content) {
  const children = [...cover(content.meta)];

  children.push(h1('1. 章概述'));
  children.push(p(content.overview.intro));
  children.push(h2('1.1 本章包含的单元'));
  children.push(
    table(
      ['单元', '主题', '关键命令', '产出'],
      content.overview.units.map((u) => [u.id, u.title, u.commands, u.output]),
      [10, 30, 38, 22],
    ),
  );
  children.push(h2('1.2 学习路径'));
  children.push(...numbered(content.overview.path));

  children.push(h1('2. 学习目标'));
  children.push(...bullets(content.objectives));

  children.push(h1('3. 前置条件与环境'));
  children.push(...bullets(content.prerequisites.bullets));
  children.push(code(content.prerequisites.check));

  children.push(h1('4. 知识地图'));
  children.push(table(['能力域', '要解决的问题', '对应单元'], content.map.rows, [24, 50, 26]));

  for (const section of content.sections) {
    children.push(h1(`${section.no}. ${section.title}`));
    children.push(p(section.intro));
    if (section.concepts) {
      children.push(h2(`${section.no}.1 关键概念`));
      for (const c of section.concepts) {
        children.push(h3(c.title));
        children.push(p(c.body));
      }
    }
    if (section.commands?.length) {
      children.push(h2(`${section.no}.2 命令清单`));
      children.push(
        table(
          ['命令', '作用', '示例'],
          section.commands.map((c) => [c.cmd, c.purpose, c.example]),
          [24, 30, 46],
        ),
      );
    }
    if (section.steps?.length) {
      children.push(h2(`${section.no}.3 操作步骤`));
      for (const step of section.steps) {
        children.push(h3(step.title));
        children.push(p(step.body));
        if (step.code) children.push(code(step.code));
        if (step.expect)
          children.push(p(`预期结果：${step.expect}`, { italics: true, color: '4A6B8A' }));
      }
    }
    if (section.errors?.length) {
      children.push(h2(`${section.no}.4 常见错误与排查`));
      children.push(table(['现象', '原因', '处理'], section.errors, [34, 33, 33]));
    }
  }

  children.push(h1(`${content.lab.no}. 章末实操任务`));
  children.push(p(content.lab.intro));
  children.push(h2(`${content.lab.no}.1 任务步骤`));
  for (const step of content.lab.steps) {
    children.push(h3(step.title));
    children.push(p(step.body));
    if (step.code) children.push(code(step.code));
    if (step.expect) children.push(p(`验收：${step.expect}`, { italics: true, color: '4A6B8A' }));
  }
  children.push(h2(`${content.lab.no}.2 验收清单`));
  children.push(table(['检查项', '命令', '通过标准'], content.lab.checklist, [26, 38, 36]));

  children.push(h1(`${content.quiz.no}. 自测样题`));
  children.push(p(content.quiz.intro));
  for (const q of content.quiz.items) {
    children.push(p(`${q.no}. ${q.stem}`, { bold: true }));
    for (const opt of q.options) children.push(p(`   ${opt}`));
    children.push(p(`答案：${q.answer}　解析：${q.why}`, { color: '4A6B8A' }));
  }

  children.push(h1('附录 A. 命令速查'));
  children.push(table(['场景', '命令', '说明'], content.appendix.commands, [24, 38, 38]));
  children.push(h1('附录 B. 权限与特殊位对照'));
  children.push(
    table(['符号', '八进制', '含义', '典型场景'], content.appendix.permissions, [16, 12, 40, 32]),
  );

  children.push(new Paragraph({ spacing: { before: 240 } }));
  children.push(p(content.meta.footer, { size: 18, color: '6B7F9E' }));

  return new Document({
    styles: {
      default: {
        document: { run: { font: FONT_BODY, size: 21 }, paragraph: { spacing: { line: 320 } } },
      },
    },
    sections: [
      {
        properties: {
          page: { margin: { top: 1200, bottom: 1200, left: 1200, right: 1200 } },
        },
        children,
      },
    ],
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const contentPath = resolve(ROOT, args.content ?? 'scripts/gs2026/handbook/chapter2.json');
  const outPath = resolve(
    ROOT,
    args.out ?? 'docs/gs2026/samples/2-用户权限与文件访问控制-培训手册.docx',
  );
  const content = JSON.parse(readFileSync(contentPath, 'utf8'));
  const doc = build(content);
  const buffer = await Packer.toBuffer(doc);
  mkdirSync(dirname(outPath), { recursive: true });
  const { writeFileSync } = await import('node:fs');
  writeFileSync(outPath, buffer);
  console.log(`手册：${outPath}（${(buffer.length / 1024).toFixed(0)} KB）`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
