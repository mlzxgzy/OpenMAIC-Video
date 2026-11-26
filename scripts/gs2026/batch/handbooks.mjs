#!/usr/bin/env node
/**
 * 逐章生成培训手册：没有稿的先让模型起草并保存，再渲染 DOCX/PDF。
 *
 * 用法：
 *   node handbooks.mjs --course course-…            # 只渲染已有章节
 *   node handbooks.mjs --course course-… --draft    # 缺稿的章节先起草
 *   node handbooks.mjs --course course-… --draft --book  # 最后再合成一册全课手册
 */
import { api, cookieOf, parseArgs, log } from './lib.mjs';

const args = parseArgs();
const cookie = cookieOf(args);
const courseId = typeof args.course === 'string' ? args.course : null;
if (!courseId) {
  console.error('用法：node handbooks.mjs --course course-… [--draft]');
  process.exit(2);
}

const { chapters } = await api(`/api/courses/${courseId}/chapter-docs`, { cookie });
log(`共 ${chapters.length} 章，已起草 ${chapters.filter((c) => c.hasDoc).length} 章`);

for (const chapter of chapters) {
  const key = encodeURIComponent(chapter.chapterKey);
  let doc = null;
  if (chapter.hasDoc) {
    const payload = await api(`/api/courses/${courseId}/chapter-docs/${key}`, { cookie });
    doc = payload.doc ?? payload;
  } else if (args.draft) {
    log(`起草：${chapter.groupLabel}`);
    const draft = await api(`/api/courses/${courseId}/chapter-docs/${key}/draft`, {
      cookie,
      method: 'POST',
      body: {},
    });
    await api(`/api/courses/${courseId}/chapter-docs/${key}`, {
      cookie,
      method: 'PUT',
      body: { groupLabel: chapter.groupLabel, markdown: draft.markdown },
    });
    doc = { markdown: draft.markdown };
    log(`  已保存 ${draft.markdown.length} 字`);
  } else {
    log(`跳过（无稿，加 --draft 可起草）：${chapter.groupLabel}`);
    continue;
  }

  if (!doc?.markdown?.trim()) {
    log(`跳过（空稿）：${chapter.groupLabel}`);
    continue;
  }
  const rendered = await api(`/api/courses/${courseId}/chapter-docs/${key}/render`, {
    cookie,
    method: 'POST',
    body: {},
  });
  log(
    `渲染完成：${chapter.groupLabel} → docx=${rendered.docxFileName} pdf=${rendered.pdfFileName}`,
  );
}

if (args.book) {
  const book = await api(`/api/courses/${courseId}/chapter-docs/render-book`, {
    cookie,
    method: 'POST',
    body: {},
  });
  log(`全课合订本：docx=${book.docxFileName ?? '—'} pdf=${book.pdfFileName ?? '—'}`);
}
