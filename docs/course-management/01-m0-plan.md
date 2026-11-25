# M0 影子层 · 实施计划

> 2026-11-25 · 依据 [`00-product-concept.md`](./00-product-concept.md) §9 的 M0 行：
> **4 张表 + 课程 CRUD + 两个页面 + 手工挂现有 `stage`**；验收 = 用现有内容建出 1 门真实课，
> 进度条与库里一致，不写任何 AI。

---

## 0. 范围

**做**

- 1 个迁移（4 张表）、1 个持久层、1 个 store、1 组 API（6 个 route 文件）、2 个页面；
- 条目可以挂**已存在的 `stage`**（内容库 = 上游 `document_stages`，不复制内容）；
- 状态全部**推导**，不建 `state` 列、不建状态机表；
- 纯函数（状态推导 / 校验）有单测。

**不做**（M1/M2 才有，页面留位但不实现）

- AI 大纲、`generation-runs` 排产、`stageId` 回填（M1）；
- `rec_job` 的 worker 与录制（M2，本层只建表）；
- 导出拼接（M3）；
- 拖拽排序（M0 用上移/下移；M1 换 dnd）；
- 导航入口改造（首页 `classic-home.tsx` 当前有未提交改动，不动；M0 直接访问 `/courses`）。

---

## 1. 表设计（迁移 v1）

表名加 `course_desk_` 前缀（与 `curriculum_*` 同一约定，避免与上游/旧层撞名）；文档里的逻辑名
（`course` / `content` / `course_item` / `rec_job`）不变。

```sql
CREATE TABLE course_desk_course (
  id                  TEXT PRIMARY KEY,
  owner_id            TEXT NOT NULL,
  title               TEXT NOT NULL,
  goal                TEXT,
  outline_confirmed_at TIMESTAMPTZ,   -- 唯一人工闸；NULL = 草稿
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE course_desk_content (
  id          TEXT PRIMARY KEY,
  owner_id    TEXT NOT NULL,
  kind        TEXT NOT NULL,          -- classroom | video
  stage_id    TEXT,                   -- kind=classroom
  asset_id    TEXT,                   -- kind=video
  title       TEXT NOT NULL,
  duration_seconds INTEGER,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT course_desk_content_kind_known CHECK (kind IN ('classroom','video')),
  CONSTRAINT course_desk_content_pointer CHECK (
    (kind='classroom' AND stage_id IS NOT NULL AND asset_id IS NULL) OR
    (kind='video'     AND asset_id  IS NOT NULL AND stage_id IS NULL)
  )
);
CREATE UNIQUE INDEX course_desk_content_owner_stage_idx
  ON course_desk_content (owner_id, stage_id) WHERE stage_id IS NOT NULL;

CREATE TABLE course_desk_item (
  id          TEXT PRIMARY KEY,
  owner_id    TEXT NOT NULL,
  course_id   TEXT NOT NULL REFERENCES course_desk_course(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL,
  group_label TEXT,
  title       TEXT NOT NULL,
  brief       TEXT,
  brief_hash  TEXT,
  kind        TEXT NOT NULL,          -- explain | lab
  content_id  TEXT REFERENCES course_desk_content(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT course_desk_item_kind_known CHECK (kind IN ('explain','lab'))
);
CREATE INDEX course_desk_item_course_idx ON course_desk_item (course_id, position);

CREATE TABLE course_desk_rec_job (
  id              TEXT PRIMARY KEY,
  owner_id        TEXT NOT NULL,
  item_id         TEXT NOT NULL REFERENCES course_desk_item(id) ON DELETE CASCADE,
  take            INTEGER NOT NULL DEFAULT 1,
  vm_ref          TEXT,
  snapshot        TEXT,
  script_ref      TEXT,
  phase           TEXT NOT NULL,      -- prepare|reset|capture|drive|verify|build|done|failed|needs_takeover
  video_asset_id  TEXT,
  log_asset_id    TEXT,
  marks_asset_id  TEXT,
  sheet_asset_id  TEXT,
  verify          JSONB,
  error           TEXT,
  started_at      TIMESTAMPTZ,
  ended_at        TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT course_desk_rec_job_phase_known CHECK (phase IN
    ('prepare','reset','capture','drive','verify','build','done','failed','needs_takeover'))
);
CREATE UNIQUE INDEX course_desk_rec_job_item_take_idx ON course_desk_rec_job (item_id, take);
```

所有表按 `owner_id` 作用域；跨 owner 的引用不存在（`content_id` 与 `item` 同 owner 由 store 保证）。

---

## 2. 状态推导（纯函数，可单测）

优先级从高到低（`lib/course-desk/status.ts`）：

| 序 | 状态 | 判据 |
|---|---|---|
| 1 | `needs_takeover` | 该条目 take 最大的 `rec_job.phase = 'needs_takeover'` |
| 2 | `failed` | 最大 take 的 `rec_job.phase = 'failed'`（M0 无 run，run 失败在 M1 并入） |
| 3 | `producing` | 最大 take 的 phase ∈ {prepare,reset,capture,drive,verify,build} |
| 4 | `stale` | `content_id` 非空且 `brief_hash ≠ sha256(brief)` |
| 5 | `ready` | `content_id` 非空 |
| 6 | `planned` | 其余 |

课程进度 = `ready / total`（`total = 条目数`）；异常数 = `needs_takeover + failed + stale`。

## 3. API 契约

所有 handler：`runtime='nodejs'`、`isServerPersistenceConfigured()` 闸门（无 DATABASE_URL 一律 404）、
`withRequestOwner`、写操作先 `fenceOwnerWrite`。响应 `ownerJson` / `ownerApiError`。

| 方法 · 路径 | 请求 | 响应 |
|---|---|---|
| `GET /api/courses` | — | `{ courses: CourseSummary[] }` |
| `POST /api/courses` | `{ title, goal? }` | 201 `{ course }` |
| `GET /api/courses/[id]` | — | `{ course, items: ItemView[] }` |
| `PATCH /api/courses/[id]` | `{ title?, goal? }` | `{ course }` |
| `DELETE /api/courses/[id]` | — | `{ ok: true }` |
| `POST /api/courses/[id]/items` | `{ items: NewItem[] }` | 201 `{ items: ItemView[] }` |
| `POST /api/courses/[id]/items/reorder` | `{ itemIds: string[] }` | `{ items }` |
| `PATCH /api/courses/[id]/items/[itemId]` | `{ title?, brief?, groupLabel?, kind? }` | `{ item }` |
| `DELETE /api/courses/[id]/items/[itemId]` | — | `{ ok: true }` |

`NewItem = { title, kind: 'explain'|'lab', brief?, groupLabel?, stageId?, durationSeconds? }`；
带 `stageId` 时 store 先按 `(owner_id, stage_id)` upsert `course_desk_content`（kind=classroom），
并把 `content_id` 写进条目；`brief_hash` = 挂内容那一刻 `brief` 的指纹（`brief` 为空则 NULL，表示"还没要求"）。
**改 `brief` 不重算 `brief_hash`**：旧指纹留在行上，状态推导才能把"需求变了、内容没跟上"判成 `stale`；
重算会把这个信号抹掉（步骤 3 首轮实测踩到过）。未来产出完成时由产出链路写回新指纹。

错误码沿用上游风格：`INVALID_REQUEST` / `MISSING_REQUIRED_FIELD` / `NOT_FOUND` / `OWNER_BUSY`。

## 4. 页面

- `/courses`：继续上次（最近 `updated_at` 的课）+ 课程卡片网格（标题、目标摘要、`ready/total` 进度条、
  异常数、最近编辑）+ 新建课程。
- `/courses/[id]`：标题与目标可直接在页头编辑（失焦或回车保存，有改动才出现保存按钮）、
  进度卡（就绪/进度/待处理/预计时长）、条目表（序号、标题、kind、状态徽章、时长、上移/下移、
  编辑、打开 classroom、移除）、添加条目对话框（内容库多选或空白条目）、
  「确认并排产」按钮置灰并标注"排产在 M1 接入"；页头另有「删除课程」。
- 状态徽章文案与颜色：`planned` 灰、`producing` 蓝、`ready` 绿、`stale` 琥珀、`failed` 红、
  `needs_takeover` 橙。

## 5. 步骤与提交

| 步 | 内容 | 提交信息 |
|---|---|---|
| 1 | 本文档 | `docs(course-desk): add M0 implementation plan` |
| 2 | 迁移 + 持久层 + `lib/course-desk/{types,status,validation}.ts` + 单测 | `feat(course-desk): add course/content/item/rec_job schema and derived status` |
| 3 | `lib/server/course-desk/store.ts` + 5 个 route 文件（9 个 handler） | `feat(course-desk): add owner-scoped course API` |
| 4 | 两个页面 + 组件 | `feat(course-desk): add /courses list and detail UI` |
| 5 | 验收记录（本文档追加 §6）+ 修缺 | `test(course-desk): verify M0 acceptance on real course` |

## 6. 验收记录（2026-11-25，真实 dev server + 浏览器）

前置：dev 库没有用户真实课件（`stage_meta` 里只有 e2e 夹具和小号测试），所以验收用的两条
内容经 `POST /api/stages` 当场新建，课程建在一次性匿名 owner 的分区里，不写任何已有分区。

API（curl + Python 断言，走真实 HTTP）：

1. `POST /api/courses` → 201，`course-ZOk4CDk9GgMk`；
2. 挂 3 条：2 条带 `stageId`（content 指针）、1 条空白 → 状态 `[ready, ready, planned]`；
3. `GET /api/courses/[id]` → `stats = {total:3, ready:2, attention:0, totalDurationSeconds:180, percent:67}`；
4. `PATCH .../items/[id]` 改 `brief` → 该条目 `ready → stale`（`brief_hash` 不重算的语义）；
5. `POST .../items/reorder` 反转 → 返回顺序与请求一致；列表 `attention=1`；
6. 挂别人 `stage` → `400 INVALID_REQUEST`「stage 不存在或不属于当前用户」；建课缺 `title` → `INVALID_REQUEST`。

浏览器（Playwright + 系统 Chrome，1280×900，真实数据）：

1. `/courses` 200：继续上次卡 + 课程卡显示 `2/3 就绪 · 67%`；
2. `/courses/[id]` 200：条目 3 条、2 个「已就绪」徽章、进度 67%；
3. 「添加条目」对话框列出内容库里的两条 stage；
4. 页头改课程目标并失焦 → PATCH 落库，刷新后仍在；
5. 第 1 条「下移」→ 顺序变为 `验证站点, 安装 IIS, 排错练习`；
6. 编辑第 1 条 brief 保存 → 徽章变「待更新」，进度 1/3；
7. 控制台 0 错误。

静态检查：`tsc --noEmit` 0 错误；`eslint components/course-desk app/courses lib/course-desk lib/server/course-desk app/api/courses` 0 问题；
`vitest run tests/lib/course-desk` 22 例通过。仓库级 `eslint` 仍有 35 个既有错误（来自其他目录，与本次无关；
`pnpm lint` 另因只读锁文件在本环境无法启动，直接用 `node_modules/.bin/eslint` 跑）。

截图（未入库）：`.tmp/shots/{courses,course-detail-edited,add-items}.png`。

## 7. 执行记录

| 日期 | 步骤 | 结果 |
|---|---|---|
| 2026-11-25 | 2 | `lib/persistence/course-desk.ts`（4 表 + 迁移）、`lib/course-desk/{types,status,validation}.ts` 与两个单测落地（22 例通过）；`COURSE_DESK_MIGRATIONS` 已注册进 `APP_SCHEMA_STORES`；`tsc --noEmit`、eslint、prettier 均通过。按实现去掉 PATCH 条目的 `position`（排序只走 `/items/reorder`）。 |
| 2026-11-25 | 3 | `lib/server/course-desk/{store,http}.ts` 与 5 个 route 文件落地（9 个 handler），`tsc --noEmit` 零错误；真实 dev server 跑通建课→挂 3 条（2 条带 stage）→列表/详情 `stats` 与状态推导一致。首轮实测发现并修正 `updateCourseItem` 重算 `brief_hash` 导致 PATCH `brief` 后仍是 `ready` 的问题；改后 stale 断言通过。 |
| 2026-11-25 | 4 | `app/courses/page.tsx`、`app/courses/[id]/page.tsx` 与 `components/course-desk/{client,courses-index,course-workspace}.tsx` 落地；`/courses` 与 `/courses/[id]` 在真实 dev server 返回 200，Playwright 走完列表→详情→添加条目对话框，0 控制台错误。演示的 `stage` 条目由验收脚本经 `POST /api/stages` 新建（dev 库里没有用户真实课件）。 |
| 2026-11-25 | 5 | 验收按 §6 全部通过：API 6 项断言、浏览器 7 项检查、`tsc` 0 错误、22 例单测通过。验收用的 stage 由脚本新建（dev 库无用户真实课件），课程落在一次性匿名 owner 分区。 |
