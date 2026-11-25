'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  ExternalLink,
  FilePlus2,
  Loader2,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import type {
  CourseDeskCourseDetail,
  CourseDeskItemKind,
  CourseDeskItemView,
} from '@/lib/course-desk/types';
import { cn } from '@/lib/utils';

import {
  courseDeskApi,
  formatDateTime,
  formatDuration,
  ITEM_KIND_META,
  ITEM_STATUS_META,
  type LibraryStage,
  type NewCourseDeskItem,
} from './client';

function StatTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: 'amber' | 'muted';
}) {
  return (
    <div className="rounded-lg border bg-card px-3 py-2.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p
        className={cn(
          'mt-0.5 text-lg font-semibold tabular-nums',
          tone === 'amber' && 'text-amber-600 dark:text-amber-400',
          tone === 'muted' && 'text-muted-foreground',
        )}
      >
        {value}
      </p>
    </div>
  );
}

function StatusBadge({ item }: { item: CourseDeskItemView }) {
  const meta = ITEM_STATUS_META[item.status];
  return (
    <Badge variant="outline" className={cn('gap-1.5', meta.className)}>
      <span className={cn('size-1.5 rounded-full', meta.dotClassName)} />
      {meta.label}
    </Badge>
  );
}

function KindBadge({ kind }: { kind: CourseDeskItemKind }) {
  const meta = ITEM_KIND_META[kind];
  return (
    <Badge variant="outline" className={meta.className}>
      {meta.label}
    </Badge>
  );
}

function ItemEditorDialog({
  courseId,
  item,
  onClose,
  onSaved,
}: {
  courseId: string;
  item: CourseDeskItemView | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<CourseDeskItemKind>('explain');
  const [brief, setBrief] = useState('');
  const [groupLabel, setGroupLabel] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    setTitle(item.title);
    setKind(item.kind);
    setBrief(item.brief ?? '');
    setGroupLabel(item.groupLabel ?? '');
    setError(null);
  }, [item]);

  async function save() {
    if (!item) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setError('标题不能为空');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await courseDeskApi.updateItem(courseId, item.id, {
        title: trimmed,
        kind,
        brief: brief.trim(),
        groupLabel: groupLabel.trim(),
      });
      await onSaved();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={item !== null} onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>编辑条目</DialogTitle>
          <DialogDescription>
            改产出要求（brief）后，已挂内容的条目会变成「待更新」——内容还是旧要求做的。
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="item-title">标题</Label>
            <Input
              id="item-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>类型</Label>
              <Select value={kind} onValueChange={(value) => setKind(value as CourseDeskItemKind)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="explain">讲解</SelectItem>
                  <SelectItem value="lab">实操</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="item-group">分组（可选）</Label>
              <Input
                id="item-group"
                value={groupLabel}
                placeholder="例如：模块一"
                onChange={(event) => setGroupLabel(event.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="item-brief">产出要求（brief）</Label>
            <Textarea
              id="item-brief"
              value={brief}
              rows={3}
              placeholder="这节课要讲什么、演示什么；M1 排产时作为生成要求。"
              onChange={(event) => setBrief(event.target.value)}
            />
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button onClick={() => void save()} disabled={saving || !title.trim()}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AddItemsDialog({
  courseId,
  open,
  onOpenChange,
  onAdded,
}: {
  courseId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: () => Promise<void>;
}) {
  const [stages, setStages] = useState<LibraryStage[]>([]);
  const [stagesLoading, setStagesLoading] = useState(false);
  const [stagesError, setStagesError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<CourseDeskItemKind>('explain');
  const [brief, setBrief] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelected(new Set());
    setError(null);
    setSearch('');
    setStagesLoading(true);
    setStagesError(null);
    courseDeskApi
      .listLibraryStages()
      .then(setStages)
      .catch((cause: unknown) =>
        setStagesError(cause instanceof Error ? cause.message : '内容库加载失败'),
      )
      .finally(() => setStagesLoading(false));
  }, [open]);

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return stages;
    return stages.filter((stage) => stage.name.toLowerCase().includes(keyword));
  }, [search, stages]);

  function toggle(stageId: string) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(stageId)) next.delete(stageId);
      else next.add(stageId);
      return next;
    });
  }

  async function addFromLibrary() {
    const picked = stages.filter((stage) => selected.has(stage.id));
    if (picked.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const items: NewCourseDeskItem[] = picked.map((stage) => ({
        title: stage.name,
        kind: 'explain',
        stageId: stage.id,
      }));
      await courseDeskApi.addItems(courseId, items);
      await onAdded();
      onOpenChange(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '添加失败');
    } finally {
      setBusy(false);
    }
  }

  async function addBlank() {
    const trimmed = title.trim();
    if (!trimmed) {
      setError('标题不能为空');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await courseDeskApi.addItems(courseId, [
        { title: trimmed, kind, brief: brief.trim() || undefined },
      ]);
      setTitle('');
      setBrief('');
      await onAdded();
      onOpenChange(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '添加失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>添加条目</DialogTitle>
          <DialogDescription>从内容库挑现成的课件，或者先放一条空白条目占位。</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="library">
          <TabsList>
            <TabsTrigger value="library">从内容库</TabsTrigger>
            <TabsTrigger value="blank">空白条目</TabsTrigger>
          </TabsList>

          <TabsContent value="library" className="space-y-3 pt-2">
            <div className="flex items-center gap-2">
              <Input
                value={search}
                placeholder="搜索内容库…"
                onChange={(event) => setSearch(event.target.value)}
              />
              {filtered.length > 0 ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setSelected(
                      selected.size === filtered.length
                        ? new Set()
                        : new Set(filtered.map((stage) => stage.id)),
                    )
                  }
                >
                  {selected.size === filtered.length ? '全不选' : '全选'}
                </Button>
              ) : null}
            </div>

            {stagesLoading ? (
              <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                正在加载内容库…
              </div>
            ) : stagesError ? (
              <p className="text-sm text-destructive">{stagesError}</p>
            ) : filtered.length === 0 ? (
              <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
                {stages.length === 0
                  ? '内容库还是空的：先去生成或导入一个课件，再回来排课。'
                  : '没有匹配的课件。'}
              </p>
            ) : (
              <div className="max-h-72 space-y-1 overflow-y-auto rounded-lg border p-1">
                {filtered.map((stage) => {
                  const checked = selected.has(stage.id);
                  return (
                    <label
                      key={stage.id}
                      className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 hover:bg-muted/50"
                    >
                      <Checkbox checked={checked} onCheckedChange={() => toggle(stage.id)} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">{stage.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {stage.sceneCount} 个场景 · 更新于 {formatDateTime(stage.updatedAt)}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                取消
              </Button>
              <Button onClick={() => void addFromLibrary()} disabled={busy || selected.size === 0}>
                {busy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <FilePlus2 className="size-4" />
                )}
                添加所选（{selected.size}）
              </Button>
            </DialogFooter>
          </TabsContent>

          <TabsContent value="blank" className="space-y-3 pt-2">
            <div className="space-y-1.5">
              <Label htmlFor="new-item-title">标题</Label>
              <Input
                id="new-item-title"
                value={title}
                placeholder="例如：配置静态路由"
                onChange={(event) => setTitle(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>类型</Label>
              <Select value={kind} onValueChange={(value) => setKind(value as CourseDeskItemKind)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="explain">讲解</SelectItem>
                  <SelectItem value="lab">实操</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-item-brief">产出要求（可选）</Label>
              <Textarea
                id="new-item-brief"
                value={brief}
                rows={3}
                placeholder="这节课要讲什么、演示什么。"
                onChange={(event) => setBrief(event.target.value)}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                取消
              </Button>
              <Button onClick={() => void addBlank()} disabled={busy || !title.trim()}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                添加条目
              </Button>
            </DialogFooter>
          </TabsContent>
        </Tabs>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
      </DialogContent>
    </Dialog>
  );
}

export function CourseWorkspace({ courseId }: { courseId: string }) {
  const router = useRouter();
  const [detail, setDetail] = useState<CourseDeskCourseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<CourseDeskItemView | null>(null);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [deletingCourse, setDeletingCourse] = useState(false);

  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState('');
  const [savingCourse, setSavingCourse] = useState(false);
  const [courseSaved, setCourseSaved] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setDetail(await courseDeskApi.getCourse(courseId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '课程加载失败');
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadedTitle = detail?.course.title ?? '';
  const loadedGoal = detail?.course.goal ?? '';
  const courseKey = detail?.course.id ?? '';

  useEffect(() => {
    setTitle(loadedTitle);
    setGoal(loadedGoal);
  }, [courseKey, loadedTitle, loadedGoal]);

  const dirty = detail !== null && (title.trim() !== loadedTitle || goal.trim() !== loadedGoal);

  async function saveCourse() {
    if (!detail || savingCourse) return;
    if (!title.trim()) {
      setTitle(detail.course.title);
      return;
    }
    if (!dirty) return;
    setSavingCourse(true);
    setError(null);
    try {
      await courseDeskApi.updateCourse(courseId, { title: title.trim(), goal: goal.trim() });
      setCourseSaved(true);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败');
    } finally {
      setSavingCourse(false);
    }
  }

  async function move(index: number, delta: -1 | 1) {
    if (!detail) return;
    const target = index + delta;
    if (target < 0 || target >= detail.items.length) return;
    const ids = detail.items.map((item) => item.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    const moving = detail.items[index];
    setBusyItemId(moving.id);
    try {
      const items = await courseDeskApi.reorderItems(courseId, ids);
      setDetail((previous) => (previous ? { ...previous, items } : previous));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '排序失败');
    } finally {
      setBusyItemId(null);
    }
  }

  async function removeItem(item: CourseDeskItemView) {
    if (!window.confirm(`从课程里移除「${item.title}」？内容库里的课件不会被删除。`)) return;
    setBusyItemId(item.id);
    try {
      await courseDeskApi.deleteItem(courseId, item.id);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '移除失败');
    } finally {
      setBusyItemId(null);
    }
  }

  async function removeCourse() {
    if (!detail) return;
    if (!window.confirm(`删除课程「${detail.course.title}」？条目会一起删除，内容库不受影响。`)) {
      return;
    }
    setDeletingCourse(true);
    try {
      await courseDeskApi.deleteCourse(courseId);
      router.push('/courses');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '删除失败');
      setDeletingCourse(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 px-6 py-16 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        正在加载课程…
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-4 px-6 py-16 text-center">
        <p className="font-medium">课程打不开</p>
        <p className="text-sm text-muted-foreground">{error ?? '课程不存在，或者已经删除了。'}</p>
        <Button variant="outline" asChild>
          <Link href="/courses">返回课程台</Link>
        </Button>
      </div>
    );
  }

  const { course, items, stats } = detail;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-6 py-8">
      <div className="flex items-center justify-between gap-3">
        <Button variant="ghost" size="sm" asChild className="-ml-2">
          <Link href="/courses">
            <ArrowLeft className="size-4" />
            课程台
          </Link>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          onClick={() => void removeCourse()}
          disabled={deletingCourse}
        >
          {deletingCourse ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Trash2 className="size-3.5" />
          )}
          删除课程
        </Button>
      </div>

      <header className="space-y-1.5">
        <div className="-mx-1 flex items-start gap-2">
          <input
            value={title}
            aria-label="课程标题"
            placeholder="课程标题"
            onChange={(event) => setTitle(event.target.value)}
            onBlur={() => void saveCourse()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void saveCourse();
              }
            }}
            className="min-w-0 flex-1 rounded-md bg-transparent px-1 text-2xl font-semibold tracking-tight outline-none transition placeholder:text-muted-foreground/50 focus-visible:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring/30"
          />
          {dirty || savingCourse ? (
            <Button
              size="sm"
              variant="outline"
              className="mt-1"
              onClick={() => void saveCourse()}
              disabled={savingCourse || !title.trim()}
            >
              {savingCourse ? <Loader2 className="size-3.5 animate-spin" /> : null}
              保存
            </Button>
          ) : null}
        </div>
        <textarea
          value={goal}
          aria-label="课程目标"
          rows={2}
          placeholder="写一句课程目标：学完能做什么。后面排产会用到这段描述。"
          onChange={(event) => setGoal(event.target.value)}
          onBlur={() => void saveCourse()}
          className="w-full resize-none rounded-md bg-transparent px-1 text-sm text-muted-foreground outline-none transition placeholder:text-muted-foreground/60 focus-visible:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring/30"
        />
        <p className="px-1 text-xs text-muted-foreground">
          更新于 {formatDateTime(course.updatedAt)}
          {courseSaved && !dirty ? ' · 已保存' : ''}
        </p>
      </header>

      <Card>
        <CardHeader className="gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">进度</CardTitle>
            <span className="text-sm text-muted-foreground">
              {stats.ready}/{stats.total} 就绪 · {stats.percent}%
            </span>
          </div>
          <Progress value={stats.percent} className="h-2" />
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile label="已就绪" value={`${stats.ready}/${stats.total}`} />
          <StatTile label="进度" value={`${stats.percent}%`} />
          <StatTile
            label="待处理"
            value={String(stats.attention)}
            tone={stats.attention > 0 ? 'amber' : 'muted'}
          />
          <StatTile label="预计时长" value={formatDuration(stats.totalDurationSeconds)} />
        </CardContent>
      </Card>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">条目（{items.length}）</h2>
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="size-4" />
            添加条目
          </Button>
        </div>

        {error ? <p className="text-sm text-destructive">{error}</p> : null}

        {items.length === 0 ? (
          <div className="rounded-xl border border-dashed px-6 py-12 text-center text-sm text-muted-foreground">
            还没有条目。从内容库挑课件，或者先放一条空白条目占位。
          </div>
        ) : (
          <div className="space-y-2">
            {items.map((item, index) => {
              const busy = busyItemId === item.id;
              return (
                <div
                  key={item.id}
                  className={cn(
                    'flex items-center gap-3 rounded-lg border bg-card px-3 py-2.5',
                    busy && 'opacity-60',
                  )}
                >
                  <span className="w-5 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-sm font-medium">{item.title}</p>
                      <KindBadge kind={item.kind} />
                      <StatusBadge item={item} />
                      {item.groupLabel ? (
                        <Badge variant="outline" className="border-border text-muted-foreground">
                          {item.groupLabel}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {item.brief?.trim() || '还没有写产出要求（brief）'}
                    </p>
                  </div>
                  <span className="hidden w-20 shrink-0 text-right text-xs tabular-nums text-muted-foreground sm:block">
                    {formatDuration(item.durationSeconds)}
                  </span>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      title="上移"
                      disabled={index === 0 || busy}
                      onClick={() => void move(index, -1)}
                    >
                      <ArrowUp className="size-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      title="下移"
                      disabled={index === items.length - 1 || busy}
                      onClick={() => void move(index, 1)}
                    >
                      <ArrowDown className="size-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      title="编辑"
                      disabled={busy}
                      onClick={() => setEditing(item)}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                    {item.stageId ? (
                      <Button variant="ghost" size="icon-sm" title="打开课件" asChild>
                        <a href={`/classroom/${item.stageId}`} target="_blank" rel="noreferrer">
                          <ExternalLink className="size-3.5" />
                        </a>
                      </Button>
                    ) : (
                      <Button variant="ghost" size="icon-sm" title="还没有挂课件" disabled>
                        <ExternalLink className="size-3.5" />
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      title="移除"
                      disabled={busy}
                      onClick={() => void removeItem(item)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/30 px-3 py-2.5">
          <p className="text-xs text-muted-foreground">
            排产在 M1 接入：M0 只负责把课排出来、看清状态。
          </p>
          <Button size="sm" disabled title="M1 接入后可用">
            确认并排产
          </Button>
        </div>
      </section>

      <AddItemsDialog courseId={courseId} open={addOpen} onOpenChange={setAddOpen} onAdded={load} />
      <ItemEditorDialog
        courseId={courseId}
        item={editing}
        onClose={() => setEditing(null)}
        onSaved={load}
      />
    </div>
  );
}
