# GLM 读图审计全量执行报告

- 时间：2026-11-29 00:45 – 04:30（审计）、01:00 – 04:30（修复与重出）
- 对象：4 门网管课程（Windows / Linux / 网络构建 Cisco / 网络排错 华为）全部 **61 份 PPTX / 576 页**
- 工具：`glm_read_image` 插件（`dsh-glm-free-image-read` v1.1.0）audit 模式 + `deck-doctor` 确定性几何扫描交叉验证

## 一、GLM 审计本身的结果

| 指标 | 数值 |
|---|---|
| 请求页数 | 576 |
| 成功页数 | 576（失败 0） |
| 每页 probe | occlusion / clip / overlap |
| 报告缺陷数 | 68（blocker 2 / major 22 / minor 44） |
| 有缺陷的页 | 38 页 |
| 过滤 blocker+major 后 | 13 页 |
| 平均单页耗时 | 37.8 s（最大 62.8 s） |
| 并发下吞吐 | 10.6 页/分 |

## 二、关键结论：GLM 的视觉判断不能作为判据

逐张核对 13 个「blocker+major」标记页后，**全部是误报**：

- 被判为「遮挡文字」的东西是**代码块的窗口装饰圆点**（红黄绿三个小圆）、**2–3px 的标题分隔线**、**卡片底板**；
- 用真实几何交叉验证（`geom_scan.py`：后置 `code|shape` 元素对 `text` 元素覆盖 >30%，且排除细线）后，11 个标记页里只有 1 页存在真实覆盖。

同时，GLM **漏报**了大量真实问题（下面第三节的 124 条里，GLM 一条都没报）。

因此最终流程改为：**GLM 用来「看一眼」当线索，`deck-doctor` 的 DOM 实测才是修复判据。**

### 提问方式的敏感性（本轮最实用的发现）

同一张有明显缺陷的页，换问法结果完全不同：

| 问法 | 坏页（5 个大箭头压卡片） | 干净页 |
|---|---|---|
| 「有没有遮挡 / 是否被盖住」 | 没有 | 没有 |
| 「深色图形覆盖卡片多少比例 / 箭头比卡片更宽还是更窄」 | 约 70% | 没有 |
| 「逐个检查每个文字块的层叠关系」 | 全部完整可见 | 全部完整可见 |
| Markdown 表格 / 空 JSON 模板 / 清单式 yes-no | 失败 | 失败 |

**结论：probe 必须用几何与比例措辞，禁止是非问句。** 这是 v1.1.0 `probes.js` 的设计依据。

## 三、确定性扫描发现的真实缺陷与修复

`node scripts/gs2026/deck-doctor/scan.mjs`（61 decks / 570 scenes）：

| kind | 修复前 | 修复后 |
|---|---|---|
| `code-clip-y`（代码块底部被切） | 45 | 2 |
| `text-spill-box`（文字溢出文本框） | 73 | 0 |
| `text-spill-card`（文字溢出卡片） | 3 | 2（误报） |
| `out-of-page`（元素越出画布） | 3 | 0 |
| `loose-box`（盒子比文字大） | 1194 | 1195（**不修**，属正常留白） |

**actionable 从 124 条降到 4 条**，其中 2 条经核图判定为测量串号造成的误报。

### 修复手段（全部通过 `PUT /api/stages/<id>` 落库）

1. `deck-doctor/fix.mjs` 两轮：`grow-height` / `grow-code` / `shrink-font` / `shrink-code-font` / `grow-card` / `clamp-geom`，共 124 + 37 处。
2. `fix-labels.mjs`（自写）：修 **9 处「标签文字被代码框顶边压住」**。根因是标签 text 盒子高 30–49px 而墨水只有 15–20px，code 的 `top` 与标签几乎重合。做法：把标签 `height` 收紧到 `inkHeight+8`，再把 code 的 `top` 推到底部安全线以内。
   - `M2 1.1 p5`「验证命令：」原本完全不可见
   - `M2 2.1 p6`「代码示例：usermod 组合参数」ratio 0.51
   - `M2 3.1 p5`「步骤二：重载系统配置」ratio 1.0，整段被吃掉
   - `M4 2.2 p9` 三处「命令:」完全被遮
   - `M4 5.1 p9` 三处「验证/修复/配置命令：」下半截被压
3. `fix-clip2.mjs` / `fix-clip5.mjs`：4 处矮代码块 `fittedFontSize` 触底导致的裁切，按 `clientH/scrollH` 比例下调存储字号（14→13、14→12→11、18→16、20→17→15→15）。
4. `fix-entities.mjs`：**1 处内容级缺陷** —— `M4 1.1 p3` 的代码行被存成 HTML 实体 `&lt;AR1&gt; system-view`，页面上直接渲染成 `&lt;AR1&gt;`。全库扫描仅此一处，已反转义。

## 四、PPTX 与成片重出

- `node scripts/gs2026/pack/export-slides.mjs --force` 跑了三轮，最终 `done: 61 decks, missing 0`；
- 61 份 PPTX 已按 `(module, unit)` 覆盖到 `/data1/012工作/2611-网管课程内容/<模块>/<章>/01-教学资源包/课件/`，`copied 61 missing 0`；
- 视频：先 `POST /api/courses/<id>/exports` 带 `{force:true, itemIds:[…]}` 入队，再由常开课程页的 `useCourseExportWorker` 认领。渲染服务单身份并发上限 4，实测按「同时 3 条」推进最稳。

### 出片踩坑（已解决，供后续复用）

1. **同一课程多页并排会撞渲染并发上限**：两个课程页 × 每页 2 条 = 4 条，正好顶到 `RENDER_MAX_JOBS_PER_USER=1` 的语义边界，大量 `Render service rejected the request: A render is already in progress (limit 4).` → 改为**一个常开页面 + 全局同时 3 条**。
2. **页面必须常开**：worker 只在页面里有 `queued/building/uploading/rendering` 任务时才轮询认领；脚本崩溃留下 `rendering` 僵尸任务会让后续全部卡住。
3. **僵尸任务回收**：任务 `updatedAt` 超过 12 分钟仍是 active，用 `PATCH /api/courses/<id>/exports/<jobId>` body `{action:'cancel'}` 清理后重新入队。

## 五、遗留与建议

- `loose-box` 1194 处**有意不修**：盒子比墨水高 >24px 属正常留白，改动会破坏排版。
- `text-spill-card` 2 条为测量串号误报（同场景两块底板被串），不动。
- GLM 的 `decoration` probe 噪声过高，已从默认集移除。
- 建议后续把「标签紧贴代码框」的几何规则写进生成模板：`label.height` 取墨水高，`code.top = label.top + label.height + 6`，从生成侧杜绝复发。

## 六、收尾：标签与代码框的间距回归

第一轮 `fix-labels.mjs` 把标签盒高收到墨水高后，标签下沿与代码框上沿又贴到了一起（`M4 5.1 p9` 的「验证命令：」下沿仍被代码窗口的圆点条切掉半个字）。补了一轮 `.tmp/glm-audit/fix-labels2.mjs`：

- 规则：`code.top = label.top + label.height + 8`，并把 code 高度夹到画布底部安全线内（`CANVAS_H - 18`，下限 44）。
- 结果：`stages=5 changes=9`（`M2 1.1 p5`、`M2 2.1 p6`、`M2 3.1 p5`、`M4 2.2 p9` 三处、`M4 5.1 p9` 三处）。
- 在线课堂与实际导出 PPTX 双重复检：标签完整可读，代码块首行不再被窗口装饰条压住。
- 受影响的 5 条讲解视频重出并回灌交付目录，最终 **61/61 条成片全部 succeeded**。
