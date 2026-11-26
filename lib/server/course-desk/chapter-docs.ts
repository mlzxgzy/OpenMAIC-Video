/**
 * 章节文档：一章一份 Markdown，编辑在界面上，渲染时才产出 docx/pdf。
 *
 * 章节由条目上的 `groupLabel` 决定（同一章的 4 个条目共用一个文档）；初稿让模型
 * 从条目信息起草，用户可以在编辑器里直接改，也可以给一句指令让模型改。
 * 渲染复用课程文档目录（`.course-docs/<courseId>/`），因此产物会出现在
 * 「文档」对话框里，和手工上传的文件放在一起。
 */
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

import type { CourseDeskCourseRecord, CourseDeskItemView } from '@/lib/course-desk/types';
import { callLLM } from '@/lib/ai/llm';
import {
  backgroundWorkspaceId,
  SlotDisabledError,
  SlotUnassignedError,
} from '@/lib/server/model-config/runtime';
import { resolveModel } from '@/lib/server/resolve-model';
import { courseDocsDir, sanitizeDocFileName } from '@/lib/server/course-docs';
import { markdownToDocx } from '@/lib/server/course-desk/markdown-docx';

const execFileAsync = promisify(execFile);

export const CHAPTER_DOC_MODEL_STAGE = 'scene-outlines-stream';

export class ChapterDocModelMissingError extends Error {
  constructor() {
    super('没有为课程文档配置语言模型');
    this.name = 'ChapterDocModelMissingError';
  }
}

export class ChapterDocModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChapterDocModelError';
  }
}

/** 章节键：groupLabel 的 URL 编码，空分组统一落成 `unassigned`。 */
export function chapterKeyOf(groupLabel: string | null | undefined): string {
  const label = (groupLabel ?? '').trim();
  return label ? encodeURIComponent(label) : 'unassigned';
}

/** 路由参数可能是编码后的，也可能已被 Next 解码；两种都归一成存储键。 */
export function normalizeChapterKey(raw: string): string {
  const value = raw.trim();
  if (!value) return 'unassigned';
  try {
    return chapterKeyOf(decodeURIComponent(value));
  } catch {
    return chapterKeyOf(value);
  }
}

export function groupLabelOfKey(key: string, fallback = '未分组'): string {
  if (key === 'unassigned') return fallback;
  try {
    return decodeURIComponent(key);
  } catch {
    return key;
  }
}

export interface ChapterItems {
  chapterKey: string;
  groupLabel: string;
  items: CourseDeskItemView[];
}

/** 按 groupLabel 分章，保持条目顺序。 */
export function groupItemsIntoChapters(items: CourseDeskItemView[]): ChapterItems[] {
  const chapters = new Map<string, ChapterItems>();
  for (const item of items) {
    const key = chapterKeyOf(item.groupLabel);
    const existing = chapters.get(key);
    if (existing) existing.items.push(item);
    else
      chapters.set(key, {
        chapterKey: key,
        groupLabel: item.groupLabel?.trim() || '未分组',
        items: [item],
      });
  }
  return [...chapters.values()];
}

const DRAFT_SYSTEM = [
  '你是职业教育网络系统管理专业的教材编辑。',
  '根据本章的任务清单写一份学员手册（Markdown），供 Debian 12 实训课使用。',
  '只输出 Markdown 正文，不要解释、不要客套话、不要出现"作为 AI"。',
].join('\n');

const EDIT_SYSTEM = [
  '你是职业教育教材编辑，正在修改一份 Markdown 学员手册。',
  '按用户的修改要求返回修改后的完整 Markdown；保留原有标题层级与代码块，不要输出解释。',
].join('\n');

function itemsOutline(items: CourseDeskItemView[]): string {
  return items
    .map((item, index) => {
      const kind = item.kind === 'lab' ? '实操' : '讲解';
      return `${index + 1}. [${kind}] ${item.title}\n   说明：${item.brief?.trim() || '（未填写）'}`;
    })
    .join('\n');
}

function buildDraftPrompt(
  course: Pick<CourseDeskCourseRecord, 'title' | 'goal'>,
  chapter: ChapterItems,
): string {
  return [
    `课程：${course.title}`,
    course.goal?.trim() ? `课程目标：${course.goal.trim()}` : '',
    `本章：${chapter.groupLabel}`,
    `本章任务清单：`,
    itemsOutline(chapter.items),
    '',
    '请按下面的骨架写一份完整的手册（1200–2200 字，具体到命令与输出）：',
    `# ${chapter.groupLabel}`,
    '## 本章概览',
    '## 学习目标',
    '## 任务一：<标题>（每个任务一节，节内用 ### 任务说明 / ### 操作步骤 / ### 验证方式）',
    '## 常见问题',
    '## 本章小结',
    '',
    '要求：',
    '- 操作步骤写成有序列表，每一步用一句动作说明 + ```bash 代码块；命令按 Debian 12 真实可用来写；',
    '- 命令要能直接复制执行，路径与字段名写具体（如 /etc/passwd、UID_MIN）；',
    '- 不写问候语与空话，不复述"本节将介绍"这类句子；',
    '- 章节标题用 #，任务用 ##，小节用 ###。',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildEditPrompt(markdown: string, instruction: string): string {
  return [
    '当前 Markdown：',
    markdown,
    '',
    '修改要求：',
    instruction,
    '',
    '请返回修改后的完整 Markdown。',
  ].join('\n');
}

async function resolveDocModel(ownerId: string) {
  try {
    return await resolveModel({
      stage: CHAPTER_DOC_MODEL_STAGE,
      workspaceId: await backgroundWorkspaceId(ownerId),
    });
  } catch (error) {
    if (error instanceof SlotUnassignedError || error instanceof SlotDisabledError) {
      throw new ChapterDocModelMissingError();
    }
    throw error;
  }
}

function cleanMarkdown(text: string): string {
  let value = text.trim();
  const fence = /^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/i.exec(value);
  if (fence) value = fence[1].trim();
  if (!value) throw new ChapterDocModelError('模型返回了空内容');
  return value;
}

export async function draftChapterMarkdown(input: {
  ownerId: string;
  course: Pick<CourseDeskCourseRecord, 'title' | 'goal'>;
  chapter: ChapterItems;
  signal?: AbortSignal;
}): Promise<string> {
  const model = await resolveDocModel(input.ownerId);
  const result = await callLLM(
    {
      model: model.model,
      system: DRAFT_SYSTEM,
      prompt: buildDraftPrompt(input.course, input.chapter),
      maxOutputTokens: Math.min(model.modelInfo?.outputWindow ?? 8192, 16000),
      abortSignal: input.signal,
    },
    'course-desk-chapter-draft',
    { retries: 1, validate: (text: string) => text.trim().length > 200 },
    model.thinkingConfig,
    { serverManaged: model.serverManaged },
  );
  return cleanMarkdown(result.text);
}

export async function editChapterMarkdown(input: {
  ownerId: string;
  markdown: string;
  instruction: string;
  signal?: AbortSignal;
}): Promise<string> {
  const model = await resolveDocModel(input.ownerId);
  const result = await callLLM(
    {
      model: model.model,
      system: EDIT_SYSTEM,
      prompt: buildEditPrompt(input.markdown, input.instruction),
      maxOutputTokens: Math.min(model.modelInfo?.outputWindow ?? 8192, 16000),
      abortSignal: input.signal,
    },
    'course-desk-chapter-edit',
    { retries: 1, validate: (text: string) => text.trim().length > 100 },
    model.thinkingConfig,
    { serverManaged: model.serverManaged },
  );
  return cleanMarkdown(result.text);
}

async function convertToPdf(docxPath: string, outDir: string): Promise<string | null> {
  const base = docxPath.slice(0, -'.docx'.length);
  try {
    await execFileAsync(
      'soffice',
      [
        '--headless',
        '--convert-to',
        'pdf',
        '--outdir',
        outDir,
        `-env:UserInstallation=file:///tmp/lo-${process.pid}-${Date.now()}`,
        docxPath,
      ],
      { timeout: 180_000 },
    );
    const pdfPath = `${base}.pdf`;
    await fs.access(pdfPath);
    return `${path.basename(pdfPath)}`;
  } catch {
    return null;
  }
}

export interface RenderedChapterDoc {
  docxFileName: string;
  pdfFileName: string | null;
}

/** 渲染一份 Markdown 到课程文档目录；同名覆盖。 */
export async function renderMarkdownToCourseDocs(input: {
  courseId: string;
  fileNameBase: string;
  markdown: string;
  meta: { title: string; subtitle?: string | null; footer?: string | null };
}): Promise<RenderedChapterDoc> {
  const dir = courseDocsDir(input.courseId);
  await fs.mkdir(dir, { recursive: true });
  const docxName =
    sanitizeDocFileName(`${input.fileNameBase}.docx`) ??
    (() => {
      throw new ChapterDocModelError('文件名不合法');
    })();
  const buffer = await markdownToDocx(input.markdown, {
    title: input.meta.title,
    subtitle: input.meta.subtitle ?? null,
    footer: input.meta.footer ?? null,
  });
  const docxPath = path.join(dir, docxName);
  const tempPath = `${docxPath}.part`;
  await fs.writeFile(tempPath, buffer);
  await fs.rename(tempPath, docxPath);
  const pdfFileName = await convertToPdf(docxPath, dir);
  return { docxFileName: docxName, pdfFileName };
}

/** 全课成书：按章顺序拼接，渲染成一份合并手册。 */
/** 渲染单章时去掉 Markdown 的首个 H1（标题已由 DOCX 封面承担）。 */
export function stripLeadingTitle(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  if (lines[0]?.startsWith('# ')) {
    lines.shift();
    while (lines[0] !== undefined && !lines[0].trim()) lines.shift();
  }
  return lines.join('\n');
}

export function mergeChapterMarkdown(
  courseTitle: string,
  chapters: { groupLabel: string; markdown: string }[],
): string {
  const parts = [`# ${courseTitle}`, ''];
  for (const chapter of chapters) {
    const body = chapter.markdown.trim();
    if (!body) continue;
    const lines = body.split('\n');
    if (lines[0]?.startsWith('# ')) lines[0] = `## ${lines[0].slice(2).trim()}`;
    parts.push(lines.join('\n'), '');
  }
  return parts.join('\n');
}
