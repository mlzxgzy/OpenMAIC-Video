# 课程台（Course Desk）· 产品构思 v0.2

> 2026-11-25 · 基线 `f5dbb2e2a`（upstream v1.5.0-rc.1） · 状态：**M0 与 M1 已上线**（2026-11-25，课程台 + 生成排产）
>
> 输入：五轮问答（定位 / 对象模型 / 交付 / 质量 / 成片与规模）+ `/data1/01-AiWork/jev研究/` 的录屏研究结论（07 报告、13 实时录制、19 playbook、20 视觉、05 成本、06 架构）。
> 旧体系见 `docs/curriculum-redesign/`，本方案与它**并行**，不迁移、不修改；**3 个月后删除**（§11-6）。

---

## 0. 一页结论

**把「课程」做成一个薄壳：4 张表、2 个页面、1 次确认，包住 OpenMAIC 已有的生成与编辑能力；再把「AI 实操录屏」作为第二种课件接进同一条课程流水线。**

| | 旧 curriculum | 课程台 v1 |
|---|---|---|
| 表 | 29 张 `curriculum_*` | **4 张** |
| 迁移 | 18 个版本 | **1 个** |
| API | 89 个 `route.ts`（全仓 201 个） | **约 6 个文件 / 15 个 handler** |
| 实体链 | series → series_outline_node → task → unit → coverage → objective → evidence → question/lab | **course → item → content** |
| 流程 | 7 个设计阶段逐层签收 | **1 次（课程大纲）** |
| 状态 | 存表 + 多端同步 | **推导，不存** |
| 学员端 | 无 | 仍然不做 |

**四条被问答确认的判断**

1. **课程 = 有序引用 + 可选分组**；课件独立成库；课程里存引用，不存第二份真相。
2. **只卡大纲**：课程大纲确认一次，之后逐条生成/录制不再逐条打断。
3. **复用就是引用**：同一课件进多门课，改动前弹影响面（"影响 3 门课"），确认后全生效——不引入版本表。
4. **成片 = 播放列表 + 导出时拼接**：讲解与实操按 **7:3** 配比，实操配 TTS 旁白 + 字幕，2 台 VM 并行跑 2 条录制（§5.3、§8）。

**一条来自研究的硬判断**

> 实操录屏的「全自动」不是"无人看管跑完"，而是**"自动跑 + 每步可验证 + 失败才叫人"**。研究的红线原话是"不做无 VERIFY 的无人值守"：单步 95% 的成功率连乘 40 步只剩 12.9%。产品必须把「接管」做成一等公民并计数，而不是假装它不存在。

---

## 1. 复盘：旧体系为什么失败

六条症状（用户确认全中）合并成一条病根：

> **它同时建模了"课程计划"和"生成物"，再用一套 7 阶段流程和 29 张表去同步两者。**

`curriculum_course` 只是索引（`lib/persistence/curriculum.ts` 顶部注释自己写明），真正的内容在 `stage` 里，两边靠签收与迁移维持一致。一旦"同步"成为主体：

- 加一个字段要动 store / API / UI / 迁移四处 → **概念重、维护不动**；
- 每个阶段都要人工点一次 → **流程重**；
- 计划与生成物各有一份 → **脱节**；
- 驾驶舱要同时回答"设计到哪一步 / 内容到哪一步 / 视频到哪一步" → **一屏看不出该干什么**。

所以新方案的第一原则不是"做得更好"，而是**"不要有两个真相"**。

---

## 2. 四条设计铁律

| # | 铁律 | 落到哪里 |
|---|---|---|
| 1 | **少实体**：能推导的字段不进表 | 状态全部由 `content` / `run` / `rec_job` 推导（§4.3） |
| 2 | **单一真相源**：内容只有一份 | 课件就是 `stage` 或一个 mp4 资产；课程只存引用 |
| 3 | **一次确认**：人只在"大纲"上停 | 条目级 `outlineReview: 'auto'`（§5.1） |
| 4 | **一屏一问**：每个页面只回答一个问题 | `/courses` 答"做哪门"，`/courses/[id]` 答"还差什么" |

配套的词表（避免和上游的 "My courses" 撞词）：

| 词 | 指什么 | 对应实现 |
|---|---|---|
| **课程** course | 一个有序的课件列表 | 新表 `course` |
| **课件** content | 一个可学/可放的成品：一节讲解课，或一段实操录屏 | `stage` 或 `asset`，外面包一层 `content` 元数据 |
| **条目** item | "这门课的第 3 条，用哪个课件，要求是什么" | 新表 `course_item` |
| **录制任务** rec job | 一次 VM 录屏执行（可重录，take N） | 新表 `rec_job` |
| 素材 material | 上传的 PDF/图片/文档（上游已有） | `materials`（不改） |

---

## 3. 为什么这次有底气

### 3.1 上游已经有三个可以直接用的接缝

| 能力 | 现成实现 | 我们怎么用 |
|---|---|---|
| 课件生成（带大纲闸） | `POST /api/generation-runs`，body `{requirement, materialIds?, outlineReview?}`；状态 `preparing → outlining → awaiting_outline_confirmation → generating → completed`（`app/api/generation-runs/route.ts`、`lib/server/generation/run/types.ts`） | 每个条目起一个 run，`outlineReview: 'auto'`；`run.stageId` 回填条目 |
| 内容库 | `GET/POST /api/stages` 就是"我拥有的全部课件"；`/api/folders` 是它的文件夹（`app/api/stages/route.ts`） | `content.stage_id` 指向它；不再造第二套课件表 |
| 课件编辑器 | `/classroom/[id]`（`app/classroom/[id]/page.tsx` → `ClassroomSurface`） | 条目"打开"直接跳这里；**不自建编辑器** |
| 视频导出 | `app/api/export-video/*`、`lib/video-export/` | 讲解课件的成片由它出；课程级拼接复用它 |

**这意味着 v1 不需要写：生成引擎、编辑器、播放器、资产存储、导出器。** 只写"课程结构 + 一次确认 + 影响提示 + 录屏作业"。

### 3.2 实操录屏已经不是设想，是跑通过的流水线

来源：`/data1/01-AiWork/jev研究/research/19-recording-playbook.md`、`20-vision-autodrive.md`。

| 事实 | 数字 | 出处 |
|---|---|---|
| Windows 全自动（UIA 驱动） | 26 步装完 IIS，墙钟约 6 min，**0 模型调用、0 人工点击** | `19` §3、§6 |
| 视觉主导（Qwen3-VL-2B 本地） | 21 步 / 15 次点击全由模型给坐标，8.3 min，0 云调用 | `20` §2 |
| 录屏采集 | 宿主 QMP 逐帧，4 fps，单帧 p50 5.7 ms，**不占 guest CPU** | `19` §3 |
| 成片渲染 | 53.9 s 片 / 1618 帧 / 约 31 s（纯 CPU） | `19` §6 |
| 动效参数 | 光标 40 px、900 ms ease-out、涟漪 12→48 px/300 ms、空闲 10×、安装 6–12× | `17` §2.2 |
| 真值校验 | 三条独立证据（`InstallState` / 服务 / HTTP 200），不是"画面看起来对" | `19` §3 ④ |

**产线形态已经确定**：`reset → capture → drive → verify → build`（`prototype/pve/record_course.sh` 一键脚本）。产品层要做的不是重造它，而是**把脚本变成作业**：排队、重试、产物登记、状态可见。

### 3.3 但有一条必须写进产品边界

研究自己的结论（`07-final-report.md` §2.3、§4）：

- 7/7 只发生在**自建 Tk 应用**上，真实 Windows 安装器 / VMware 控制台**未验证**；
- 视觉路线只跑通一条 21 步直线流程，**没有异常分支**；
- 单步 95% 连乘 40 步 = 12.9%。

所以"全自动"在 v1 的准确含义是：**默认无人值守，但每一步都有断言，失败就停在原地等人接管，接管次数进看板**。验收门采用研究给的"单节课接管 ≤2 次"（`07` §3），而不是"零接管"。

---

## 4. 对象模型

### 4.1 四张表

```
course 1 ─── n course_item n ─── 1 content ──┬── stage_id  (kind=classroom)
   │                          │              └── asset_id  (kind=video)
   │                          └── 1 rec_job (kind=lab，每个 take 一行)
   └── material_ids (jsonb，引用上游 materials)
```

```sql
-- 1) 课程
course (
  id                   TEXT PRIMARY KEY,
  owner_id             TEXT NOT NULL,
  title                TEXT NOT NULL,
  goal                 TEXT,                 -- 一句话课程目标，喂给大纲
  material_ids         JSONB NOT NULL DEFAULT '[]',
  status               TEXT NOT NULL DEFAULT 'draft',  -- draft | planning | producing | ready
  outline_confirmed_at TIMESTAMPTZ,
  created_at, updated_at
)

-- 2) 课件（内容库）：一个 stage 或一个 mp4，只有这一个地方存元数据
content (
  id             TEXT PRIMARY KEY,
  owner_id       TEXT NOT NULL,
  kind           TEXT NOT NULL,              -- classroom | video
  title          TEXT NOT NULL,
  stage_id       TEXT,                       -- kind=classroom
  asset_id       TEXT,                       -- kind=video
  duration_ms    INTEGER,
  thumb_asset_id TEXT,
  tags           JSONB NOT NULL DEFAULT '[]',
  created_at, updated_at,
  CHECK ( (kind='classroom' AND stage_id IS NOT NULL AND asset_id IS NULL)
       OR (kind='video'     AND asset_id IS NOT NULL AND stage_id IS NULL) )
)

-- 3) 课程条目：这门课的第 N 条 + 生成/录制的意图
course_item (
  id           TEXT PRIMARY KEY,
  owner_id     TEXT NOT NULL,
  course_id    TEXT NOT NULL REFERENCES course(id) ON DELETE CASCADE,
  position     INTEGER NOT NULL,
  group_label  TEXT,                         -- 可选分组，不单独立表
  title        TEXT NOT NULL,                -- 课程里的名字（可与 content.title 不同）
  brief        TEXT,                         -- 一句话要求，生成/录制的输入
  brief_hash   TEXT,                         -- 最近一次产出时冻结 → 判断过期
  kind         TEXT NOT NULL,                -- explain | lab
  content_id   TEXT REFERENCES content(id) ON DELETE SET NULL,
  created_at, updated_at
)

-- 4) 录制任务：一次执行一行，重录就是 take+1
rec_job (
  id                TEXT PRIMARY KEY,
  owner_id          TEXT NOT NULL,
  item_id           TEXT NOT NULL REFERENCES course_item(id) ON DELETE CASCADE,
  take              INTEGER NOT NULL DEFAULT 1,
  vm_ref            TEXT,                    -- vmid
  snapshot          TEXT,                    -- 干净起点
  script_ref        TEXT,                    -- 步骤表（YAML/JSON）路径或版本
  phase             TEXT NOT NULL,           -- reset|capture|drive|verify|build|done|failed|needs_takeover
  video_asset_id    TEXT,
  log_asset_id      TEXT,                    -- demo_run.jsonl
  marks_asset_id    TEXT,                    -- _marks.json
  sheet_asset_id    TEXT,                    -- 点击联系表 png
  verify            JSONB,                   -- {installState, service, http} 真值
  error             TEXT,
  started_at, ended_at
)
```

### 4.2 为什么不是"又一个台账"

旧系统的 `curriculum_course` 是**索引**，指向 `stage`，于是"课程里的课时"和"实际内容"必须靠签收、覆盖率、设计指纹等一堆机制保持同步。

新模型里 `course_item` 不存内容，只存**意图**（`brief`）和**指针**（`content_id`）；`content` 不存幻灯片，只存元数据和指针。**任何一层都没有第二份内容副本**。所以不存在"需要同步的两份真相"，也就不需要同步机制。

### 4.3 状态是推导的，不是存的

| 展示状态 | 判据（实时计算） |
|---|---|
| `planned` | `content_id IS NULL`，且没有活跃 run / rec_job |
| `producing` | `run` 处于 `preparing/outlining/generating`，或 `rec_job.phase ∈ {reset,capture,drive,verify,build}` |
| `ready` | `content_id IS NOT NULL` |
| `stale` | `brief_hash IS DISTINCT FROM sha256(brief)`（需求变了，产出没跟上） |
| `failed` | 最近一次 run / rec_job 失败 |
| `needs_takeover` | `rec_job.phase = 'needs_takeover'` |

这条 derivation 是"少实体"的具体兑现：**没有 `state` 列，没有状态机表，没有迁移去修历史脏状态**。

### 4.4 复用与影响面

- 引用关系天然多对多（`course_item.content_id`），不需要版本表。
- 删除/重做前的弹窗由一条查询得到：`SELECT DISTINCT course_id FROM course_item WHERE content_id = $1`。
- 课程侧"冻结"不做；用户确认的语义是"我知道会影响这 3 门课，继续"。

---

## 5. 两条产线

### 5.1 讲解课件（explain）：生成

```
条目(有 brief) → POST /api/generation-runs { requirement: brief, materialIds, outlineReview:'auto' }
              → run 事件流 → run.stageId → content(kind=classroom, stage_id) → 回填 item.content_id
```

- **只有课程大纲需要人确认**（§6.1）。条目级一律 `auto`，因为"只卡大纲"是用户明确的选择。
- 素材用课程的 `material_ids`（可单条覆盖）。
- 失败重试走上游 `POST /api/generation-runs/[id]/retry`，产品层只做"把错误翻译成人话"。
- 产出就是上游 classroom，**编辑器不重做**：点条目 → `/classroom/[stageId]`。

### 5.2 实操课件（lab）：录制

研究把录制拆成**三段式**（`06-architecture.md` §0.1、§9.1），产品层直接沿用这个分工：

| 研究的三段 | 做什么 | 落到 `rec_job.phase` |
|---|---|---|
| ① 编译期（每课一次） | `course.yaml` + 人工示教一遍 → L0 模板（相对坐标、页面指纹、`teach/actions.jsonl`） | `prepare`（不录制；不合格不进队列） |
| ② 运行期 | `runner.py` 是唯一时钟源：L0 命中直接回放 → 未命中交 L1（Jev 选编号，≤16 候选，**永不接受坐标**）→ 低置信转 L2（LLM/VLM）→ 仍失败进人工接管点，**录制不停，timeline 打 marker** | `reset → capture → drive → verify` |
| ③ 后期 | `post.py`：timeline + 旁白文本 → `final.mp4` + SRT + 章节；字幕由脚本文本直出，**不用 ASR** | `build` |

| phase | 做什么 | 失败处理 |
|---|---|---|
| `prepare` | 校验 VM/快照/agent、示教产物、步骤表（无 `expect` 的步骤 lint 拒绝） | 环境或脚本不合格 → `failed`，不进队列 |
| `reset` | `qm rollback <vmid> <snapshot> && qm start`，等 agent | 环境不可用 → `failed`，显示"环境不可用"，不假装在跑 |
| `capture` | 宿主 QMP 连拍 4 fps 到 tmpfs（单帧 p50 5.7 ms，不占 guest CPU） | 抓帧中断 → 保留已抓帧，可从断点续 |
| `drive` | 按步骤表驱动；每步写 `actions.jsonl`；接管时打 marker 继续录 | 后置条件失败 → 记 `takeover`，**不静默跳过、不停录** |
| `verify` | 三条领域真值（InstallState / 服务 / HTTP 200） | 真值不过 → `failed`，即使画面"看起来成功" |
| `build` | 时钟对齐 + 加速 + 光标/涟漪/字幕 + 片尾复核卡 | 出片失败 → 只重跑 `build`，不重录 |

产物落 `out/runs/<run_id>/`：`actions.jsonl`（每次点击 `{ms,act,target,page,x,y,rect}`）、`timeline.jsonl`（章节与剪辑点）、`seg_%03d.mp4`（60 s 分片）、`edit_list.txt`、`final.mp4`、`report.md`、`_sheet.png`+`_marks.json`（点击前后联系表）。`rec_job` 只存资产 id 与 `verify` JSON。

关键约束（全部来自研究，写进实现）：

- **录制 4 fps、出片 30 fps**：光标轨迹是后期合成的，不在 guest 里移真鼠标（会污染 UIA 命中、产生双光标）。
- **时钟对齐不能用日志时间**：用画面真变化帧 −120 ms；无变化步骤用观测 −1.5 s 兜底（`19` §12.1、`20` §7）。
- **每一步都要后置条件**：像素差分不足以判定成功（灰按钮与亮按钮差分都是 0）。
- **重录是常态**：`take N`，产物按 take 存，UI 展示"第 3 次录制"。

### 5.3 成片：库里是播放列表，导出时才拼

用户要的是"长片，与讲解拼接"。若在库里就存一条 20 分钟合成片，改一条就要重拼整条，且中间无法局部替换。

**定稿**：课程在库里是**有序播放列表**（m00187 拍板）；"导出长片"是一次渲染任务，按条目拼接 `content` 的成片（讲解导出 + 录屏），插章节卡与转场。这样：

- 改一条 → 只重出那一条 → 再拼一次（几分钟 CPU），不是重录；
- 学员端将来要"逐条看"或"一次看完"，同一份数据都支持。

### 5.4 质检门：废片模式即验收项

研究列了 12 类废片模式，产品层不新增检查，只把它们变成 `rec_job` 的 `audit` 子对象与 `report.md` 的固定栏：

| 检查 | 判据 | 不过的后果 |
|---|---|---|
| 每步后置条件 | 页标题 / enabled / 领域状态 | 记为接管，不静默 |
| 差分假阳性 | 页内容区差分 + UIA 结构 + 领域后置 | "每步 ok 却没装上" |
| 模态清点 | 每步前置检测模态 | 后续 8 步错状态 |
| VERIFY 时机 | ≥3 s，异常页 6 s | 过早判定 |
| 点击联系表 | 每次点击 −0.45/+0.10/+0.60 s 三帧同页 | 光标错位、点灰按钮 |
| 完成时刻 | 量进度条像素 | 靠"下一步出现"倒推会晚 155 s |
| OCR 置信 | 树空且 conf<55 禁点 | 乱码候选错点 |
| 回滚不停录 | timeline marker 剪掉 | 片里时光倒流 |

**为什么质检是一等公民**：研究估算整课无人值守通过率只有 **3.95%**（`05` §6.4），成本模型按 **14 次接管/课** 摊销（S5）。所以界面上"待接管 2 次"不是故障，是正常工作量；验收门"单节课接管 ≤2 次"是目标，不是现状。

---

## 6. 界面

只有**两个页面**。第三个"页面"交给上游 classroom。

### 6.1 `/courses` — 回答"现在做哪门课"

```
┌ 课程台                                    [+ 新建课程] ┐
│ 继续上次：网络构建与配置 · 第 12/24 条 · 3 小时前        │
├──────────────────────────────────────────────────────┤
│ ┌────────────────┐ ┌────────────────┐ ┌────────────┐ │
│ │ 网络构建与配置   │ │ Windows 桌面管理 │ │ Linux 系统  │ │
│ │ ▓▓▓▓▓▓░░░ 12/24 │ │ ▓▓░░░░░░░  3/18 │ │ 草稿 0/16   │ │
│ │ 2 条待重录       │ │ 1 条失败        │ │            │ │
│ │ 上次：3 小时前   │ │ 上次：昨天      │ │ 上次：—     │ │
│ └────────────────┘ └────────────────┘ └────────────┘ │
└──────────────────────────────────────────────────────┘
```

- 卡片：标题、`x/y 完成`、异常数（失败/待接管/过期）、最近编辑、总时长。
- 顶部一条"继续上次"（用户明确要的）。
- 3–5 门课，**不做搜索、不做文件夹**。

### 6.2 `/courses/[id]` — 回答"这门课还差什么"

```
┌ ← 网络构建与配置         24 条 · 预计 6 小时 20 分   [AI 补全大纲] [确认并排产] ┐
│ 目标：能独立完成中小企业网络搭建与排错                            （草稿，未确认）│
├───────────────────────────────────────────────────────────────┤
│ 第一章 网络基础                                                    （分组）   │
│  1  网络模型与分层       讲解  ▶ 已就绪  12:30   [打开] [重做]              │
│  2  交换机初始化         实操  ● 录制中  第2次   [查看]                     │
│  3  VLAN 划分           讲解  ◐ 生成中          [查看]                     │
│  4  静态路由            实操  ○ 待排产   —      [排产]                     │
│ 第二章 ...                                                                  │
├───────────────────────────────────────────────────────────────┤
│ [+ 添加条目]  [从内容库挑选]                                                │
└───────────────────────────────────────────────────────────────┘
```

- 行内状态就是 §4.3 的推导结果；`stale` 显示"需求已改，待重做"。
- 拖拽排序；分组标题可编辑（就是 `group_label`）。
- 点击条目 → 右侧抽屉：预览（视频/课件缩略）、真值、操作（打开 / 重做 / 重录 / 换内容）。
- **"确认并排产"**是唯一的人工闸：确认后按 `kind` 分别投 run 与 rec_job。

### 6.3 两个对话框

1. **影响提示**：改/删一个被引用的课件时，列出影响到的课程与条目，确认才生效（§4.4）。
2. **重做/重录**：显示上一次失败原因与真值差异（"上次 InstallState=Available，期望 Installed"），并给"只重跑 build（不重录）"的选项。

---

## 7. 接口

| 方法 · 路径 | 作用 |
|---|---|
| `GET /api/courses` · `POST /api/courses` | 列表（带推导进度）/ 新建 |
| `GET/PATCH/DELETE /api/courses/[id]` | 课程详情 / 改名改目标 / 删除（内容保留在库） |
| `POST /api/courses/[id]/outline` | AI 起草大纲（用 `openmaic.yml` 的 `llm` slot） |
| `POST /api/courses/[id]/plan` | 确认大纲并排产（唯一一次人工闸） |
| `POST /api/courses/[id]/items` | 加条目 / 从内容库挂载 / 批量重排 |
| `PATCH/DELETE /api/courses/[id]/items/[itemId]` | 改 brief、改名、改分组、删 |
| `POST /api/courses/[id]/items/[itemId]/redo` | 重做（explain 重起 run / lab 新 take） |
| `GET /api/content` · `GET /api/content/[id]/usage` | 内容库列表 / 影响面 |
| `GET /api/rec-jobs?active=1` · `POST /api/rec-jobs/[id]/cancel` | 正在跑的录制 / 取消 |

约束：所有 handler 走 `withRequestOwner`（与 `/api/stages` 同一套 owner 作用域，`lib/server/identity/with-owner.ts`）；不自建鉴权。

---

## 8. 成本与时延（实测）

| 环节 | 实测 | 出处 |
|---|---|---|
| 讲解课件生成 | 分钟级；模型成本取决于 `openmaic.yml` 的 slot，单课可忽略 | 上游行为 |
| 26 步 UIA 录制 | 墙钟 ~6 min，模型成本 **¥0** | `19` §6 |
| 21 步视觉录制 | 8.3 min（本地 2B，13–14 s/步），**¥0** | `20` §2 |
| 成片渲染 | 53.9 s 片 / 约 31 s CPU | `19` §6 |
| 一条 30 min 课的机器时间 | 35–55 min（63 次决策 ×1.5 s + 等待段 25–40 min） | `06` §7.5 |
| 一条 30 min 课的人工 | 1.0–1.5 h（含预计 14 次接管） | `06` §7.5 |
| 整课无人值守通过率 | 3.95%（所以必须有人工接管位） | `05` §6.4 |
| 单课（30 min 口径）变动成本 | S2 人工录 + AI 后期 ¥379（2.5 h 人工）；S5 自动 ¥332 | `07` §2.5 |
| 20 门摊销后单课 | S2 ¥409 / S5 ¥752 | `07` §2.5 |

**结论要诚实**：

- 你现在的规模（3–5 门、30–150 条）**摊不回**自动化的一次性投入（研究估算 4–8 周 / 160–320 h，回本门数 170–950 门）；
- 但**这笔投入已经沉没了**——流水线已经跑通，产品层要加的只是队列与产物登记；
- 所以新层的价值不是"首条省钱"，而是 **①改一条能重录 ②零人工点击的一致性 ③真值可验收**。这三条恰好是 79 条/年产能的瓶颈。

---

## 9. 里程碑

| 期 | 内容 | 验收门 |
|---|---|---|
| **M0 影子层**（已完成，2026-11-25） | 4 张表 + 课程 CRUD + 两个页面 + 手工挂现有 `stage` | 用现有内容建出 1 门真实课，进度条与库里一致；不写任何 AI。落地记录见 [01-m0-plan.md](./01-m0-plan.md) §6 |
| **M1 生成**（已完成，2026-11-25） | AI 大纲 + 确认闸 + explain 排产 + `stageId` 回填 + 过期检测 | 从"主题 + 材料"到 10 条讲解课件全自动，全程只点 **1 次**确认。10 条真实课件 77 分钟跑完（并发 2）；本轮因 TTS 欠费为无旁白模式，落地记录见 [02-m1-plan.md](./02-m1-plan.md) §11 |
| **M2 录屏**（5 天） | `content(video)` + `rec_job` + worker 包 `record_course.sh` + 真值面板 + 质检门 + 重录；2 台 VM 并行 2 | 一条 lab 从排产到成片（含 TTS 旁白与字幕）；真值三条全绿；联系表抽检通过；失败一次后能只重跑 build |
| **M3 成片**（5 天） | 导出拼接 + 章节卡 + 影响提示 + 7:3 配比 | 一门课导出 1 条 20 分钟长片（讲解 7 : 实操 3）；改 1 条后只重拼不重录 |

顺序不能换：M0 先让"一屏看清"用真数据成立，否则后面全是空中楼阁。

---

## 10. 非目标（v1 明确不做）

学员端 / 班级 / 选课 / 学习进度 · 支付与售卖 · 多人协作与权限 · 版本历史与回滚 · 知识图谱 / 覆盖率 / 评分规则 · 章-节-目层级 · 逐条签收 · 旧 curriculum 数据迁移 · 4K 录制 · 实时预览操作过程 · 自建编辑器 / 播放器 / 导出器。

---

## 11. 红线与风险

| # | 风险 | 对策 |
|---|---|---|
| 1 | **全自动被误当成无人值守** | 每步断言 + 领域真值 + `needs_takeover` + 接管率看板；目标"单节课接管 ≤2 次"（研究基线 14 次，先如实展示再谈降低） |
| 2 | **上游升级冲突** | 只读上游接口（stages / generation-runs / classroom / export），不改上游文件；fork 的 merge 流程不动 |
| 3 | **录屏环境不可用** | `rec_job` 第一步就 ping agent；不可用直接失败并显示，不排队空转 |
| 4 | **4 fps 不够流畅** | 成片 30 fps 靠后期合成；若将来要真实鼠标轨迹，才切 VNC 25 fps（未采用） |
| 5 | **许可证** | jevling v0.1 是 CC-BY-NC（禁商用），v1 才 Apache-2.0；视觉路线用 Qwen3-VL。**商用前必须确认手上版本**（`07` §4.7） |
| 6 | **旧代码拖累** | 新层新表新路由，旧层零改动；**3 个月后删除**旧 curriculum UI 与 89 个 route（m00187 拍板） |

---

## 12. 决策记录（2026-11-25 拍板）

| # | 问题 | 决定 | 影响 |
|---|---|---|---|
| 1 | 成片形态 | **播放列表 + 导出时拼接** | 改一条只重拼，不重录；导出是渲染任务 |
| 2 | 时长配比 | **7 : 3（讲解为主）** | "预计时长"按成品分钟计；排产按 7:3 分配两条产线 |
| 3 | VM 池 | **2–3 台，并行 2** | `rec_job` 并发上限 2；第 3 条排队 |
| 4 | 实操旁白 | **字幕 + TTS 旁白**（`openmaic.yml` 的 `tts` slot） | 后期多一步 TTS；字幕文本由示教脚本直出 |
| 5 | 旧 curriculum | **3 个月后删除** | 并行期只加不改；到点删 UI 与 89 个 route |

**仍未定（不阻塞开工）**：M2 具体用哪 2 台 VM；示教由用户本人做，还是先自动生成步骤表跑一遍再修。
