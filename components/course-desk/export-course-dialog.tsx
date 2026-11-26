'use client';

/**
 * 批量出片对话框：把「已就绪、还没有成片」的讲解条目排进出片队列。
 *
 * 真正的渲染在浏览器里跑（`export-worker.ts`），这个对话框只负责启动、
 * 展示进度和取消。用户已确认接受「页面需要开着」这个约束。
 */
import { useState } from 'react';
import { Clapperboard, Film, Loader2, Square } from 'lucide-react';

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
import { Progress } from '@/components/ui/progress';
import type { CourseDeskExportJobRecord } from '@/lib/course-desk/types';
import { cn } from '@/lib/utils';

import { courseDeskApi, EXPORT_STATUS_META, formatDateTime } from './client';

export function ExportCourseDialog({
  courseId,
  open,
  onOpenChange,
  candidates,
  jobs,
  onChanged,
}: {
  courseId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 还能排队的条目数（讲解、已就绪、有课件、没有成片）。 */
  candidates: number;
  jobs: CourseDeskExportJobRecord[];
  onChanged: () => void;
}) {
  const [starting, setStarting] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const active = jobs.filter((job) =>
    ['queued', 'building', 'uploading', 'rendering'].includes(job.status),
  );
  const finished = jobs.filter((job) => job.status === 'succeeded').length;
  const failed = jobs.filter((job) => job.status === 'failed').length;

  async function start() {
    setStarting(true);
    setError(null);
    try {
      await courseDeskApi.enqueueExports(courseId);
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '排队失败');
    } finally {
      setStarting(false);
    }
  }

  async function cancel(job: CourseDeskExportJobRecord) {
    setCancelling(job.id);
    setError(null);
    try {
      await courseDeskApi.patchExport(courseId, job.id, { action: 'cancel' });
      if (job.renderJobId) {
        // 尽力而为：取消账本的同时也让渲染服务停下，失败不影响账本状态。
        await fetch(`/api/export-video/render/${encodeURIComponent(job.renderJobId)}`, {
          method: 'DELETE',
          credentials: 'same-origin',
        }).catch(() => undefined);
      }
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '取消失败');
    } finally {
      setCancelling(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Clapperboard className="size-5" />
            批量出片
          </DialogTitle>
          <DialogDescription>
            把讲解条目渲染成 MP4 并挂回课程。构建与渲染在浏览器里跑，
            <strong>请保持本页打开</strong>；渲染服务需要先启动。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/30 px-3 py-2.5 text-sm">
            <span>
              可出片 <strong className="tabular-nums">{candidates}</strong> 条
            </span>
            <span className="text-muted-foreground">·</span>
            <span>
              已完成 <strong className="tabular-nums">{finished}</strong> 条
            </span>
            {failed > 0 ? (
              <>
                <span className="text-muted-foreground">·</span>
                <span className="text-destructive">失败 {failed} 条</span>
              </>
            ) : null}
            {active.length > 0 ? (
              <>
                <span className="text-muted-foreground">·</span>
                <span className="text-sky-700">进行中 {active.length} 条</span>
              </>
            ) : null}
          </div>

          {jobs.length === 0 ? (
            <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
              还没有出片任务。点下面的「开始出片」把已就绪的讲解条目排进队列。
            </p>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
              {jobs.map((job) => {
                const meta = EXPORT_STATUS_META[job.status];
                return (
                  <div key={job.id} className="rounded-lg border px-3 py-2.5 text-sm">
                    <div className="flex items-center gap-2">
                      <Film className="size-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{job.title}</span>
                      <Badge className={cn('border-transparent', meta.className)}>
                        {meta.label}
                      </Badge>
                      {['queued', 'building', 'uploading', 'rendering'].includes(job.status) ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2"
                          disabled={cancelling === job.id}
                          onClick={() => void cancel(job)}
                        >
                          {cancelling === job.id ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Square className="size-3.5" />
                          )}
                          取消
                        </Button>
                      ) : null}
                    </div>
                    {['building', 'uploading', 'rendering'].includes(job.status) ? (
                      <Progress value={Math.round(job.progress * 100)} className="mt-2 h-1.5" />
                    ) : null}
                    {job.error ? (
                      <p className="mt-2 text-xs text-destructive">{job.error}</p>
                    ) : (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {formatDateTime(job.updatedAt)}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {error ? <p className="text-sm text-destructive">{error}</p> : null}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            关闭
          </Button>
          <Button onClick={() => void start()} disabled={starting || candidates === 0}>
            {starting ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Clapperboard className="size-4" />
            )}
            开始出片
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
