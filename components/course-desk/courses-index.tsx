'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, GraduationCap, Loader2, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Textarea } from '@/components/ui/textarea';
import type { CourseDeskCourseSummary } from '@/lib/course-desk/types';

import { courseDeskApi, formatDateTime } from './client';

function CourseCard({ course }: { course: CourseDeskCourseSummary }) {
  const hasAttention = course.stats.attention > 0;
  return (
    <Link
      href={`/courses/${course.id}`}
      className="group flex h-full flex-col gap-3 rounded-xl border bg-card p-5 transition-colors hover:border-foreground/25"
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="line-clamp-2 text-base font-semibold">{course.title}</h3>
        <ArrowRight className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </div>
      <p className="line-clamp-2 min-h-10 text-sm text-muted-foreground">
        {course.goal?.trim() || '还没有写课程目标'}
      </p>
      <div className="mt-auto space-y-2">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            {course.stats.ready}/{course.stats.total} 就绪 · {course.stats.percent}%
          </span>
          <span className={hasAttention ? 'text-amber-600 dark:text-amber-400' : undefined}>
            {hasAttention ? `${course.stats.attention} 项待处理` : '无需处理'}
          </span>
        </div>
        <Progress value={course.stats.percent} className="h-1.5" />
        <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span className="truncate">{course.lastItemTitle ?? '还没有条目'}</span>
          <span className="shrink-0">{formatDateTime(course.updatedAt)}</span>
        </div>
      </div>
    </Link>
  );
}

export function CoursesIndex() {
  const router = useRouter();
  const [courses, setCourses] = useState<CourseDeskCourseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setCourses(await courseDeskApi.listCourses());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '课程列表加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const continueCourse = courses[0] ?? null;

  async function handleCreate() {
    const trimmed = title.trim();
    if (!trimmed) {
      setFormError('课程标题不能为空');
      return;
    }
    setCreating(true);
    setFormError(null);
    try {
      const course = await courseDeskApi.createCourse({
        title: trimmed,
        goal: goal.trim() || undefined,
      });
      setDialogOpen(false);
      router.push(`/courses/${course.id}`);
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : '新建课程失败');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-6 py-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">课程台</h1>
          <p className="text-sm text-muted-foreground">
            把内容库的课件排成一门课；一屏看清哪些已经就绪、哪些还要动。
          </p>
        </div>
        <Button
          onClick={() => {
            setTitle('');
            setGoal('');
            setFormError(null);
            setDialogOpen(true);
          }}
        >
          <Plus className="size-4" />
          新建课程
        </Button>
      </header>

      {error ? (
        <Card className="border-destructive/40">
          <CardContent className="flex items-center justify-between gap-4 py-4 text-sm">
            <span className="text-destructive">{error}</span>
            <Button size="sm" variant="outline" onClick={() => void load()}>
              重试
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {loading ? (
        <div className="flex items-center gap-2 py-16 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          正在加载课程…
        </div>
      ) : courses.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-16 text-center">
          <GraduationCap className="size-8 text-muted-foreground" />
          <div className="space-y-1">
            <p className="font-medium">还没有课程</p>
            <p className="text-sm text-muted-foreground">建一门课，然后把内容库里的课件挑进来。</p>
          </div>
          <Button
            className="mt-2"
            onClick={() => {
              setTitle('');
              setGoal('');
              setFormError(null);
              setDialogOpen(true);
            }}
          >
            <Plus className="size-4" />
            新建课程
          </Button>
        </div>
      ) : (
        <div className="space-y-6">
          {continueCourse ? (
            <Link
              href={`/courses/${continueCourse.id}`}
              className="group flex flex-col gap-4 rounded-xl border bg-muted/30 p-5 transition-colors hover:border-foreground/25 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <p className="text-xs font-medium tracking-wide text-muted-foreground">继续上次</p>
                <p className="truncate text-lg font-semibold">{continueCourse.title}</p>
                <p className="truncate text-sm text-muted-foreground">
                  {continueCourse.stats.ready}/{continueCourse.stats.total} 就绪
                  {continueCourse.lastItemTitle
                    ? ` · 最近改的是「${continueCourse.lastItemTitle}」`
                    : ''}
                </p>
              </div>
              <div className="flex items-center gap-4 sm:w-64">
                <Progress value={continueCourse.stats.percent} className="h-2 flex-1" />
                <span className="w-10 text-right text-sm text-muted-foreground">
                  {continueCourse.stats.percent}%
                </span>
                <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </div>
            </Link>
          ) : null}

          <div className="space-y-3">
            <h2 className="text-sm font-medium text-muted-foreground">
              全部课程（{courses.length}）
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {courses.map((course) => (
                <CourseCard key={course.id} course={course} />
              ))}
            </div>
          </div>
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>新建课程</DialogTitle>
            <DialogDescription>
              先给课程一个标题；条目可以从内容库挑，也可以从空白开始。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="course-title">标题</Label>
              <Input
                id="course-title"
                value={title}
                placeholder="例如：Windows 组网与 IIS 排错"
                onChange={(event) => setTitle(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void handleCreate();
                }}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="course-goal">课程目标（可选）</Label>
              <Textarea
                id="course-goal"
                value={goal}
                rows={3}
                placeholder="学完能做什么；后面排产会用到这段描述。"
                onChange={(event) => setGoal(event.target.value)}
              />
            </div>
            {formError ? <p className="text-sm text-destructive">{formError}</p> : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={creating}>
              取消
            </Button>
            <Button onClick={() => void handleCreate()} disabled={creating || !title.trim()}>
              {creating ? <Loader2 className="size-4 animate-spin" /> : null}
              新建
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
