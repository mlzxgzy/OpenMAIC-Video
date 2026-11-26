'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, BookOpen, FileDown, Loader2, Save, Sparkles } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

import {
  courseDeskApi,
  courseDocumentUrl,
  formatDateTime,
  type CourseDeskChapter,
  type RenderedDoc,
} from './client';

/** 极简 Markdown 预览：先转义再套标题/代码/列表/粗体，够用即可。 */
function renderMarkdownHtml(markdown: string): string {
  const escape = (text: string) =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const lines = escape(markdown).split('\n');
  const html: string[] = [];
  let inCode = false;
  let list: 'ul' | 'ol' | null = null;
  const closeList = () => {
    if (list) {
      html.push(`</${list}>`);
      list = null;
    }
  };
  for (const line of lines) {
    if (line.startsWith('```')) {
      closeList();
      html.push(inCode ? '</code></pre>' : '<pre><code>');
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      html.push(line);
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      closeList();
      const level = heading[1].length + 1;
      html.push(`<h${level}>${heading[2]}</h${level}>`);
      continue;
    }
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (bullet) {
      if (list !== 'ul') {
        closeList();
        html.push('<ul>');
        list = 'ul';
      }
      html.push(`<li>${bullet[1]}</li>`);
      continue;
    }
    const ordered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ordered) {
      if (list !== 'ol') {
        closeList();
        html.push('<ol>');
        list = 'ol';
      }
      html.push(`<li>${ordered[1]}</li>`);
      continue;
    }
    if (!line.trim()) {
      closeList();
      continue;
    }
    closeList();
    html.push(`<p>${line}</p>`);
  }
  closeList();
  if (inCode) html.push('</code></pre>');
  return html
    .join('\n')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

interface EditorState {
  chapterKey: string;
  groupLabel: string;
  markdown: string;
  updatedAt: string | null;
  dirty: boolean;
}

export function ChapterDocsDialog({
  courseId,
  open,
  onOpenChange,
}: {
  courseId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [chapters, setChapters] = useState<CourseDeskChapter[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [busy, setBusy] = useState<'draft' | 'save' | 'ai' | 'render' | 'book' | null>(null);
  const [instruction, setInstruction] = useState('');
  const [preview, setPreview] = useState(true);
  const [rendered, setRendered] = useState<RenderedDoc | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setChapters(await courseDeskApi.listChapterDocs(courseId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '章节列表加载失败');
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    if (open) {
      setEditor(null);
      setRendered(null);
      setNotice(null);
      setInstruction('');
      void load();
    }
  }, [open, load]);

  const openChapter = useCallback(
    async (chapter: CourseDeskChapter) => {
      setBusy('draft');
      setError(null);
      setNotice(null);
      setRendered(null);
      try {
        const data = await courseDeskApi.getChapterDoc(courseId, chapter.chapterKey);
        setEditor({
          chapterKey: chapter.chapterKey,
          groupLabel: chapter.groupLabel,
          markdown: data.doc?.markdown ?? '',
          updatedAt: data.doc?.updatedAt ?? null,
          dirty: false,
        });
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : '章节加载失败');
      } finally {
        setBusy(null);
      }
    },
    [courseId],
  );

  const draft = useCallback(async () => {
    if (!editor) return;
    setBusy('draft');
    setError(null);
    try {
      const markdown = await courseDeskApi.draftChapterDoc(courseId, editor.chapterKey);
      setEditor({ ...editor, markdown, dirty: true });
      setNotice('初稿已生成，先看一遍再保存。');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '起草失败');
    } finally {
      setBusy(null);
    }
  }, [courseId, editor]);

  const save = useCallback(async () => {
    if (!editor) return;
    setBusy('save');
    setError(null);
    try {
      const doc = await courseDeskApi.saveChapterDoc(courseId, editor.chapterKey, editor.markdown);
      setEditor({ ...editor, updatedAt: doc.updatedAt, dirty: false });
      setNotice('已保存。');
      void load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败');
    } finally {
      setBusy(null);
    }
  }, [courseId, editor, load]);

  const aiEdit = useCallback(async () => {
    if (!editor) return;
    const text = instruction.trim();
    if (!text) {
      setError('先写一句修改要求，比如「把操作步骤改成编号列表，命令都用代码块」');
      return;
    }
    setBusy('ai');
    setError(null);
    try {
      const markdown = await courseDeskApi.aiEditChapterDoc(
        courseId,
        editor.chapterKey,
        editor.markdown,
        text,
      );
      setEditor({ ...editor, markdown, dirty: true });
      setInstruction('');
      setNotice('AI 已改完，检查后保存。');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'AI 编辑失败');
    } finally {
      setBusy(null);
    }
  }, [courseId, editor, instruction]);

  const renderChapter = useCallback(async () => {
    if (!editor) return;
    setBusy('render');
    setError(null);
    try {
      if (editor.dirty)
        await courseDeskApi.saveChapterDoc(courseId, editor.chapterKey, editor.markdown);
      const doc = await courseDeskApi.renderChapterDoc(courseId, editor.chapterKey);
      setRendered(doc);
      setNotice(`已渲染：${doc.docxFileName}${doc.pdfFileName ? ' + PDF' : ''}`);
      setEditor({ ...editor, dirty: false });
      void load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '渲染失败');
    } finally {
      setBusy(null);
    }
  }, [courseId, editor, load]);

  const renderBook = useCallback(async () => {
    setBusy('book');
    setError(null);
    try {
      const doc = await courseDeskApi.renderBook(courseId);
      setRendered(doc);
      setNotice(
        `全课合订本已生成（${doc.chapters} 章${doc.missing.length ? `，缺稿：${doc.missing.join('、')}` : ''}）`,
      );
      void load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '合并渲染失败');
    } finally {
      setBusy(null);
    }
  }, [courseId, load]);

  const previewHtml = useMemo(
    () =>
      editor?.markdown.trim()
        ? renderMarkdownHtml(editor.markdown)
        : '<p class="text-muted-foreground">还没有内容。</p>',
    [editor?.markdown],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BookOpen className="h-5 w-5" />
            章节手册
          </DialogTitle>
          <DialogDescription>
            一章一份 Markdown。先写或生成初稿，改完再渲染成 DOCX / PDF；也可以导出全课合订本。
          </DialogDescription>
        </DialogHeader>

        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        {notice ? <p className="text-sm text-emerald-600">{notice}</p> : null}
        {rendered ? (
          <div className="flex flex-wrap gap-3 text-sm">
            <a
              className="text-primary underline underline-offset-4"
              href={courseDocumentUrl(courseId, rendered.docxFileName)}
              target="_blank"
              rel="noreferrer"
            >
              打开 {rendered.docxFileName}
            </a>
            {rendered.pdfFileName ? (
              <a
                className="text-primary underline underline-offset-4"
                href={courseDocumentUrl(courseId, rendered.pdfFileName)}
                target="_blank"
                rel="noreferrer"
              >
                打开 {rendered.pdfFileName}
              </a>
            ) : null}
          </div>
        ) : null}

        {editor ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <Button variant="ghost" size="sm" onClick={() => setEditor(null)}>
                <ArrowLeft className="mr-1 h-4 w-4" />
                章节列表
              </Button>
              <div className="text-sm text-muted-foreground">
                {editor.groupLabel}
                {editor.updatedAt
                  ? ` · 上次保存 ${formatDateTime(editor.updatedAt)}`
                  : ' · 尚未保存'}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void draft()}
                disabled={busy !== null}
              >
                {busy === 'draft' ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="mr-1 h-4 w-4" />
                )}
                生成初稿
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void save()}
                disabled={busy !== null || !editor.dirty}
              >
                {busy === 'save' ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <Save className="mr-1 h-4 w-4" />
                )}
                保存
              </Button>
              <Button variant="outline" size="sm" onClick={() => setPreview((value) => !value)}>
                {preview ? '只看编辑' : '分栏预览'}
              </Button>
              <Button size="sm" onClick={() => void renderChapter()} disabled={busy !== null}>
                {busy === 'render' ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <FileDown className="mr-1 h-4 w-4" />
                )}
                渲染 DOCX / PDF
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={instruction}
                onChange={(event) => setInstruction(event.target.value)}
                placeholder="让 AI 改点什么，例如「把命令都放进 bash 代码块」"
                className="min-w-[18rem] flex-1"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => void aiEdit()}
                disabled={busy !== null}
              >
                {busy === 'ai' ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="mr-1 h-4 w-4" />
                )}
                AI 改一版
              </Button>
            </div>

            <div className={preview ? 'grid gap-3 md:grid-cols-2' : ''}>
              <Textarea
                value={editor.markdown}
                onChange={(event) =>
                  setEditor({ ...editor, markdown: event.target.value, dirty: true })
                }
                className="min-h-[26rem] font-mono text-xs leading-relaxed"
                placeholder="在这里写 Markdown，或先点「生成初稿」"
              />
              {preview ? (
                <div
                  className="max-h-[26rem] overflow-y-auto rounded-md border bg-muted/20 p-4 text-sm [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_h1]:mb-2 [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:mb-1 [&_h2]:mt-3 [&_h2]:font-semibold [&_li]:ml-4 [&_li]:list-disc [&_p]:my-1 [&_pre]:my-2 [&_pre]:overflow-x-auto [&_pre]:rounded [&_pre]:bg-muted [&_pre]:p-2 [&_pre]:text-xs"
                  dangerouslySetInnerHTML={{ __html: previewHtml }}
                />
              ) : null}
            </div>
          </div>
        ) : (
          <div className="divide-y rounded-md border">
            {loading ? (
              <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> 加载中
              </div>
            ) : chapters.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">
                还没有章节：条目加上章（groupLabel）之后再回来。
              </p>
            ) : (
              chapters.map((chapter) => (
                <div key={chapter.chapterKey} className="flex flex-wrap items-center gap-3 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{chapter.groupLabel}</p>
                    <p className="text-xs text-muted-foreground">
                      {chapter.itemCount} 个条目
                      {chapter.hasDoc
                        ? ` · 已起草${chapter.updatedAt ? ` · ${formatDateTime(chapter.updatedAt)}` : ''}`
                        : ' · 未起草'}
                    </p>
                  </div>
                  {chapter.hasDoc ? <Badge variant="secondary">已有 Markdown</Badge> : null}
                  <Button variant="outline" size="sm" onClick={() => void openChapter(chapter)}>
                    编辑
                  </Button>
                </div>
              ))
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => void renderBook()} disabled={busy !== null}>
            {busy === 'book' ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <BookOpen className="mr-1 h-4 w-4" />
            )}
            全课成书
          </Button>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            关闭
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
