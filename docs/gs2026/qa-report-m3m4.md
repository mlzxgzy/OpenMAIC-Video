# M3/M4 联合 QA 终检报告（t28）

- 审查对象：M3《网络构建（Cisco）》course-wruUio6BhwTV、M4《网络排错（华为 VRP）》course-hJi404zu6I0T
- 交付包：`docs/gs2026/deliver/M3-CH01..07`、`M4-CH01..07`（共 14 包，158 个文件）
- 审查人：qa（t28，attempt de6426ec-8e83-477e-963d-1fb673232cbc）
- 审查时间：2026-11-28 03:10–03:30
- 方法：结构/清单/哈希脚本核对；`net-check.mjs`、`check-deck.mjs`、`code-rects.sh`、`deck-baseline.sh`；ffprobe/ffmpeg 抽帧与 volumedetect；python-docx/openpyxl/pdfinfo/pdftotext；抽帧目视。
- 同文另存：`docs/gs2026/qa-report-m3m4.md`（任务书文件名）。

## 0. 结论（两档）

**放行（可交付）：P0 = 0，P1 = 0，P2 = 7。**

- 结构、哈希、视频参数、抽帧真实性、课件口径、题库/评分、平台隔离均达标；M3 采集环境与平台口径差异已在 `M3-总清单.md` 明确说明，net-check 15 条 EVE-NG warning 按 captain 口径记 accepted deviation，不计 blocker。
- 7 项 P2 均为一致性/可读性/单点内容瑕疵，不阻塞打包与交付；建议 producer 在下一轮（或随包说明）修掉 P2-1、P2-3。
- 若要求「code-rects 4 个 M4 章节全绿后才可发」，则需返修 P2-2 后再放行；按 captain 既有口径（像素可读为准）判 **放行**。

## 1. 审查范围与通过项

### 1.1 结构（14/14 通过）

每包均为 `00-清单与校验/` + `01-教学资源包/{视频,手册}/` + `02-实训资源包/{任务书,试题册,题库,评分细则}/`；M3 另有 `03-实验环境/M3-网络实验环境.md`（可选加分项，M4 无 03，符合口径）。

| 包 | 文件数 | 视频数 | 讲解/操作 |
|---|---|---|---|
| M3-CH01 | 15 | 3 | 2/1 |
| M3-CH02 | 16 | 4 | 3/1 |
| M3-CH03 | 15 | 3 | 2/1 |
| M3-CH04 | 14 | 2 | 1/1 |
| M3-CH05 | 14 | 2 | 1/1 |
| M3-CH06 | 15 | 3 | 2/1 |
| M3-CH07 | 14 | 2 | 1/1 |
| M4-CH01..06 | 14（每包） | 3（每包） | 2/1 |
| M4-CH07 | 13 | 2 | 1/1 |

### 1.2 哈希与清单（14/14 通过）

- `sha256sum -c 00-清单与校验/SHA256SUMS`：14/14 退出码 0，0 条失败（M3 各包 11–13 条，M4 各包 10–11 条；中文 locale 输出「成功」）。
- 交付清单 CSV 行数 = 实际文件数（缺失 0、未列 0）；M3 CSV 的 `时长` 与 ffprobe 误差 ≤1.2 s（0 条超差）。

### 1.3 视频（39/39 通过）

- 数量：M3 19 = 12 讲解 + 7 操作；M4 20 = 13 讲解 + 7 操作（与任务口径一致）。
- 参数：全部 1920×1080，H.264（High）+ AAC 48000 Hz 立体声，帧率 30/1 或等值有理数（≈30.0 fps）。
- 时长：M3 讲解 313.4–437.9 s（均值 366.3），操作 234.9–271.6 s（均值 247.5）；M4 讲解 319.7–433.5 s（均值 387.3），操作 148.2–210.2 s（均值 181.9）。
- 响度：`volumedetect` mean_volume −29.5…−24.7 dB，max_volume −7.8…−1.8 dB，全部非静音且在 −30…−15 dB 判据内。
- 抽帧：28 条视频（每章讲解首条 + 操作片）×3 帧 = 84 帧；讲解帧均值亮度 220–250（浅色课件），操作帧 25–34（深色终端），无黑帧。

### 1.4 操作视频真实性（14/14 通过）

- **M3 Cisco 7 条**：画面徽标均为 `EVE-NG · dynamips c3725 · IOS 12.4(15)T14`，提示符 `R1/R2/S1/Router(config)#` 与真实配置/验证输出一致；第 2 章按批准口径带橙色降级说明条「⚠ 真机交换机不可用：以下为 c3725 子接口单臂路由真实回放，交换机配置要点以讲解演示」；其余 6 章为 transcript 驱动的 c3725 真实回放，无剪辑拼接痕迹。
- **M4 华为 7 条**：每章画面均带固定标注「非真机环境 · 命令与回显按 VRP V300R022 整理」；提示符 `<AR1>`、`[AR1-…]`、`[SW1-…]`、`<SW1>`、`<PE1>`，命令为 `display/save/quit` 等 VRP 语法，零 Cisco 语法。
- 采集环境差异：M3 操作片为 EVE-NG/dynamips c3725 + IOS 12.4(15)T14，平台/讲解口径为 GNS3 2.2 + IOSv 15.2；`M3-总清单.md` §「采集环境与交付口径说明（2026-11-28）」已明确列出两者差异与 net-check 15 条 warning 的接受说明 → 满足 captain 要求，不记 P1。

### 1.5 讲解课件（25/25 通过）

- `check-deck.mjs`：M3 12/12 合格（108 页、43 个代码块、codeLanguages 全 cisco、platform cisco）；M4 13/13 合格（117 页、67 个代码块、全 vrp、platform huawei）；problems 0。
- 页面结构统一 9 页：封面 / 任务描述 / 任务分析 / 任务实施：准备环境 / 核心操作（一）/ 核心操作（二）/ 验证结果 / 任务自评 / 任务拓展。
- 平台隔离：M3 课件零 `system-view`/`<AR1>`/`V300R022`，M4 课件零 `configure terminal`/`show running-config`/`write memory`；两模块均无 Debian/Ubuntu/apt/PowerShell/`PS C:` 痕迹。

### 1.6 代码块可读性

- `q1px.py` 像素复检 25 条讲解（1 fps 抽帧，110 个代码块）：空白 0、纵向截断 0、横向截断 0；2 条 vclip、1 条 hclip 为检测器矩形与场景不一致导致的误报（逐帧目视确认文本完整）。
- `code-rects.sh`：M3 12/12 stage 退出码 0；M4 7 个 stage 退出码 1（17 个块命中 H<96 或 NARROW<140 阈值）。逐块抽帧目视：17 块均能显示完整命令（紧凑标题条 24 px + 文本），属几何阈值告警，不影响观看 → 记 P2-2，不记 P1。

### 1.7 文档、题库与评分（14/14 通过）

- 文档：42 份 DOCX + 42 份 PDF，每包 3 对（手册/任务书/试题册），全部可打开；PDF 3–6 页；DOCX 段落 61–167、字符 4.1k–6.2k；手册与任务书代码段为等宽字体（Courier New / 微软雅黑混排）。
- 题库：M3 每章 22 题 / 55 分（14 单选 + 4 多选 + 4 判断），共 154 题；M4 每章 30 题 / 75 分（18 + 6 + 6），共 210 题；答案与解析缺失 0。
- 评分细则：14/14 包「总览 = 分步得分 = 100 分」自洽。
- 试题册：M3 每章 24 个答案 + 24–25 条解析；M4 每章 32 个答案 + 32–33 条解析。

### 1.8 平台口径扫描（14/14 通过）

- M3 文档含 Cisco 术语（`configure terminal`、`show running-config`、`write memory`、`SW1#`、`Cisco IOS`、`12.4`）属预期；零华为术语、零 Linux/Windows 术语。
- M4 文档含华为术语（`system-view`、`display current-configuration`、`V300R022`、`AR6120`、`<AR1>`、`sysname`）；零真实 Cisco 术语，仅两处误报：`<SW1>` 被 `SW1>` 子串命中、M4-CH02 试题册/题库中 `write memory` 作为干扰项（见 P2-6）。
- PDF 文本层扫描结果与 DOCX 一致。

### 1.9 平台课程状态

- M3 19/19 ready（12 讲解 + 7 操作，操作条目 videoFileName 非空）；M4 20/20 ready（13 + 7）；net-check 两课均 exit 0、blockers 0。
- M3 net-check warnings 15（7 条未产出 lab 占位 + 7 条 brief EVE-NG + 1 条课程级 EVE-NG）、M4 warnings 7（7 条未产出 lab 占位），均与总清单/采集口径一致，按 accepted deviation 处理。

## 2. P0（必须修复，0 项）

无。

## 3. P1（不修不得交付，0 项）

无。逐项确认：

- 视频无缺片：M3 19（12+7）、M4 20（13+7）全部入包并挂平台。
- 哈希无失败：14/14 `sha256sum -c` 退出码 0。
- 平台无混用：课件/文档/操作片均符合 M3=Cisco、M4=VRP 口径。
- M3 采集环境说明：已写入 `M3-总清单.md`（第 69–71 行），无需补写。

## 4. P2（建议修复，7 项，不阻塞交付）

| ID | 位置 | 问题 / 复现 | 建议修法 |
|---|---|---|---|
| P2-1 | M4 2.1 讲解视频 188 s；`M4-CH01/01-教学资源包/视频/M4-CH01-VIDEO-2.1-VLAN 划分与 Access 接口配置.mp4`；课件 scene 5（`code_KQyjplVA`） | 交换机命令挂在路由器提示符下：`[AR1-GigabitEthernet0/0/1] port link-type access` / `port default vlan 10`；同章 scene 6 为 `<AR1> display vlan 10`。手册 M4-CH02 用 SW1，属课件单点设备名错误。 | 把 scene 5/6 提示符改为 `[SW1-GigabitEthernet0/0/1]`、`<SW1>`；重出 2.1 讲解视频并替换包内文件（或下轮修订）。 |
| P2-2 | M4 CH01/2.1/3.1/3.2/4.2/5.2/6.2 的 7 个 stage；`code-rects.sh` 退出码 1，17 块 | 代码块几何越界：如 1.1 `code_CqRq4wDm` 860×70、2.1 三个 260×60、4.2 六个 250×100/390×80/820×120、5.2 380×70、6.2 840×85。像素复检 17 块文本均完整可读（紧凑头 24 px）。 | 可选：按 code-rects 阈值加宽/加高代码块并重出对应讲解；不改也可交付，建议在总清单记「几何告警已人工确认可读」。 |
| P2-3 | `M3-总清单.md:8` | 陈旧说明「操作视频（t24）沿线录制、暂不入包」，与同文件逐章行「操作视频：齐（1/1）」矛盾（实际 7 条已入包）。 | 改为「操作视频 7 条已入包（EVE-NG c3725 采集，见采集环境说明）」。 |
| P2-4 | `M3-总清单.md:5` | 环境口径行「GNS3 2.2 + dynamips c3725（IOS 12.4）/ vIOS-L2（15.2）；禁止 IOL/CSR/IOS-XE/IOSv 15.2」与第 70 行「交付拓扑标准 GNS3 2.2 + IOSv 15.2」字面冲突，易误读。 | 改为「采集环境：EVE-NG/dynamips c3725 + IOS 12.4(15)T14；交付拓扑标准：GNS3 2.2 + IOSv 15.2 / vIOS-L2；禁用 IOL/CSR/IOS-XE」。 |
| P2-5 | `M4-CH01/01-教学资源包/视频/M4-CH01-VIDEO-LAB-…mp4` | 时长 148.168 s（2:28），低于华为操作片 2.5–4 min 目标 8 s；内容完整（登录/配置/保存）。 | 片头或结尾补 8–15 s 小结画面后重出；或接受现状并在总清单注明。 |
| P2-6 | `M4-CH02/02-实训资源包/题库/…xlsx` Q16（题干「在SW1上保存当前VLAN配置…」） | 选项 B `write memory`、C `copy running-config startup-config` 为 Cisco 命令，进入华为题库，与 t27「0 道题含 Cisco 字样」声明不符；答案 A `save` 正确，解析正确。 | 干扰项换为 VRP 语境错误命令（如 `reset saved-configuration`、`display current-configuration`、`commit`），重生成题库/试题册并重打 M4-CH02 包。 |
| P2-7 | `M4-CH0*/00-清单与校验/交付清单.csv` | M3 CSV 9 列（含 `时长`），M4 CSV 8 列（无 `时长`），跨模块不一致；M4 清单无法直接核对视频时长。 | 统一为 9 列，补 `时长`（ffprobe 值），重生成 M4 清单与 SHA256SUMS。 |

## 5. 逐章核验表

| 章 | 包 | 视频（讲解+操作） | check-deck | code-rects | 操作片标注 | sha256 |
|---|---|---|---|---|---|---|
| M3-01 | M3-CH01 | 2+1 | ✅ | ✅ | EVE-NG 12.4 | ✅ |
| M3-02 | M3-CH02 | 3+1 | ✅ | ✅ | EVE-NG 12.4 + 降级说明条 | ✅ |
| M3-03 | M3-CH03 | 2+1 | ✅ | ✅ | EVE-NG 12.4 | ✅ |
| M3-04 | M3-CH04 | 1+1 | ✅ | ✅ | EVE-NG 12.4 | ✅ |
| M3-05 | M3-CH05 | 1+1 | ✅ | ✅ | EVE-NG 12.4 | ✅ |
| M3-06 | M3-CH06 | 2+1 | ✅ | ✅ | EVE-NG 12.4 | ✅ |
| M3-07 | M3-CH07 | 1+1 | ✅ | ✅ | EVE-NG 12.4 | ✅ |
| M4-01 | M4-CH01 | 2+1 | ✅ | ⚠ P2-2（1 块） | VRP V300R022 | ✅ |
| M4-02 | M4-CH02 | 2+1 | ✅ | ⚠ P2-2（4 块） | VRP V300R022 | ✅ |
| M4-03 | M4-CH03 | 2+1 | ✅ | ⚠ P2-2（3 块） | VRP V300R022 | ✅ |
| M4-04 | M4-CH04 | 2+1 | ✅ | ⚠ P2-2（6 块） | VRP V300R022 | ✅ |
| M4-05 | M4-CH05 | 2+1 | ✅ | ⚠ P2-2（2 块） | VRP V300R022 | ✅ |
| M4-06 | M4-CH06 | 2+1 | ✅ | ⚠ P2-2（1 块） | VRP V300R022 | ✅ |
| M4-07 | M4-CH07 | 1+1 | ✅ | ✅ | VRP V300R022 | ✅ |

## 6. 证据索引

- 抽帧总览：`.tmp/t28/montage-lab.jpg`（14 条操作片）、`.tmp/t28/montage-explain.jpg`（14 条讲解）、`.tmp/t28/montage-badges.jpg`（徽标/标注）。
- 关键截图（已入库 `docs/gs2026/qa-evidence/m3m4/`）：
  - `m3-lab-badge-eve-12.4.jpg` — M3 操作片 EVE-NG/c3725/12.4 徽标；
  - `m3-ch2-degradation-banner.jpg` — M3 第 2 章「真机交换机不可用」降级说明条；
  - `m4-lab-label-vrp.jpg` — M4 操作片「非真机环境 · VRP V300R022」固定标注；
  - `m4-2.1-ar1-prompt.jpg` — P2-1 证据（AR1 提示符下交换机命令）；
  - `m4-3.1-compact-readable.jpg` — code-rects 告警块像素可读（380×60）；
  - `m3-5.1-code-readable.jpg` — 5.1 误报块 5 行完整。
- 数据文件：`/tmp/t28-audit.json`（结构/题库/评分/文档）、`/tmp/t28-videos.json`（39 条 ffprobe）、`/tmp/t28-vol2.txt`（响度）、`/tmp/t28-q1.json`（像素复检）、`.tmp/t28/scenes-m3m4.json`（场景几何）、`/tmp/t28-codirects.txt`（code-rects 汇总）。

## 7. 放行建议

1. 按现包放行：将 `M3-CH01..07`、`M4-CH01..07` 交 packager 覆盖到 `/data1/012工作/2611-网管课程内容/` 对应模块目录（M3/M4 目录结构、总清单、SHA256SUMS 随包）。
2. P2-1（2.1 提示符）与 P2-3/P2-4（M3 总清单文字）建议在打包前顺手修掉；P2-2/P2-5/P2-6/P2-7 可列入下一轮修订，不阻塞本次交付。
3. 若 captain 要求 14 包 code-rects 全绿，则把 P2-2 转返修（重出 4 个 M4 章节讲解 + 重打包），否则维持「放行」。
