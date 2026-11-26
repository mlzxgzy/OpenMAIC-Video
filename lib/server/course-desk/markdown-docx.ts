/**
 * Markdown → DOCX：章节手册的渲染器。
 *
 * 只覆盖手册实际会用到的子集：标题、段落、有序/无序列表、代码块、引用、
 * 以及简单表格。不追求完整 CommonMark —— 渲染结果要稳定、可打印，比语法
 * 完备更重要。
 */
import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  Footer,
} from 'docx';

export interface DocxMeta {
  title: string;
  subtitle?: string | null;
  /** 页脚的课程名，可为空。 */
  footer?: string | null;
}

const BODY_FONT = '微软雅黑';
const CODE_FONT = 'Courier New';

interface InlineToken {
  text: string;
  bold: boolean;
  code: boolean;
}

/** 把 **粗体** 与 `代码` 拆成 run；其余标记原样保留为文字。 */
function splitInline(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last) tokens.push({ text: text.slice(last, index), bold: false, code: false });
    const raw = match[0];
    if (raw.startsWith('`')) tokens.push({ text: raw.slice(1, -1), bold: false, code: true });
    else tokens.push({ text: raw.slice(2, -2), bold: true, code: false });
    last = index + raw.length;
  }
  if (last < text.length) tokens.push({ text: text.slice(last), bold: false, code: false });
  return tokens;
}

function runs(text: string, size = 21): TextRun[] {
  return splitInline(text).map(
    (token) =>
      new TextRun({
        text: token.text,
        bold: token.bold,
        break: undefined,
        font: token.code ? CODE_FONT : BODY_FONT,
        size: token.code ? size - 2 : size,
        shading: token.code
          ? { type: ShadingType.CLEAR, color: 'auto', fill: 'F3F4F6' }
          : undefined,
      }),
  );
}

function bodyParagraph(text: string): Paragraph {
  return new Paragraph({ children: runs(text), spacing: { after: 120, line: 300 } });
}

function bulletParagraph(text: string, index?: number): Paragraph {
  return new Paragraph({
    children:
      index === undefined
        ? runs(text)
        : [new TextRun({ text: `${index}. `, bold: true }), ...runs(text)],
    bullet: index === undefined ? { level: 0 } : undefined,
    indent: index === undefined ? { left: 360, hanging: 120 } : { left: 460, hanging: 180 },
    spacing: { after: 80 },
  });
}

function codeParagraph(lines: string[]): Paragraph {
  return new Paragraph({
    children: lines.flatMap((line, i) => [
      new TextRun({ text: line, font: CODE_FONT, size: 18, break: i === 0 ? 0 : 1 }),
      ...(i === lines.length - 1 ? [] : []),
    ]),
    shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F6F7F9' },
    spacing: { before: 80, after: 160 },
    indent: { left: 120, right: 120 },
  });
}

interface TableBlock {
  header: string[];
  rows: string[][];
}

function tableBlock(block: TableBlock): Table {
  const cell = (text: string, bold: boolean): TableCell =>
    new TableCell({
      children: [new Paragraph({ children: runs(text, 19).map((r) => r), spacing: { after: 0 } })],
      shading: bold ? { type: ShadingType.CLEAR, color: 'auto', fill: 'EDF2FA' } : undefined,
    });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({ tableHeader: true, children: block.header.map((h) => cell(h, true)) }),
      ...block.rows.map((row) => new TableRow({ children: row.map((c) => cell(c, false)) })),
    ],
  });
}

type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'bullet'; text: string; index?: number }
  | { kind: 'code'; lines: string[] }
  | { kind: 'quote'; text: string }
  | { kind: 'table'; table: TableBlock };

function isTableRow(line: string): boolean {
  return /^\s*\|.*\|\s*$/.test(line);
}

function parseBlocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({ kind: 'heading', level: heading[1].length, text: heading[2].trim() });
      i += 1;
      continue;
    }
    if (isTableRow(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      const split = (row: string) =>
        row
          .trim()
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((cell) => cell.trim());
      const header = split(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && isTableRow(lines[i])) {
        rows.push(split(lines[i]));
        i += 1;
      }
      blocks.push({ kind: 'table', table: { header, rows } });
      continue;
    }
    if (/^\s*```/.test(line)) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        codeLines.push(lines[i].replace(/^ {1,4}/, ''));
        i += 1;
      }
      i += 1;
      blocks.push({ kind: 'code', lines: codeLines });
      continue;
    }
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (bullet) {
      blocks.push({ kind: 'bullet', text: bullet[1].trim() });
      i += 1;
      continue;
    }
    const ordered = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    if (ordered) {
      blocks.push({ kind: 'bullet', text: ordered[2].trim(), index: Number(ordered[1]) });
      i += 1;
      continue;
    }
    if (line.startsWith('>')) {
      blocks.push({ kind: 'quote', text: line.replace(/^>\s?/, '') });
      i += 1;
      continue;
    }
    const paragraphLines: string[] = [line.trim()];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4})\s+/.test(lines[i]) &&
      !lines[i].startsWith('```') &&
      !isTableRow(lines[i]) &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i]) &&
      !lines[i].startsWith('>')
    ) {
      paragraphLines.push(lines[i].trim());
      i += 1;
    }
    blocks.push({ kind: 'paragraph', text: paragraphLines.join('') });
  }
  return blocks;
}

function headingParagraph(level: number, text: string): Paragraph {
  if (level <= 1) {
    return new Paragraph({
      children: runs(text, 40).map((r) => r),
      alignment: AlignmentType.CENTER,
      spacing: { before: 240, after: 240 },
    });
  }
  if (level === 2) {
    return new Paragraph({
      children: [new TextRun({ text, bold: true, size: 30, font: BODY_FONT, color: '1B5AA6' })],
      heading: HeadingLevel.HEADING_2,
      spacing: { before: 320, after: 140 },
    });
  }
  return new Paragraph({
    children: [new TextRun({ text, bold: true, size: 24, font: BODY_FONT })],
    heading: HeadingLevel.HEADING_3,
    spacing: { before: 220, after: 100 },
  });
}

export async function markdownToDocx(markdown: string, meta: DocxMeta): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [];
  children.push(
    new Paragraph({
      children: [new TextRun({ text: meta.title, bold: true, size: 44, font: BODY_FONT })],
      alignment: AlignmentType.CENTER,
      spacing: { before: 240, after: 160 },
    }),
  );
  if (meta.subtitle) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({ text: meta.subtitle, size: 24, font: BODY_FONT, color: '555555' }),
        ],
        alignment: AlignmentType.CENTER,
        spacing: { after: 360 },
      }),
    );
  }
  for (const block of parseBlocks(markdown)) {
    if (block.kind === 'heading') children.push(headingParagraph(block.level, block.text));
    else if (block.kind === 'paragraph') children.push(bodyParagraph(block.text));
    else if (block.kind === 'bullet') children.push(bulletParagraph(block.text, block.index));
    else if (block.kind === 'code') children.push(codeParagraph(block.lines));
    else if (block.kind === 'quote')
      children.push(
        new Paragraph({
          children: runs(block.text),
          indent: { left: 240 },
          spacing: { after: 120 },
        }),
      );
    else if (block.kind === 'table') children.push(tableBlock(block.table));
  }
  const document = new Document({
    creator: 'OpenMAIC 课程台',
    title: meta.title,
    sections: [
      {
        properties: { page: { margin: { top: 1000, bottom: 1000, left: 1100, right: 1100 } } },
        footers: meta.footer
          ? {
              default: new Footer({
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [
                      new TextRun({
                        text: meta.footer,
                        size: 16,
                        color: '888888',
                        font: BODY_FONT,
                      }),
                    ],
                  }),
                ],
              }),
            }
          : undefined,
        children,
      },
    ],
  });
  return Packer.toBuffer(document);
}
