/**
 * 一条讲解课件的生成需求（纯函数）。
 *
 * 生成器的 requirement 是一段自然语言，不是结构化字段：标题与章节给上下文，
 * brief 是用户的真实意图，最后一段是课程台对"一节课件"的固定要求。素材不在这里
 * 展开（由 `materialIds` 单独传给生成器分析），只说明有素材可依据。
 */
import type { CourseDeskItemKind } from './types';

export const MAX_EXPLAIN_REQUIREMENT_CHARS = 20000;

export interface ExplainRequirementInput {
  course: { title: string; goal: string | null };
  item: {
    title: string;
    brief: string | null;
    groupLabel: string | null;
    kind: CourseDeskItemKind;
  };
  materialCount?: number;
}

export function buildExplainRequirement(input: ExplainRequirementInput): string {
  const { course, item } = input;
  const lines: string[] = [`课程：${course.title.trim()}`];
  const goal = course.goal?.trim();
  if (goal) lines.push(`课程目标：${goal}`);
  const group = item.groupLabel?.trim();
  if (group) lines.push(`所属章节：${group}`);
  lines.push(`本节：${item.title.trim()}`);
  const brief = item.brief?.trim();
  lines.push(`本节要求：${brief || '（未填写，按标题展开）'}`);
  if ((input.materialCount ?? 0) > 0) {
    lines.push(`参考素材：已附 ${input.materialCount} 份，请优先依据素材内容组织讲解。`);
  }
  lines.push(
    '',
    '请产出这一节的讲解课件：面向职业教育学员，用幻灯片把这一节讲清楚。',
    '- 每页一个要点，页数控制在 8–14 页；',
    '- 术语准确，命令、界面步骤要能照着做；',
    '- 不依赖学员登录或联网环境。',
  );
  const text = lines.join('\n');
  return text.length > MAX_EXPLAIN_REQUIREMENT_CHARS
    ? text.slice(0, MAX_EXPLAIN_REQUIREMENT_CHARS)
    : text;
}
