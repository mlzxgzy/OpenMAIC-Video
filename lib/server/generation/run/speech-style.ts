/**
 * Deterministic guard against canned opening lines.
 *
 * Models occasionally open a lesson with 「各位同学好」「我是李老师」 even when
 * the prompt forbids it. Task decks are per-chapter clips, not the first
 * meeting of a class, so these openings read as filler. Removing the opening
 * clause is safe: nothing after it depends on it.
 */

const GREETING_PREFIX =
  /^(?:各位同学好|各位老师好|同学们好|各位好|大家好|各位同事好|欢迎来到本节(?:课)?|欢迎来到本节课|欢迎来到(?:我们的)?[^，,。.!！~～]{0,12}(?:课程|课堂))(?=\s*[，,。.!！~～]|\s*$)\s*[，,。.!！~～]*/u;

const SELF_INTRO_PREFIX =
  /^(?:我是[^，,。.！!]{1,10}(?:老师|讲师)|我是本节(?:课)?的讲师|这节课由我(?:来)?(?:主讲|讲解)|作为(?:本节(?:课)?的)?讲师)\s*[，,。.!！~～]*/u;

export function stripOpeningGreeting(text: string): string {
  let next = text.trimStart();
  for (;;) {
    const stripped = next.replace(GREETING_PREFIX, '').replace(SELF_INTRO_PREFIX, '');
    if (stripped === next) break;
    next = stripped.trimStart();
  }
  return next.length > 0 ? next : text.trimStart();
}

interface CoverElementLike {
  type?: unknown;
  content?: unknown;
  fontSize?: unknown;
  top?: unknown;
}

interface CoverSceneLike {
  elements?: readonly CoverElementLike[];
  canvas?: { elements?: readonly CoverElementLike[] };
}

/** 纯文本：元素 content 常是 `<p style="font-size:64px">…</p>`，去掉标签再取字号。 */
function coverText(element: CoverElementLike): { text: string; size: number; top: number } {
  const raw = typeof element.content === 'string' ? element.content : '';
  const text = raw
    .replace(/<[^>]*>/gu, ' ')
    .replace(/&nbsp;/gu, ' ')
    .replace(/&amp;/gu, '&')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/\s+/gu, ' ')
    .trim();
  const inline = /font-size\s*:\s*(\d+(?:\.\d+)?)px/u.exec(raw);
  const size =
    typeof element.fontSize === 'number' ? element.fontSize : inline ? Number(inline[1]) : 0;
  const top = typeof element.top === 'number' ? element.top : 0;
  return { text, size, top };
}

/**
 * One natural sentence for the cover slide.
 *
 * A cover is three centred lines of text: course, chapter, lesson title. Read
 * aloud one after another they sound like a table of contents, so the cover
 * gets a single opening line instead, built from the lesson title (the largest
 * text on the page, with any leading "2.1" removed).
 */
export function coverOpeningLine(scene: CoverSceneLike): string | null {
  const elements = scene.elements ?? scene.canvas?.elements ?? [];
  const texts = elements
    .filter((element) => element.type === 'text')
    .map((element) => coverText(element))
    .filter((text) => text.text.length >= 2 && text.text.length <= 60);
  if (texts.length === 0) return null;
  // 封面是三行：课程 / 章 / 本节标题，本节标题在最低一行且常带「2.1」编号。
  // 字号可能相同，因此先看编号，再看位置（top 越大越靠下），最后看字号。
  const numbered = /^\s*第?\s*\d+(?:\.\d+)*\s*[、.．:：]?\s*\S/u;
  texts.sort(
    (a, b) =>
      Number(numbered.test(b.text)) - Number(numbered.test(a.text)) ||
      b.top - a.top ||
      b.size - a.size,
  );
  const title = texts[0].text
    .replace(/^\s*(?:第?\s*\d+(?:\.\d+)*\s*[章节]?\s*[、.．:：]?\s*)/u, '')
    .trim();
  if (title.length < 2) return null;
  return `这一节，我们做${title}。跟着屏幕一步步来，做完你也能在自己的服务器上复现。`;
}
