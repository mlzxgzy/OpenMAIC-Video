'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, FileSpreadsheet, FileText, Loader2, Upload } from 'lucide-react';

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

import {
  courseDeskApi,
  courseDocumentUrl,
  formatDateTime,
  type CourseDocumentFile,
} from './client';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function isPdf(name: string): boolean {
  return name.toLowerCase().endsWith('.pdf');
}

/**
 * 课程交付文档：培训手册、实训任务书、试题册、题库与评分细则。
 *
 * 文件落在服务端 `.course-docs/<courseId>/`，这里只负责列出、打开与上传；
 * 重新生成文档后同名上传即可覆盖。
 */
export function DocumentsDialog({
  courseId,
  open,
  onOpenChange,
}: {
  courseId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [documents, setDocuments] = useState<CourseDocumentFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setDocuments(await courseDeskApi.listCourseDocuments(courseId));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '文档列表加载失败');
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const upload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    setError(null);
    try {
      for (const file of Array.from(files)) {
        setProgress(0);
        await courseDeskApi.uploadCourseDocument(courseId, file, setProgress);
      }
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '上传失败');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>课程文档</DialogTitle>
          <DialogDescription>
            培训手册、实训任务书、试题册、题库与评分细则。PDF 直接预览，DOCX / XLSX 下载后用 Office
            打开。
          </DialogDescription>
        </DialogHeader>

        {error ? <p className="text-sm text-destructive">{error}</p> : null}

        <div className="max-h-[46vh] space-y-1.5 overflow-y-auto pr-1">
          {loading ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> 加载中…
            </div>
          ) : documents.length === 0 ? (
            <p className="rounded-md border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
              还没有文档。用下面的「上传文档」把本章的手册、任务书与试题册放进来。
            </p>
          ) : (
            documents.map((document) => (
              <div
                key={document.fileName}
                className="flex items-center gap-2 rounded-md border px-3 py-2"
              >
                {document.fileName.endsWith('.xlsx') ? (
                  <FileSpreadsheet className="size-4 shrink-0 text-emerald-600" />
                ) : (
                  <FileText className="size-4 shrink-0 text-sky-600" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm" title={document.fileName}>
                    {document.fileName}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatBytes(document.sizeBytes)} · {formatDateTime(document.updatedAt)}
                  </p>
                </div>
                <Button asChild size="sm" variant="outline">
                  <a
                    href={courseDocumentUrl(courseId, document.fileName)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {isPdf(document.fileName) ? (
                      <>
                        <ExternalLink className="size-3.5" /> 查看
                      </>
                    ) : (
                      <>
                        <Download className="size-3.5" /> 下载
                      </>
                    )}
                  </a>
                </Button>
              </div>
            ))
          )}
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <div className="flex items-center gap-2">
            <Input
              ref={inputRef}
              type="file"
              multiple
              accept=".docx,.pdf,.xlsx,.zip"
              className="hidden"
              onChange={(event) => void upload(event.target.files)}
            />
            <Button
              type="button"
              variant="outline"
              disabled={uploading}
              onClick={() => inputRef.current?.click()}
            >
              {uploading ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Upload className="size-4" />
              )}
              {uploading ? `上传中 ${progress}%` : '上传文档'}
            </Button>
          </div>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            关闭
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
