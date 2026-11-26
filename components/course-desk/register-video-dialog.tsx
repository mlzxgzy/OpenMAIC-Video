'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Film, Loader2, Upload } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { CourseDeskItemView, CourseDeskCourseStats } from '@/lib/course-desk/types';

import { courseDeskApi, type CourseVideoFile } from './client';

export interface RegisterVideoResult {
  item?: CourseDeskItemView;
  items?: CourseDeskItemView[];
  stats?: CourseDeskCourseStats | null;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function readVideoDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) ? Math.round(video.duration) : null;
      URL.revokeObjectURL(url);
      resolve(duration);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    video.src = url;
  });
}

/**
 * 成片登记：上传一段视频、挂到条目上；也可以认领已上传但还没归属的文件。
 *
 * B2 的最小闭环——让它先把「真机录屏进系统」跑通，批量与自动录制（B7）后面接。
 */
export function RegisterVideoDialog({
  courseId,
  open,
  onOpenChange,
  items,
  initialItemId,
  onChanged,
}: {
  courseId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: CourseDeskItemView[];
  initialItemId?: string | null;
  onChanged: (result: RegisterVideoResult) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [targetItemId, setTargetItemId] = useState<string>(initialItemId ?? '');
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [videos, setVideos] = useState<CourseVideoFile[]>([]);
  const [videosLoading, setVideosLoading] = useState(false);
  const [claiming, setClaiming] = useState<string | null>(null);
  const [claimTarget, setClaimTarget] = useState<string>(initialItemId ?? '');

  const loadVideos = useCallback(async () => {
    setVideosLoading(true);
    try {
      const list = await courseDeskApi.listCourseVideos(courseId);
      setVideos(list);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '成片列表加载失败');
    } finally {
      setVideosLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNotice(null);
    setProgress(0);
    setTargetItemId(initialItemId ?? '');
    setClaimTarget(initialItemId ?? '');
    void loadVideos();
  }, [open, initialItemId, loadVideos]);

  async function pickFile(next: File | null) {
    setFile(next);
    setNotice(null);
    setError(null);
    if (!next) {
      setDuration(null);
      return;
    }
    setProgress(0);
    setDuration(await readVideoDuration(next));
  }

  async function upload() {
    if (!file || !targetItemId) return;
    setUploading(true);
    setError(null);
    setNotice(null);
    setProgress(0);
    try {
      const result = await courseDeskApi.uploadCourseVideo(courseId, file, {
        itemId: targetItemId,
        durationSeconds: duration ?? undefined,
        onProgress: setProgress,
      });
      setNotice(`已上传并登记：${result.video.fileName}`);
      setFile(null);
      setDuration(null);
      setProgress(0);
      if (fileInput.current) fileInput.current.value = '';
      onChanged(result);
      await loadVideos();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '上传失败');
    } finally {
      setUploading(false);
    }
  }

  async function claim(video: CourseVideoFile) {
    if (!claimTarget) return;
    setClaiming(video.fileName);
    setError(null);
    setNotice(null);
    try {
      const result = await courseDeskApi.registerCourseVideo(courseId, claimTarget, {
        fileName: video.fileName,
      });
      setNotice(`已登记：${video.fileName}`);
      onChanged(result);
      await loadVideos();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '登记失败');
    } finally {
      setClaiming(null);
    }
  }

  const unclaimed = videos.filter((video) => video.itemId === null);
  const itemOptions = items.map((item) => ({ id: item.id, title: item.title }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>登记成片</DialogTitle>
          <DialogDescription>
            真机录屏或剪辑好的片子传上来，挂到对应条目。上传后条目会变成「已就绪」。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="course-video-file">新视频</Label>
            <input
              ref={fileInput}
              id="course-video-file"
              type="file"
              accept="video/mp4,video/webm,video/quicktime,video/x-m4v"
              className="hidden"
              onChange={(event) => void pickFile(event.target.files?.[0] ?? null)}
            />
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => fileInput.current?.click()}
                disabled={uploading}
              >
                <Upload className="size-3.5" />
                选择视频
              </Button>
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                {file
                  ? `${file.name} · ${formatBytes(file.size)}${
                      duration
                        ? ` · ${duration < 60 ? `${duration} 秒` : `${Math.round(duration / 60)} 分钟`}`
                        : ''
                    }`
                  : '支持 mp4 / webm / mov，单文件 2GB 以内'}
              </span>
            </div>
            {uploading ? <Progress value={progress} className="h-1.5" /> : null}
          </div>

          <div className="space-y-2">
            <Label>挂到条目</Label>
            <Select value={targetItemId} onValueChange={setTargetItemId}>
              <SelectTrigger className="h-9">
                <SelectValue placeholder="选择条目" />
              </SelectTrigger>
              <SelectContent>
                {itemOptions.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {error ? <p className="text-xs text-destructive">{error}</p> : null}
          {notice ? (
            <p className="text-xs text-emerald-600 dark:text-emerald-400">{notice}</p>
          ) : null}

          {unclaimed.length > 0 ? (
            <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
              <p className="text-xs font-medium">已上传、还没登记（{unclaimed.length}）</p>
              <Select value={claimTarget} onValueChange={setClaimTarget}>
                <SelectTrigger className="h-8">
                  <SelectValue placeholder="认领到条目" />
                </SelectTrigger>
                <SelectContent>
                  {itemOptions.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      {option.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="space-y-1.5">
                {unclaimed.map((video) => (
                  <div key={video.fileName} className="flex items-center gap-2 text-xs">
                    <Film className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{video.fileName}</span>
                    <span className="shrink-0 text-muted-foreground">
                      {formatBytes(video.sizeBytes)}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7"
                      disabled={!claimTarget || claiming !== null}
                      onClick={() => void claim(video)}
                    >
                      {claiming === video.fileName ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : null}
                      挂上
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          ) : videosLoading ? (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3 animate-spin" />
              正在读成片列表…
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button onClick={() => void upload()} disabled={!file || !targetItemId || uploading}>
            {uploading ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Upload className="size-3.5" />
            )}
            上传并登记
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
