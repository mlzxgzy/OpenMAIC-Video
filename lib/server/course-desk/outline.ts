/**
 * 课程大纲的模型调用：一次把"课程标题 + 目标 + 素材清单"变成 10 条左右条目。
 *
 * 与生成管线里的步骤不同，这一步不落库、不参与 run：路由拿到条目后直接回给
 * 界面，用户改完再点"确认并排产"。所以这里只有"问模型 + 解析答案"两件事，
 * 解析逻辑在纯函数 `parseOutlineDraft` 里，模型抖动时重试一次。
 */
import { callLLM } from '@/lib/ai/llm';
import {
  OUTLINE_MAX_ITEMS,
  parseOutlineDraft,
  type OutlineDraftItem,
} from '@/lib/course-desk/outline';
import {
  backgroundWorkspaceId,
  SlotDisabledError,
  SlotUnassignedError,
} from '@/lib/server/model-config/runtime';
import { resolveModel } from '@/lib/server/resolve-model';

/** 与课程设计共用同一个模型槽：大纲生成的是结构，不是素材。 */
export const COURSE_OUTLINE_MODEL_STAGE = 'scene-outlines-stream';

/** 没给课程设计配模型（或槽被关掉）。 */
export class CourseOutlineModelMissingError extends Error {
  constructor() {
    super('没有为课程设计配置语言模型');
    this.name = 'CourseOutlineModelMissingError';
  }
}

/** 模型答了，但答案不是可用的大纲。 */
export class CourseOutlineDraftError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CourseOutlineDraftError';
  }
}

const SYSTEM = [
  '你是职业教育课程设计助手。',
  '把一门课拆成可以直接制作的课件条目：每条对应一节课件，按教学顺序排列。',
  '只输出 JSON，不要解释，不要 Markdown。',
].join('\n');

export interface CourseOutlineInput {
  ownerId: string;
  course: { title: string; goal: string | null };
  materialNames: string[];
  instruction: string | null;
  count: number;
  signal?: AbortSignal;
}

function buildPrompt(input: CourseOutlineInput): string {
  const count = Math.min(Math.max(input.count, 1), OUTLINE_MAX_ITEMS);
  const lines = [
    `课程标题：${input.course.title.trim()}`,
    `课程目标：${input.course.goal?.trim() || '（未填写）'}`,
  ];
  if (input.materialNames.length > 0) {
    lines.push(`参考素材：${input.materialNames.join('、')}`);
  } else {
    lines.push('参考素材：（无）');
  }
  const instruction = input.instruction?.trim();
  if (instruction) lines.push(`额外要求：${instruction}`);
  lines.push(
    '',
    `请输出约 ${count} 条课件，按教学顺序排列。输出格式：`,
    '{"items":[{"title":"标题","brief":"一句话说明本节讲什么、学完能做什么","kind":"explain","groupLabel":"章节名"}]}',
    '',
    '约束：',
    '- title 不超过 40 字，具体到一节可制作的内容，不要用"概述""简介"这类空标题；',
    '- brief 不超过 120 字，写清本节要讲的知识点或要完成的实操；',
    '- kind 只能是 explain（讲解）或 lab（实操）；整门课以讲解为主，实操不超过三分之一；',
    '- groupLabel 是 2–8 个字的章节名，同一章的条目用同一个值；没有合适的分组就省略；',
    '- 标题不要重复。',
  );
  return lines.join('\n');
}

export async function draftCourseOutline(input: CourseOutlineInput): Promise<OutlineDraftItem[]> {
  let model: Awaited<ReturnType<typeof resolveModel>>;
  try {
    model = await resolveModel({
      stage: COURSE_OUTLINE_MODEL_STAGE,
      workspaceId: await backgroundWorkspaceId(input.ownerId),
    });
  } catch (error) {
    if (error instanceof SlotUnassignedError || error instanceof SlotDisabledError) {
      throw new CourseOutlineModelMissingError();
    }
    throw error;
  }

  const result = await callLLM(
    {
      model: model.model,
      system: SYSTEM,
      prompt: buildPrompt(input),
      maxOutputTokens: model.modelInfo?.outputWindow,
      abortSignal: input.signal,
    },
    'course-desk-outline',
    {
      // 坏 JSON / 少数组几乎都是瞬态抖动；重试一次再报错。
      retries: 1,
      validate: (text: string) => parseOutlineDraft(text).ok,
    },
    model.thinkingConfig,
    { serverManaged: model.serverManaged },
  );

  const parsed = parseOutlineDraft(result.text);
  if (!parsed.ok) throw new CourseOutlineDraftError(parsed.message);
  return parsed.value;
}
