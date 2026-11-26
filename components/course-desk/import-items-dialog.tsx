'use client';

/**
 * 「导入条目」对话框：把 `docs/gs2026/import/moduleN.json` 直接灌进课程。
 *
 * 解析与去重在 `lib/course-desk/import.ts`（可单测），落库复用现有
 * `POST /api/courses/[id]/items`（每次 ≤100 条，前端自动分批）。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, FileJson, Loader2, Upload } from 'lucide-react';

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
import {
  filterExistingTitles,
  IMPORT_CHUNK_SIZE,
  parseImportText,
  type ImportPreviewItem,
} from '@/lib/course-desk/import';
import type { CourseDeskItemView } from '@/lib/course-desk/types';
import { cn } from '@/lib/utils';

import { courseDeskApi, ITEM_KIND_META } from './client';

export function ImportItemsDialog({
  courseId,
  existingTitles,
  open,
  onOpenChange,
  onImported,
}: {
  courseId: string;
  existingTitles: string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (added: CourseDeskItemView[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [items, setItems] = useState<ImportPreviewItem[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [notes, setNotes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFileName(null);
    setItems([]);
    setSkipped(0);
    setNotes([]);
    setBusy(false);
    setDragging(false);
    setError(null);
  }, [open]);

  const total = items.length + skipped;

  const summary = useMemo(() => {
    if (!fileName) return null;
    return `文件里 ${total} 条，将新增 ${items.length} 条${skipped > 0 ? `，跳过 ${skipped} 条` : ''}`;
  }, [fileName, items.length, skipped, total]);

  async function readFile(file: File) {
    setError(null);
    setFileName(file.name);
    setItems([]);
    setSkipped(0);
    setNotes([]);

    const text = await file.text().catch(() => null);
    if (text === null) {
      setError('读不了这个文件');
      return;
    }
    const parsed = parseImportText(text);
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }
    const filtered = filterExistingTitles(parsed.items, existingTitles);
    setItems(filtered.items);
    setSkipped(parsed.skipped + filtered.skipped);
    setNotes(parsed.notes);
  }

  function pickFile(file: File | null | undefined) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.json')) {
      setError('请选择 .json 文件');
      return;
    }
    void readFile(file);
  }

  async function importItems() {
    if (items.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const added: CourseDeskItemView[] = [];
      for (let index = 0; index < items.length; index += IMPORT_CHUNK_SIZE) {
        const chunk = items.slice(index, index + IMPORT_CHUNK_SIZE).map((item) => ({
          title: item.title,
          kind: item.kind,
          brief: item.brief ?? undefined,
          groupLabel: item.groupLabel ?? undefined,
        }));
        added.push(...(await courseDeskApi.addItems(courseId, chunk)));
      }
      onImported(added);
      onOpenChange(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '导入失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>导入条目</DialogTitle>
          <DialogDescription>
            选择 `moduleN.json`（或任何带 `items` 数组的 JSON）。按标题去重，重复的不会再加。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <label
            htmlFor="course-import-file"
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              pickFile(event.dataTransfer.files?.[0]);
            }}
            className={cn(
              'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-8 text-center text-sm transition',
              dragging ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/40',
            )}
          >
            {fileName ? (
              <FileJson className="size-6 text-muted-foreground" />
            ) : (
              <Upload className="size-6 text-muted-foreground" />
            )}
            <span className="font-medium">{fileName ?? '点击选择，或把 JSON 拖进来'}</span>
            <span className="text-xs text-muted-foreground">
              一次最多 500 条；导入后可继续用「AI 大纲」或手动补条目
            </span>
          </label>
          <input
            ref={inputRef}
            id="course-import-file"
            type="file"
            accept=".json,application/json"
            className="sr-only"
            onChange={(event) => {
              pickFile(event.target.files?.[0]);
              event.target.value = '';
            }}
          />

          {summary ? <p className="text-sm text-muted-foreground">{summary}</p> : null}

          {error ? (
            <p className="flex items-start gap-1.5 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              {error}
            </p>
          ) : null}

          {items.length > 0 ? (
            <div className="max-h-64 space-y-2 overflow-y-auto rounded-lg border">
              {items.slice(0, 50).map((item) => (
                <div
                  key={item.title}
                  className="flex items-center gap-2 border-b border-border/60 px-3 py-2 last:border-b-0"
                >
                  <Badge variant="outline" className={ITEM_KIND_META[item.kind].className}>
                    {ITEM_KIND_META[item.kind].label}
                  </Badge>
                  <span className="min-w-0 flex-1 truncate text-sm">{item.title}</span>
                  {item.groupLabel ? (
                    <span className="max-w-40 shrink-0 truncate text-xs text-muted-foreground">
                      {item.groupLabel}
                    </span>
                  ) : null}
                </div>
              ))}
              {items.length > 50 ? (
                <p className="px-3 py-2 text-xs text-muted-foreground">
                  还有 {items.length - 50} 条未展示
                </p>
              ) : null}
            </div>
          ) : null}

          {notes.length > 0 ? (
            <details className="rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              <summary className="cursor-pointer select-none">
                {notes.length} 条提示（跳过/截断的明细）
              </summary>
              <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto pr-1">
                {notes.map((note, index) => (
                  <li key={`${index}-${note}`}>{note}</li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            取消
          </Button>
          <Button onClick={() => void importItems()} disabled={busy || items.length === 0}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {busy ? '正在导入…' : `导入 ${items.length} 条`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
