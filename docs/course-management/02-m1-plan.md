# 02 — M1 生成排产计划（AI 大纲 → 一次确认 → 自动产出）

> 目标：「主题 + 材料」到 10 条讲解课件全自动，全程只点 1 次确认（概念稿 §9）。
> 上一阶段：M0 已交付（课程/条目 CRUD + 两页 + 状态推导），见 01-m0-plan.md。

## 1. 验收门

1. 详情页「AI 补全大纲」返回结构化条目（约 10 条），可改标题/要求/类型后确认。
2. 点「确认并排产」后，条目进入「排队中 → 产出中 → 已就绪」，不需要再点第二次。
3. 运行上限为 2，超出部分排队；前一条完成后自动起下一条（页面轮询推进）。
4. 每条完成后自动回填 `stageId`，详情页可一键打开 `/classroom/<stageId>`。
5. 改 brief 后条目变「待更新」（M0 已有推导，M1 要保证重排后能被清掉）。
6. 失败条目显示原因，可单条重试；重试不重复建 run。
7. 课程可挂素材（`materialIds`），排产时作为 `materialIds` 传给生成器。

## 2. 范围

做：课程素材、AI 大纲起草、确认闸、explain 排产队列、运行对账回填、单条重做、失败展示。

不做：

- lab（实操录屏）排产 —— M2；
- 逐条大纲确认 —— 只有课程大纲一次确认；
- 常驻后台 worker —— 用请求触发 + 页面轮询（关页面=暂停推进）；
- 给 `/courses` 挂导航入口 —— 待产品决定；
- 内容库/用量页 —— M3。

## 3. 数据变更（迁移 v2 + v3）

```sql
ALTER TABLE course_desk_course
  ADD COLUMN material_ids JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE course_desk_item
  ADD COLUMN production_run_id TEXT,
  ADD COLUMN production_requested_at TIMESTAMPTZ,
  ADD COLUMN last_error TEXT;

CREATE INDEX course_desk_item_queue_idx
  ON course_desk_item (owner_id, production_requested_at)
  WHERE production_requested_at IS NOT NULL;

-- v3：重做时旧内容还在，派发那刻不能改写 brief_hash
ALTER TABLE course_desk_item
  ADD COLUMN production_brief_hash TEXT;
```

`brief_hash` 描述「当前挂的内容来自哪版需求」：首次挂内容/产出完成时写入。重做时旧内容仍指着旧需求，所以派发只把本次 run 的指纹暂存到 `production_brief_hash`；内容回填时再搬进 `brief_hash`。run 失败、取消、派发失败都只清暂存——旧内容于是保持 `stale`，不会假装已经跟上新需求。

`generation_runs` 仍是唯一事实来源：本层只存 `production_run_id` 指针，状态在读取时对账（与 M0「状态推导不落表」一致）。

## 4. 状态与推导

新增 `queued`（排队中）。优先级：

```
needs_takeover > failed > producing > queued > stale > ready > planned
```

- `producing`：`runState ∈ {preparing, outlining, awaiting_outline_confirmation, generating}`，或 rec_job 处于活跃 phase。
- `failed`：rec_job `failed`；或 run `paused | ended`；或 run `completed` 但没有 `stageId`。
- `queued`：`production_requested_at` 非空且没有活跃 run。
- 其余同 M0：`stale`（`brief_hash` 与当前 brief 哈希不等）、`ready`、`planned`。

条目视图新增 `production: { runId, state, requestedAt } | null` 与 `lastError: string | null`。

## 5. 接口

### POST /api/courses/[id]/outline

Body：`{ count?: number(1..30，默认 10), instruction?: string }`。

- 课程必须有目标（`goal` 非空），否则 400。
- 调一次模型（`scene-outlines-stream`），返回 `{ items: [{title, brief, kind, groupLabel}] }`，**不写库**。
- 失败：502 `OUTLINE_DRAFT_FAILED`，消息带原因。

### POST /api/courses/[id]/plan

Body：`{ items?: NewItem[], start?: boolean（默认 true） }`。

- `items` 走 M0 的 `parseNewItems` 校验；按规范化标题与已有条目去重后追加。
- 标记 `outline_confirmed_at`（已有则保留原值）。
- 给该课所有「explain 且无 content 且未排队」的条目写 `production_requested_at = now()`。
- `start=true` 时立即尝试起跑（受并发上限约束），返回课程详情。
- 重复调用幂等：已排队/已产出的条目不会重复排队。

### POST /api/courses/[id]/items/[itemId]/redo

- `explain`：清 `production_run_id`、置 `production_requested_at=now()`、清 `last_error`，尝试起跑。
- 已有活跃 run：409 `ITEM_BUSY`。
- `lab`：400 `LAB_RECORDING_NOT_READY`（M2 再做）。

### PATCH /api/courses/[id]

新增可选 `materialIds: string[]`（≤20，去重）。只存 id，有效性在起跑时由 `startGenerationRun` 的素材校验兜底。

### GET /api/courses 与 GET /api/courses/[id]

读取前先对账（见 §6），条目带新字段。

## 6. 排产队列与对账

容量 = `generationRunConfig().maxActiveRunsPerOwner`（默认 2）− 当前 LIMITED（preparing/outlining/generating）运行数。

触发点：`plan`、`redo`、列表/详情 GET（页面轮询）。

起跑输入：

```
requirement      = buildExplainRequirement({ course, item })
materialIds      = course.materialIds
interactive      = false
taskEngine       = false
sceneTypes       = ['slide']
agents           = { mode: 'auto' }
outlineReview    = 'auto'
```

`startGenerationRun(ownerId, input, { principal, request, origin: 'course-desk' })` 成功后回填 `production_run_id`、清 `production_requested_at`。

对账（每次读详情/列表前）：

1. 取该 owner 有 `production_run_id` 的条目，`readGenerationRun` 读状态；
2. `completed` 且有 `stage_id`：按 `(owner_id, stage_id)` upsert `course_desk_content`，回填 `item.content_id`，清排队与错误；
3. `paused | ended`：写 `last_error`（run.error 或「生成已停止」），清排队（等用户重试）；
4. `completed` 但无 `stage_id`：写错误「生成完成但没有产出课件」。

单条起跑失败不阻塞其余；`startRefusal` 的 4xx 记录到 `last_error` 并停止该条目排队（避免每次刷新都重试一个必然失败的任务），5xx/网络错误保留排队。

## 7. 提示词与解析

系统提示：职业教育课程设计助手，只输出 JSON。

用户提示要点：课程标题、课程目标、已有条目（去重参考）、素材文件名、目标条数、章节分组偏好；要求「每节对应一个可单独生成的讲解课件；操作类条目 kind=lab」。

输出：`{"items":[{"title","brief","kind","groupLabel"}]}`。

解析（纯函数 `parseOutlineDraft`）：

- 去掉 ``` 代码围栏，截取首个 `{` 到末个 `}`；
- `items` 必须是数组，逐项校验 title（≤200，必填）、brief（≤2000）、kind（`explain|lab`，默认 explain）、groupLabel（≤80）；
- 规范化标题去重；最多 30 条；全无效时报「模型没有返回可用大纲」。

## 8. 文件清单

新增：

- `lib/course-desk/outline.ts` — `parseOutlineDraft` / `normalizeOutlineTitle`；
- `lib/course-desk/requirement.ts` — `buildExplainRequirement`；
- `lib/server/course-desk/outline.ts` — `draftCourseOutline`（提示词 + `resolveModel` + `callLLM`）；
- `lib/server/course-desk/production.ts` — 容量、排队选取、起跑、对账；
- `app/api/courses/[id]/outline/route.ts`；
- `app/api/courses/[id]/plan/route.ts`；
- `app/api/courses/[id]/items/[itemId]/redo/route.ts`；
- `tests/lib/course-desk/{outline,requirement,queue}.test.ts`。

修改：`lib/persistence/course-desk.ts`（v2 迁移）、`lib/course-desk/{types,status,validation}.ts`、`lib/server/course-desk/store.ts`、`app/api/courses/route.ts`、`app/api/courses/[id]/route.ts`、`app/api/courses/[id]/items/[itemId]/route.ts`、`lib/server/generation-run-hooks/types.ts`（origin 加 `'course-desk'`）、`components/course-desk/{client,course-workspace}.tsx`。

## 9. 步骤与提交

| # | 内容 | 提交 |
|---|---|---|
| 1 | 本计划 | `docs(course-desk): add M1 production plan` |
| 2+3 | 迁移 v2、类型、状态推导、校验、大纲/需求解析、store（素材列、对账、排队、回填）+ 单测 | `feat(course-desk): add M1 schema, statuses and production store` |
| 4 | 排产服务、大纲 AI、三个路由、origin | `feat(course-desk): draft outlines and start explain runs` |
| 5 | 详情页：AI 大纲对话框、排队/失败/重试、素材、轮询 | `feat(course-desk): wire outline and production into the course page` |
| 6 | 真实课程验收记录（§6 追加） | `test(course-desk): verify M1 production on a real course` |

### 执行记录

- 步骤 1：`d900bf51b docs(course-desk): add M1 production plan`。
- 步骤 2+3 合并提交：store 的列映射与类型改动必须同时落地，否则中间提交 tsc 不过；合并为一个可编译的提交。`./node_modules/.bin/vitest run tests/lib/course-desk` 45 例通过，`tsc --noEmit` 干净，prettier 已格式化。store 的 SQL 行为（对账、排队、回填）由步骤 6 的真实课程验收覆盖，未加依赖 PG 的契约测试。

- 步骤 4：`feat(course-desk): draft outlines and start explain runs` —— `lib/server/course-desk/{outline,production}.ts`、三个路由、origin 加 `'course-desk'`；`tsc` 干净。
- 步骤 5：`feat(course-desk): wire outline and production into the course page` —— 详情页的 AI 大纲/素材对话框、4 秒轮询、行内重做与失败原因、`client.ts` 的 `outline/plan/redoItem/listMaterials`。
- 步骤 5 验收中发现并修复（`fix(course-desk): keep production intent off the frozen content hash`）：
  1. `getQueuedProductionItems` 带着 `content_id IS NULL`，重做条目（旧内容还在）永远排不出来；
  2. `markProductionStarted` 同样要求 `content_id IS NULL`，且把 `brief_hash` 当场改写成新需求——取消重做后旧内容被误判为 `ready`；
  3. 迁移 v3 引入 `production_brief_hash` 暂存本次 run 的意图指纹，回填时才落到 `brief_hash`。

## 10. 风险与未决

- **生成质量**：M1 只保证「可编辑优先」，不保证一次生成正确；失败可重试，产物在 classroom 里改。
- **队列只在页面打开时推进**：可接受；M2 若做录屏排产，需要常驻调度。
- **并发 2**：两条 run 同时跑更省墙钟，但模型额度与磁盘压力上升；先用默认值。
- **素材**：只传文件名与 id，不做 RAG 检索；生成器自己分析素材。
- **未决**：`/courses` 导航入口；大纲条数与 scene 数上限的产品默认值。
