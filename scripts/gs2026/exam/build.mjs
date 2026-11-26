#!/usr/bin/env node
// 试题册（Word 版）生成器：从题库 JSON 生成「题目 + 参考答案」两段式试题册。
// 用法：node scripts/gs2026/exam/build.mjs --content scripts/gs2026/quiz/chapter2.json \
//        --out docs/gs2026/samples/2-用户权限与文件访问控制-试题册.docx
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, PageBreak, TextRun } from 'docx';

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const data = JSON.parse(readFileSync(resolve(args.content), 'utf8'));
const items = data.items ?? data;
const out = resolve(args.out);
const BODY = 'Microsoft YaHei';
const NAVY = '1F3A5F';
const BLUE = '2E5C8A';

const p = (t, o = {}) => new Paragraph({ spacing: { after: 70, line: 300 }, ...o, children: [new TextRun({ text: t, size: o.size ?? 20, font: BODY, ...o.run })] });
const title = (t) => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 300, after: 200 }, children: [new TextRun({ text: t, bold: true, size: 34, font: BODY, color: NAVY })] });
const h2 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 260, after: 120 }, children: [new TextRun({ text: t, bold: true, size: 24, font: BODY, color: BLUE })] });

const types = ['单选题', '多选题', '判断题'];
const totalPoints = items.reduce((s, i) => s + (i.points ?? 0), 0);
const children = [
  title('试题册'),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 80 }, children: [new TextRun({ text: data.title ?? 'Linux 用户、权限与文件访问控制', size: 22, font: BODY, color: BLUE })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 400 }, children: [new TextRun({ text: `共 ${items.length} 题 ｜ 满分 ${totalPoints} 分 ｜ 建议用时 60 分钟`, size: 18, font: BODY, color: '5A6B7B' })] }),
  p('说明：闭卷作答；多选题少选得一半分，错选不得分；判断题答错不扣分。答案与解析见本册后半部分，作答时请勿翻阅。', { size: 18 }),
];

let seq = 0;
for (const type of types) {
  const group = items.filter((i) => i.type === type);
  if (!group.length) continue;
  children.push(h2(`${type}（共 ${group.length} 题，每题 ${group[0].points} 分）`));
  for (const it of group) {
    seq += 1;
    children.push(new Paragraph({
      spacing: { before: 120, after: 40 },
      children: [new TextRun({ text: `${seq}. ${it.stem}（${it.points} 分）`, size: 20, font: BODY })],
    }));
    for (const k of ['A', 'B', 'C', 'D']) {
      if (!(k in it)) continue;
      children.push(new Paragraph({ spacing: { after: 20, line: 280 }, indent: { left: 360 }, children: [new TextRun({ text: `${k}. ${it[k]}`, size: 19, font: BODY })] }));
    }
  }
}

children.push(new PageBreak());
children.push(title('参考答案与解析'));
seq = 0;
for (const type of types) {
  const group = items.filter((i) => i.type === type);
  if (!group.length) continue;
  children.push(h2(type));
  for (const it of group) {
    seq += 1;
    children.push(new Paragraph({
      spacing: { after: 60, line: 290 },
      children: [
        new TextRun({ text: `${seq}. 答案：${it.answer}　`, bold: true, size: 19, font: BODY, color: NAVY }),
        new TextRun({ text: `解析：${it.explain}`, size: 19, font: BODY }),
      ],
    }));
  }
}

const doc = new Document({
  creator: 'gs2026 deliverable builder',
  styles: { default: { document: { run: { font: BODY, size: 20 } } } },
  sections: [{ properties: { page: { margin: { top: 1000, bottom: 900, left: 1050, right: 1050 } } }, children }],
});
mkdirSync(dirname(out), { recursive: true });
const buf = await Packer.toBuffer(doc);
writeFileSync(out, buf);
console.log('[exam]', out, buf.length, 'bytes');
