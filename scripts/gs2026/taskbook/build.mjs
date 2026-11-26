#!/usr/bin/env node
// 实训任务书生成器（B3 家族扩展）
// 用法：node scripts/gs2026/taskbook/build.mjs --content scripts/gs2026/taskbook/chapter2.json \
//        --out docs/gs2026/samples/2-用户权限与文件访问控制-实训任务书.docx
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  AlignmentType, BorderStyle, Document, HeadingLevel, Packer, Paragraph,
  ShadingType, Table, TableCell, TableRow, TextRun, WidthType,
} from 'docx';

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const data = JSON.parse(readFileSync(resolve(args.content), 'utf8'));
const out = resolve(args.out);

const BODY = 'Microsoft YaHei';
const MONO = 'JetBrains Mono';
const NAVY = '1F3A5F';
const BLUE = '2E5C8A';

const h1 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 300, after: 140 }, children: [new TextRun({ text: t, bold: true, size: 30, font: BODY, color: NAVY })] });
const h2 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 240, after: 110 }, children: [new TextRun({ text: t, bold: true, size: 25, font: BODY, color: BLUE })] });
const h3 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_3, spacing: { before: 180, after: 80 }, children: [new TextRun({ text: t, bold: true, size: 22, font: BODY, color: '33566F' })] });
const p = (t, o = {}) => new Paragraph({ spacing: { after: 90, line: 300 }, children: [new TextRun({ text: t, size: 20, font: BODY, ...o })] });
const bullet = (t) => new Paragraph({ bullet: { level: 0 }, spacing: { after: 40 }, children: [new TextRun({ text: t, size: 20, font: BODY })] });
const code = (t) => new Paragraph({ spacing: { before: 40, after: 40 }, shading: { type: ShadingType.CLEAR, fill: 'F2F4F7' }, children: t.split('\n').flatMap((line, i) => [new TextRun({ text: line, size: 18, font: MONO, break: i ? 1 : 0 })]) });

function table(header, rows, widths) {
  const cell = (t, i) => new TableCell({
    width: widths ? { size: widths[i], type: WidthType.PERCENTAGE } : undefined,
    shading: header ? { type: ShadingType.CLEAR, fill: 'EAF1F8' } : undefined,
    margins: { top: 60, bottom: 60, left: 90, right: 90 },
    children: [new Paragraph({ children: [new TextRun({ text: String(t), size: 18, font: BODY, bold: !!header })] })],
  });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({ tableHeader: true, children: header.map((t, i) => cell(t, i)) }),
      ...rows.map((r) => new TableRow({ children: r.map((t, i) => cell(t, i)) })),
    ],
  });
}

const children = [];
const m = data.meta;
children.push(
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 2200, after: 160 }, children: [new TextRun({ text: m.series, size: 20, font: BODY, color: '5A6B7B' })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: [new TextRun({ text: m.title, bold: true, size: 40, font: BODY, color: NAVY })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 500 }, children: [new TextRun({ text: `${m.chapter} ｜ ${m.module}`, size: 22, font: BODY, color: BLUE })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 50 }, children: [new TextRun({ text: `文件编号：${m.code}    版本：${m.version}    日期：${m.date}`, size: 18, font: BODY, color: '6B7A88' })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: '（本任务书用于集训实训，按任务逐项验收；评分见配套评分细则）', size: 18, font: BODY, color: '6B7A88' })] }),
);

children.push(h1('一、任务背景'), p(data.background));

children.push(h1('二、训练目标'));
for (const o of data.objectives) children.push(bullet(o));

children.push(h1('三、训练环境'));
children.push(table(['项', '说明'], [
  ['实验镜像', data.environment.image],
  ['运行方式', data.environment.host],
  ['网络', data.environment.network],
  ['环境重置', data.environment.reset],
], [22, 78]));
children.push(h3('3.1 账号清单'));
children.push(table(['账号', '口令', '角色'], data.environment.accounts.map((a) => [a.user, a.password, a.role]), [22, 42, 36]));
children.push(h3('3.2 环境约定'));
for (const n of data.environment.notes) children.push(bullet(n));

children.push(h1('四、任务要求'));
data.tasks.forEach((t, idx) => {
  children.push(h2(`${t.no}：${t.title}`));
  children.push(p(t.brief));
  children.push(p(`建议用时：${t.designMinutes} 分钟    交付证据：${t.deliverable}`, { color: '5A6B7B' }));
  t.steps.forEach((s, i) => {
    children.push(new Paragraph({
      spacing: { after: 50 },
      children: [new TextRun({ text: `${i + 1}. `, bold: true, size: 20, font: BODY }), new TextRun({ text: s.text, size: 20, font: BODY })],
    }));
    if (s.command) children.push(code(s.command));
  });
});

children.push(h1('五、验证与判据'));
children.push(table(['#', '检查项', '验证命令', '期望结果'], data.verify.map((v) => [v.no, v.check, v.command, v.expected]), [6, 18, 40, 36]));

children.push(h1('六、评分与提交'));
children.push(p(`总分 ${data.scoring.total} 分。维度权重：${data.scoring.dimensions.join('；')}。`));
children.push(p(data.scoring.note));
for (const s of data.submit) children.push(bullet(s));

const doc = new Document({
  creator: 'gs2026 deliverable builder',
  styles: { default: { document: { run: { font: BODY, size: 20 } } } },
  sections: [{ properties: { page: { margin: { top: 1000, bottom: 900, left: 1000, right: 1000 } } }, children }],
});
mkdirSync(dirname(out), { recursive: true });
const buf = await Packer.toBuffer(doc);
const { writeFileSync } = await import('node:fs');
writeFileSync(out, buf);
console.log('[taskbook]', out, buf.length, 'bytes');
