'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  ExternalLink,
  FilePlus2,
  FileText,
  FileUp,
  Film,
  ListChecks,
  Loader2,
  Mic,
  Paperclip,
  Pencil,
  PlayCircle,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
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
  CourseDeskExportJobRecord,
  CourseDeskItemKind,
  CourseDeskItemView,
} from '@/lib/course-desk/types';
import { cn } from '@/lib/utils';

import { ExportCourseDialog } from './export-course-dialog';
import { useCourseExportWorker } from './export-worker';
import {
  courseDeskApi,
  formatDateTime,
  formatDuration,
  courseVideoUrl,
  ITEM_KIND_META,
  ITEM_STATUS_META,
  type LibraryStage,
  type NewCourseDeskItem,
  type OutlineDraftItemClient,
  type OwnerMaterialView,
} from './client';
import { ImportItemsDialog } from './import-items-dialog';
import { ChapterDocsDialog } from './chapter-docs-dialog';
import { DocumentsDialog } from './documents-dialog';
import { VoiceDialog, voiceLabel } from './voice-dialog';
import { RegisterVideoDialog, type RegisterVideoResult } from './register-video-dialog';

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

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function OutlineDialog({
  courseId,
  open,
  onOpenChange,
  onSaved,
}: {
  courseId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => Promise<void>;
}) {
  const [count, setCount] = useState('10');
  const [instruction, setInstruction] = useState('');
  const [items, setItems] = useState<OutlineDraftItemClient[]>([]);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setInstruction('');
    setItems([]);
    setError(null);
  }, [open]);

  async function generate() {
    setGenerating(true);
    setError(null);
    try {
      const parsed = Number(count);
      const drafts = await courseDeskApi.outline(courseId, {
        count: Number.isInteger(parsed) && parsed > 0 ? parsed : undefined,
        instruction: instruction.trim() || undefined,
      });
      setItems(drafts);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '起草大纲失败');
    } finally {
      setGenerating(false);
    }
  }

  function patchRow(index: number, patch: Partial<OutlineDraftItemClient>) {
    setItems((previous) => previous.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  function removeRow(index: number) {
    setItems((previous) => previous.filter((_, i) => i !== index));
  }

  async function commit(start: boolean) {
    const payload = items
      .map((item) => ({
        title: item.title.trim(),
        brief: item.brief?.trim() || undefined,
        kind: item.kind,
        groupLabel: item.groupLabel?.trim() || undefined,
      }))
      .filter((item) => item.title.length > 0);
    if (payload.length === 0) {
      setError('至少保留一条有标题的条目');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await courseDeskApi.plan(courseId, { items: payload, start });
      await onSaved();
      onOpenChange(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存大纲失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>AI 补全大纲</DialogTitle>
          <DialogDescription>
            模型根据课程标题、目标和素材起草条目。你可以逐条改标题、要求、类型和分组；确认后只有这一次人工确认。
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-end gap-2">
          <div className="w-24 space-y-1.5">
            <Label htmlFor="outline-count">条数</Label>
            <Input
              id="outline-count"
              value={count}
              inputMode="numeric"
              onChange={(event) => setCount(event.target.value)}
            />
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <Label htmlFor="outline-instruction">额外要求（可选）</Label>
            <Input
              id="outline-instruction"
              value={instruction}
              placeholder="例如：面向零基础学员，多用命令行演示"
              onChange={(event) => setInstruction(event.target.value)}
            />
          </div>
          <Button variant="outline" onClick={() => void generate()} disabled={generating}>
            {generating ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Sparkles className="size-4" />
            )}
            {items.length > 0 ? '重新生成' : '生成大纲'}
          </Button>
        </div>

        {items.length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
            {generating ? '正在起草…' : '还没有大纲：点「生成大纲」，或者取消后手动添加条目。'}
          </p>
        ) : (
          <div className="max-h-[46vh] space-y-2 overflow-y-auto pr-1">
            {items.map((item, index) => (
              <div key={index} className="space-y-2 rounded-lg border bg-muted/20 p-2.5">
                <div className="flex items-center gap-2">
                  <span className="w-5 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                    {index + 1}
                  </span>
                  <Input
                    value={item.title}
                    aria-label={`第 ${index + 1} 条标题`}
                    onChange={(event) => patchRow(index, { title: event.target.value })}
                  />
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title="移除这条"
                    onClick={() => removeRow(index)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-2 pl-7">
                  <Select
                    value={item.kind}
                    onValueChange={(value) =>
                      patchRow(index, { kind: value as CourseDeskItemKind })
                    }
                  >
                    <SelectTrigger className="h-8 w-24">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="explain">讲解</SelectItem>
                      <SelectItem value="lab">实操</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input
                    className="h-8 w-40"
                    value={item.groupLabel ?? ''}
                    placeholder="分组（可选）"
                    aria-label={`第 ${index + 1} 条分组`}
                    onChange={(event) => patchRow(index, { groupLabel: event.target.value })}
                  />
                  <Textarea
                    className="min-h-8 flex-1"
                    rows={1}
                    value={item.brief ?? ''}
                    placeholder="这一节要讲什么"
                    aria-label={`第 ${index + 1} 条要求`}
                    onChange={(event) => patchRow(index, { brief: event.target.value })}
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {error ? <p className="text-sm text-destructive">{error}</p> : null}

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            取消
          </Button>
          <Button
            variant="outline"
            onClick={() => void commit(false)}
            disabled={saving || items.length === 0}
          >
            只保存大纲
          </Button>
          <Button onClick={() => void commit(true)} disabled={saving || items.length === 0}>
            {saving ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <ListChecks className="size-4" />
            )}
            确认并排产
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MaterialsDialog({
  courseId,
  attached,
  open,
  onOpenChange,
  onSaved,
}: {
  courseId: string;
  attached: string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => Promise<void>;
}) {
  const [materials, setMaterials] = useState<OwnerMaterialView[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelected(new Set(attached));
    setError(null);
    setLoading(true);
    courseDeskApi
      .listMaterials()
      .then(setMaterials)
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : '素材库加载失败'),
      )
      .finally(() => setLoading(false));
    // attached 只在打开时取一次快照，避免轮询把它改回旧值。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, courseId]);

  function toggle(materialId: string) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(materialId)) next.delete(materialId);
      else next.add(materialId);
      return next;
    });
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await courseDeskApi.updateCourse(courseId, { materialIds: [...selected] });
      await onSaved();
      onOpenChange(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存素材失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>课程素材</DialogTitle>
          <DialogDescription>
            选中的素材会随每条讲解一起交给生成器分析。素材本身留在素材库里，不复制进课程。
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            正在加载素材…
          </div>
        ) : materials && materials.length > 0 ? (
          <div className="max-h-[46vh] space-y-1 overflow-y-auto rounded-lg border p-1">
            {materials.map((material) => {
              const checked = selected.has(material.materialId);
              return (
                <label
                  key={material.materialId}
                  className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 hover:bg-muted/50"
                >
                  <Checkbox checked={checked} onCheckedChange={() => toggle(material.materialId)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">
                      {material.originalName ?? material.materialId}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {material.kind} · {formatBytes(material.bytes)}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
            素材库还是空的：先在生成课件时上传素材，再回来选。
          </p>
        )}

        {error ? <p className="text-sm text-destructive">{error}</p> : null}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            取消
          </Button>
          <Button onClick={() => void save()} disabled={saving || loading}>
            {saving ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Paperclip className="size-4" />
            )}
            保存（{selected.size}）
          </Button>
        </DialogFooter>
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
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exports, setExports] = useState<CourseDeskExportJobRecord[]>([]);
  const [editing, setEditing] = useState<CourseDeskItemView | null>(null);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [deletingCourse, setDeletingCourse] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [materialsOpen, setMaterialsOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [documentsOpen, setDocumentsOpen] = useState(false);
  const [chapterDocsOpen, setChapterDocsOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);
  const [videoItemId, setVideoItemId] = useState<string | null>(null);
  const [playing, setPlaying] = useState<CourseDeskItemView | null>(null);
  const [planning, setPlanning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [collapsedChapters, setCollapsedChapters] = useState<Set<string>>(new Set());
  const [exportingChapter, setExportingChapter] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState('');
  const [savingCourse, setSavingCourse] = useState(false);
  const [courseSaved, setCourseSaved] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [nextDetail, nextExports] = await Promise.all([
        courseDeskApi.getCourse(courseId),
        courseDeskApi.listExports(courseId).catch(() => null),
      ]);
      setDetail(nextDetail);
      if (nextExports) setExports(nextExports);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '课程加载失败');
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    void load();
  }, [load]);

  const hasPendingProduction =
    detail?.items.some((item) => item.status === 'queued' || item.status === 'producing') ?? false;

  // 出片队列的浏览器执行者：有排队任务才认领，最多同时两条。
  useCourseExportWorker({ courseId, jobs: exports, onChanged: () => void load() });

  useEffect(() => {
    if (!hasPendingProduction) return;
    const timer = window.setInterval(() => {
      void load();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [hasPendingProduction, load]);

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

  const applyVideoResult = useCallback((result: RegisterVideoResult) => {
    setDetail((previous) => {
      if (!previous) return previous;
      if (result.items) {
        return { ...previous, items: result.items, stats: result.stats ?? previous.stats };
      }
      if (result.item) {
        const item = result.item;
        return {
          ...previous,
          items: previous.items.map((row) => (row.id === item.id ? item : row)),
        };
      }
      return previous;
    });
    if (result.item) setNotice(`「${result.item.title}」已登记成片`);
  }, []);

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

  async function redoItem(item: CourseDeskItemView) {
    if (!item.brief?.trim()) {
      setError('这条还没有产出要求（brief），先写上再重做。');
      setEditing(item);
      return;
    }
    setBusyItemId(item.id);
    setError(null);
    setNotice(null);
    try {
      const result = await courseDeskApi.redoItem(courseId, item.id);
      setDetail((previous) =>
        previous
          ? { ...previous, items: result.items, stats: result.stats ?? previous.stats }
          : previous,
      );
      if (result.pumpError) setError(result.pumpError);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '重做失败');
    } finally {
      setBusyItemId(null);
    }
  }

  async function confirmPlan() {
    if (!detail || planning) return;
    const confirmed = detail.course.outlineConfirmedAt !== null;
    const message = confirmed
      ? '把还没产出的讲解条目加入队列？'
      : '确认大纲并排产？讲解条目会自动排队产出，过程中不用再逐条确认；产出可以随时编辑或重做。';
    if (!window.confirm(message)) return;
    setPlanning(true);
    setError(null);
    setNotice(null);
    try {
      const result = await courseDeskApi.plan(courseId, { start: true });
      setDetail((previous) =>
        previous
          ? {
              ...previous,
              course: result.course ?? previous.course,
              items: result.items,
              stats: result.stats ?? previous.stats,
            }
          : previous,
      );
      if (result.pumpError) setError(result.pumpError);
      else if (result.queued > 0) setNotice(`已排产 ${result.queued} 条，正在自动产出`);
      else setNotice('已确认，暂时没有需要产出的条目');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '排产失败');
    } finally {
      setPlanning(false);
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
  const activeExports = exports.filter((job) =>
    ['queued', 'building', 'uploading', 'rendering'].includes(job.status),
  ).length;
  const activeExportItemIds = new Set(
    exports
      .filter((job) => ['queued', 'building', 'uploading', 'rendering'].includes(job.status))
      .map((job) => job.itemId),
  );
  const exportCandidates = items.filter(
    (item) =>
      item.kind === 'explain' &&
      item.status === 'ready' &&
      item.stageId !== null &&
      item.videoFileName === null &&
      !activeExportItemIds.has(item.id),
  ).length;

  // 章节视图：按 groupLabel 分组（未填的分到「未分组」），保持条目原有顺序。
  const chapterKeyOf = (item: CourseDeskItemView): string => item.groupLabel?.trim() || '未分组';
  const chapterMap = new Map<
    string,
    { key: string; items: CourseDeskItemView[]; ready: number; exportable: CourseDeskItemView[] }
  >();
  for (const item of items) {
    const key = chapterKeyOf(item);
    const entry = chapterMap.get(key) ?? { key, items: [], ready: 0, exportable: [] };
    entry.items.push(item);
    if (item.status === 'ready') entry.ready += 1;
    if (
      item.kind === 'explain' &&
      item.status === 'ready' &&
      item.stageId !== null &&
      item.videoFileName === null &&
      !activeExportItemIds.has(item.id)
    ) {
      entry.exportable.push(item);
    }
    chapterMap.set(key, entry);
  }
  const chapters = [...chapterMap.values()];
  const visibleItems = items.filter((item) => !collapsedChapters.has(chapterKeyOf(item)));

  function toggleChapter(key: string) {
    setCollapsedChapters((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function exportChapter(chapter: { key: string; exportable: CourseDeskItemView[] }) {
    if (exportingChapter !== null) return;
    setExportingChapter(chapter.key);
    setError(null);
    try {
      const result = await courseDeskApi.enqueueExports(courseId, {
        itemIds: chapter.exportable.map((item) => item.id),
      });
      setNotice(
        result.added > 0
          ? `已把「${chapter.key}」的 ${result.added} 条加入出片队列`
          : '本章没有可出片的条目',
      );
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '本章出片失败');
    } finally {
      setExportingChapter(null);
    }
  }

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
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setVoiceOpen(true)}
              title="讲解视频的旁白音色"
            >
              <Mic className="size-4" />
              音色 · {voiceLabel(course.narrationVoice)}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setChapterDocsOpen(true)}
              title="按章编辑 Markdown，渲染成手册"
            >
              <BookOpen className="size-4" />
              手册
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setDocumentsOpen(true)}
              title="培训手册、任务书、试题册、题库与评分细则"
            >
              <FileText className="size-4" />
              文档
            </Button>
            <Button size="sm" variant="outline" onClick={() => setMaterialsOpen(true)}>
              <Paperclip className="size-4" />
              素材{course.materialIds.length > 0 ? `（${course.materialIds.length}）` : ''}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setOutlineOpen(true)}
              disabled={!course.goal?.trim()}
              title={course.goal?.trim() ? undefined : '先写课程目标，再让 AI 起草大纲'}
            >
              <Sparkles className="size-4" />
              AI 大纲
            </Button>
            <Button size="sm" variant="outline" onClick={() => setImportOpen(true)}>
              <FileUp className="size-4" />
              导入
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setVideoItemId(null);
                setVideoOpen(true);
              }}
            >
              <Film className="size-4" />
              成片
            </Button>
            <Button size="sm" variant="outline" onClick={() => setExportOpen(true)}>
              <Clapperboard className="size-4" />
              出片{activeExports > 0 ? `（${activeExports}）` : ''}
            </Button>
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="size-4" />
              添加条目
            </Button>
          </div>
        </div>

        {error ? <p className="text-sm text-destructive">{error}</p> : null}

        {items.length === 0 ? (
          <div className="rounded-xl border border-dashed px-6 py-12 text-center text-sm text-muted-foreground">
            还没有条目。从内容库挑课件，或者先放一条空白条目占位。
          </div>
        ) : (
          <div className="space-y-2">
            {visibleItems.map((item) => {
              const index = items.indexOf(item);
              const chapterKey = chapterKeyOf(item);
              const chapter = chapterMap.get(chapterKey);
              const firstOfChapter = chapter?.items[0]?.id === item.id;
              const busy = busyItemId === item.id;
              return (
                <Fragment key={item.id}>
                  {firstOfChapter && chapters.length > 1 ? (
                    <div className="mt-4 flex flex-wrap items-center gap-2 border-b pb-1.5">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title="折叠 / 展开本章"
                        onClick={() => toggleChapter(chapterKey)}
                      >
                        {collapsedChapters.has(chapterKey) ? (
                          <ChevronRight className="size-4" />
                        ) : (
                          <ChevronDown className="size-4" />
                        )}
                      </Button>
                      <p className="text-sm font-semibold">{chapterKey}</p>
                      <Badge variant="outline">
                        {chapter?.ready ?? 0}/{chapter?.items.length ?? 0} 就绪
                      </Badge>
                      {chapter && chapter.exportable.length > 0 ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="ml-auto"
                          disabled={exportingChapter !== null}
                          onClick={() => void exportChapter(chapter)}
                        >
                          {exportingChapter === chapterKey ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Clapperboard className="size-3.5" />
                          )}
                          本章出片 {chapter.exportable.length}
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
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
                        {item.stageId ? (
                          <a
                            href={`/classroom/${item.stageId}`}
                            target="_blank"
                            rel="noreferrer"
                            className="truncate text-sm font-medium hover:underline"
                            title="打开课件"
                          >
                            {item.title}
                          </a>
                        ) : (
                          <p className="truncate text-sm font-medium">{item.title}</p>
                        )}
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
                      {item.lastError && (item.status === 'failed' || item.status === 'stale') ? (
                        <p className="truncate text-xs text-destructive">{item.lastError}</p>
                      ) : null}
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
                      {(item.status === 'failed' || item.status === 'stale') &&
                      item.kind === 'explain' ? (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="重做"
                          disabled={busy}
                          onClick={() => void redoItem(item)}
                        >
                          <RotateCcw className="size-3.5" />
                        </Button>
                      ) : null}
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
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 gap-1 px-2 text-xs"
                          asChild
                        >
                          <a href={`/classroom/${item.stageId}`} target="_blank" rel="noreferrer">
                            <ExternalLink className="size-3.5" />
                            课件
                          </a>
                        </Button>
                      ) : null}
                      {item.videoFileName ? (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="播放成片"
                          disabled={busy}
                          onClick={() => setPlaying(item)}
                        >
                          <PlayCircle className="size-3.5" />
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="登记成片"
                          disabled={busy}
                          onClick={() => {
                            setVideoItemId(item.id);
                            setVideoOpen(true);
                          }}
                        >
                          <Upload className="size-3.5" />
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
                </Fragment>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/30 px-3 py-2.5">
          <div className="min-w-0 space-y-0.5">
            <p className="text-xs text-muted-foreground">
              {course.outlineConfirmedAt
                ? '大纲已确认：新加的讲解条目可以再排一次，单条失败或过期用行内的「重做」。'
                : '确认大纲是唯一的人工闸：确认后讲解条目自动排队产出，不再逐条确认。'}
            </p>
            {notice ? <p className="text-xs text-emerald-600">{notice}</p> : null}
          </div>
          <Button
            size="sm"
            onClick={() => void confirmPlan()}
            disabled={planning || items.length === 0}
          >
            {planning ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <ListChecks className="size-4" />
            )}
            {course.outlineConfirmedAt ? '排产新增条目' : '确认并排产'}
          </Button>
        </div>
      </section>

      <OutlineDialog
        courseId={courseId}
        open={outlineOpen}
        onOpenChange={setOutlineOpen}
        onSaved={load}
      />
      <MaterialsDialog
        courseId={courseId}
        attached={course.materialIds}
        open={materialsOpen}
        onOpenChange={setMaterialsOpen}
        onSaved={load}
      />
      <ChapterDocsDialog
        courseId={courseId}
        open={chapterDocsOpen}
        onOpenChange={setChapterDocsOpen}
      />
      <DocumentsDialog courseId={courseId} open={documentsOpen} onOpenChange={setDocumentsOpen} />
      <VoiceDialog
        courseId={courseId}
        current={course.narrationVoice}
        open={voiceOpen}
        onOpenChange={setVoiceOpen}
        onSaved={load}
      />
      <AddItemsDialog courseId={courseId} open={addOpen} onOpenChange={setAddOpen} onAdded={load} />
      <ImportItemsDialog
        courseId={courseId}
        existingTitles={items.map((item) => item.title)}
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={() => void load()}
      />
      <ExportCourseDialog
        courseId={courseId}
        open={exportOpen}
        onOpenChange={setExportOpen}
        candidates={exportCandidates}
        jobs={exports}
        onChanged={() => void load()}
      />
      <RegisterVideoDialog
        courseId={courseId}
        open={videoOpen}
        onOpenChange={(next) => {
          setVideoOpen(next);
          if (!next) setVideoItemId(null);
        }}
        items={items}
        initialItemId={videoItemId}
        onChanged={applyVideoResult}
      />
      <Dialog
        open={playing !== null}
        onOpenChange={(next) => {
          if (!next) setPlaying(null);
        }}
      >
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{playing?.title ?? '成片'}</DialogTitle>
            <DialogDescription>条目已登记的成片，可直接预览。</DialogDescription>
          </DialogHeader>
          {playing?.videoFileName ? (
            <video
              controls
              className="w-full rounded-md border bg-black"
              src={courseVideoUrl(courseId, playing.videoFileName)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
      <ItemEditorDialog
        courseId={courseId}
        item={editing}
        onClose={() => setEditing(null)}
        onSaved={load}
      />
    </div>
  );
}
