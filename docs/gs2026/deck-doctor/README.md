# PPT Doctor（导出前课件体检与安全修复）

用途：把四门课的讲解课件按「真实渲染」量一遍，修复几何与字号问题，再导出 PPTX。只改几何/字号，不改文字。

## 命令

```bash
# 1) 扫描（渲染级，约 8–10 分钟 / 61 份）
node scripts/gs2026/deck-doctor/scan.mjs

# 2) 修复（写回 /api/stages；先备份到 .tmp/doctor/backup/）
node scripts/gs2026/deck-doctor/fix.mjs --scan .tmp/doctor/scan.json
#    试运行：node scripts/gs2026/deck-doctor/fix.mjs --dry

# 3) 复扫
node scripts/gs2026/deck-doctor/scan.mjs --out .tmp/doctor/scan-after.json

# 4) 对比报告
cp .tmp/doctor/scan.json .tmp/doctor/scan-before.json  # 若之前已备份则跳过
node scripts/gs2026/deck-doctor/compare.mjs
```

可按模块/课件过滤：`--only M1,M2`、`--stages stage-a,stage-b`。

## 检测项

- 元素出画布（>1000×562.5）
- 文字出框（墨水盒 ink 超出自身元素框）
- 文字出卡（文字超出背后 shape 卡片）
- 空框/框过大（框高比墨水高 >24）
- 代码块纵向/横向裁切（内部滚动区 scrollHeight/scrollWidth 超出）
- 文字墨水重叠 >30%

## 判定口径

- 画布 1000×562.5，元素坐标即 JSON 坐标；课堂渲染按 0.979 缩放显示，扫描时已换算回 1000 空间。
- 墨水盒 = 对 `.element-content` 内所有文本节点取 `Range.getBoundingClientRect()` 的并集；比 `scrollHeight` 更接近真实可见文本。
- ≤10px 的纵向差异视为行高/字体度量容差，不计入 P1。

## 限制

- 不删改文字；溢出只能增高、缩字号、或记录为未解决。
- PPTX 用系统字体渲染，浏览器与 PowerPoint 度量略有差异。
- 修复会改动 stage 场景（`updatedAt` 变化），视频不会自动重出。


## v2 流程（2026-11-28）
重叠页（代码块压卡片）不再用几何微调，改为重生成该章课件；随后 `scan → fix2 → export-slides --force → pptx-scan → 抽页转图`。PPTX 级检查见 `.tmp/pptx-scan.py`（解析 p:sp 的 off/ext/文字/z 序，检查出画布、遮挡、空卡），最终结果写 `report.md`。
