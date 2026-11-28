# GLM 读图插件（glm_read_image）问题与改进清单

测试时间：2026-11-28 23:44–23:48
测试对象：`glm_read_image`（免费模型 glm-4v-flash / glm-4.6v-flash）
测试样本：华为 M4 课件重生成前后的 4.1 p3、5.1 p3 页面（800×451 PNG，另有 2× 放大版）

## 一、实测现象（证据）

| # | 输入 | 实际结果 | 期望 |
|---|---|---|---|
| 1 | 相对路径 `docs/gs2026/assets/deck-v3/00-改前-4.1-p3-巨大箭头.png` | `识图失败 NOT_FOUND：找不到图片文件` | 按会话工作目录解析相对路径 |
| 2 | 旧版 4.1 p3：5 个深灰大箭头压在彩色卡片上，文字被遮 | 「没有大块图形盖住文字或卡片」，评分 **9/10** | 报出遮挡、给位置 |
| 3 | 新版 4.1 p3：细线箭头、卡片完整 | 评分 **7/10**，扣分为「颜色对比度低」 | 干净页不应低于脏页 |
| 4 | 旧版 5.1 p3：底部文字/代码被裁 | 「没有文字或代码块被裁掉，也没有重叠」 | 报出底部裁切 |
| 5 | 同一张坏图，问题改为「有没有深灰色大箭头压在上面？」 | 「是的，大约覆盖 3/4」 | 提示词含答案不应改变判断（去偏） |
| 6 | 多次指定 `glm-4.6v-flash` | 仅 1 次成功（16.4s），其余均 `BUSY` → 自动降级 4v-flash | 显式重试/降级标记，或 `require_model` 拒绝降级 |
| 7 | 800×451 原图 | 细节丢失、漏检明显缺陷；放大到 1600×902 后才略有改善 | 内置放大/裁切/分块预处理 |
| 8 | 返回内容 | 只有正文「模型 glm-4v-flash，49 KB，4.4 秒」 | 机器可读的 model/latency/bytes/fallback 字段 |

结论：当前版本可用于「这页讲什么」「文字大意」这类粗描述，**不能作为版式质检/验收判据**。

## 二、改进项（按优先级）

### P0 —— 不修就无法做自动审计

1. **结构化输出（JSON）**
   - 入参增加 `response_format: "json"`；返回：
     ```json
     {"model_used":"glm-4.6v-flash","degraded":false,"latency_ms":1200,
      "score":null,
      "defects":[{"type":"occlusion|overflow|clip|overlap|arrow|empty|contrast",
                  "element":"卡片2 文字", "bbox":[0.16,0.32,0.22,0.12],
                  "severity":"blocker|major|minor", "evidence":"深灰箭头覆盖卡片中部"}],
      "uncertainty":["左下角字号过小，无法确认"]}
     ```
   - `bbox` 用 0–1 归一化坐标，便于回标到课堂 DOM/PPTX 元素。
2. **一次调用支持多图**（before/after、同页不同版本、连续页）
   - 今天单图分别打分出现倒挂（坏图 9 分、好图 7 分），多图对比可显著降低噪声。
3. **中立审计模板 + 去偏**
   - 提供 `mode:"audit"`，内置提示：先列元素清单→逐项判定→给证据；明确要求「不得因为用户提示中含结论而改变判断」。
   - 支持 `counter_check: true`：第二轮问「假设上一轮判断有误，请找反证」，两次不一致时标 `unstable:true`。
4. **模型降级/重试语义**
   - 4.6 BUSY 时先指数退避 2–3 次（2s/5s/10s）再降级；
   - 返回 `degraded:true` 与 `fallback_reason`；
   - 增加 `require_model:true`：指定模型不可用直接报错，不静默降级。
5. **相对路径解析**
   - 与其它文件工具一致：相对会话工作目录解析；报错里给出尝试过的绝对路径。
6. **错误码化**
   - `NOT_FOUND / NO_KEY / BUSY / TIMEOUT / UNSUPPORTED_FORMAT / TOO_LARGE / SSRF_BLOCKED`，附 `message`；不要把错误写成中文长句。
7. **可复现性**
   - 支持 `temperature:0`、`seed`；返回实际发送的图片尺寸/字节数（现在只写「49 KB」）。

### P1 —— 批量审计的效率与可用性

8. **批量模式**：`images:[...]` + `concurrency:2–4` + 单图超时/重试 + 进度；61 份 PPT×11 页=671 图，串行不可行。
9. **直接读 PPTX/PDF 页**：`path:"x.pptx", page:7` 或明确只接受图片并在文档里给转换建议；现在需要外部 `soffice`+`pdftoppm`。
10. **预处理参数**：`scale`（默认 ≥1.5×）、`crop`、`tile:"2x2"`、`max_side`、`auto_contrast`。
11. **结果缓存**：`sha256(image)+prompt+model` 为键，重复调用返回 `cache_hit:true`。
12. **返回元数据**：`model_used / degraded / latency_ms / bytes_sent / request_id`。
13. **OCR 模式**：`mode:"ocr"` 只返回文字与位置，不做主观评价（用于标题/卡片文字核对）。

### P2 —— 工程化

14. `status` / `doctor`：key 是否配置、可用模型列表、4.6 当前是否 BUSY、配额。
15. URL 输入的 SSRF 防护、大小上限；本地路径读取范围（是否允许任意绝对路径）。
16. 文档声称支持 attachment-id，实际未验证；应在返回里标识来源。
17. 错误/降级信息同时给英文结构化字段（现在全中文长句）。

## 三、验收标准建议（修完后）

- 用 20 张标注样本（10 张已知缺陷、10 张干净）：
  - 缺陷召回 ≥ 80%，干净页误报 ≤ 10%；
  - 同一图 3 次调用分数方差 ≤ 1；
  - before/after 对比的判断一致性 ≥ 90%；
  - 每张图返回 bbox，且与人工标注 IoU ≥ 0.5 的缺陷占 reported 的 ≥ 60%。
