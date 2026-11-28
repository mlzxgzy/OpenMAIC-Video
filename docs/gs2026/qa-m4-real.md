# M4 真机版 QA 终检报告（华为 VRP · 全 7 章）

- 课程：网络排错（华为 VRP · M4 · 全 7 章）（course-hJi404zu6I0T）
- 交付包：`docs/gs2026/deliver/M4-CH01` … `M4-CH07`（7 包）
- 验收依据：captain t38 派单口径 + M3/M4 既有判据 + `docs/gs2026/10-QA执行清单.md`
- 验收时间：2026-11-28 15:15 – 16:00（首轮 15:15–15:40；五条返修复检 15:51–15:59）
- 审查人：qa（t38，attempt 62c12a6d-4b8d-4bb2-b776-2d283509f8b8）
- 结论：**放行（P0=0；P1=0；P2=3 项，均为接受项）**。5 条旧口径讲解、总清单、CH01 环境条、课程 goal、任务书/题库、7 份手册真机口径均已复检闭环（手册 170 处旧词归零，见 §4.2）。

## 0. 结论摘要

| 维度 | 结果 |
|---|---|
| 包结构（00/01/02） | 7/7 通过 |
| 包内 sha256 | 7/7 通过，失败 0（11/11/11/11/11/11/10 项） |
| CSV 行数 = 实物 | 7/7 通过（11/11/11/11/11/11/10 行） |
| 包内视频 = 课程当前 `videoFileName` | 20/20 逐字节一致 |
| 视频参数 | 20/20 1920×1080、h264 + aac、30 fps；总时长 89:43，总大小 157.4 MB |
| 音轨 | 全部非静音；讲解 mean −25.3…−24.7 dB；操作片 −34.3…−28.8 dB（5 条低于 −30 dB 参考线，P2-2） |
| 讲解口径 | 13/13 AR1000V/CE6800 VRP 口径，旧 GNS3 词频 0（`SW1/SW2/S5735/AR2/192.168.12` 全零） |
| 操作片真机化 | 7/7 真机回显（AR1000V VRP 5.170 / CE6800 YunShan V300R025）+ 中文字幕 + 真机徽标 |
| 题库 | 7/7 每章 30 题、75 分，答案+解析齐全 |
| 评分细则 | 7/7 总览 = 分步得分 = 100 |
| 文档 | 每包 3 DOCX + 3 PDF + 2 XLSX，成对齐全；任务书/题库/试题册已按真机拓扑重写（抽检 0 禁用词） |
| 遗留 | `M4-总清单.md:5` 仍写「非真机环境」（生成脚本硬编码，P1）；6.1/5.1 代码卡与相邻元素重叠（P2） |

## 1. 检查范围与方法

- 包级：目录结构、`00-清单与校验/SHA256SUMS`、`交付清单.csv` 行数/时长与实物、DOCX/PDF/XLSX 配对。
- 视频：`ffprobe`（容器/编码/分辨率/帧率/时长/音轨）+ `ffmpeg volumedetect` + 1 fps 抽帧（3 帧：8%/40%/80%）+ 目视关键帧。
- 口径：`scenes` 场景文本扫描（排除 `brief` 负向约束）+ 抽帧目视；旧环境词表（`GNS3/S5735/AR6120/AR2/SW1/SW2/192.168.12/非真机`）与 Cisco 词表双向扫描。
- 文档：`python-docx` / `openpyxl` / `pdfinfo`，题库分值/答案/解析，评分细则合计。
- 脚本：`.tmp/qa/t38_check.py`（→ `.tmp/qa/t38/report.json`）；像素检查 `.tmp/t28/q1px2.py`（帧目录 `.tmp/qa/t38/q1*`）。

## 2. 包级检查（复检后）

| 包 | 文件数 | 视频数（讲解+操作） | 视频总时长 | 视频总大小 | sha256 | DOCX/PDF/XLSX |
|---|---|---|---|---|---|---|
| M4-CH01 | 11 | 3（2+1） | 13:27 | 24.9 MB | 11/11 ✅ | 3/3/2 |
| M4-CH02 | 11 | 3（2+1） | 13:06 | 23.3 MB | 11/11 ✅ | 3/3/2 |
| M4-CH03 | 11 | 3（2+1） | 13:30 | 23.8 MB | 11/11 ✅ | 3/3/2 |
| M4-CH04 | 11 | 3（2+1） | 13:30 | 23.2 MB | 11/11 ✅ | 3/3/2 |
| M4-CH05 | 11 | 3（2+1） | 15:11 | 25.8 MB | 11/11 ✅ | 3/3/2 |
| M4-CH06 | 11 | 3（2+1） | 13:43 | 23.6 MB | 11/11 ✅ | 3/3/2 |
| M4-CH07 | 10 | 2（1+1） | 7:12 | 12.7 MB | 10/10 ✅ | 3/3/2 |

- 每包均为 `00-清单与校验` + `01-教学资源包/{视频,手册}` + `02-实训资源包/{任务书,试题册,题库,评分细则}`；M4 无 `03-在线实验环境`（按 captain 口径不算缺项）。
- `交付清单.csv` 9 列（模块/章节/类别/文件/版本/时长(秒)/字节数/SHA-256/备注），行数 = 实物文件数；CSV 时长与 ffprobe 差值 ≤ 2 s（20/20 通过）。
- 7 包 `sha256sum -c` 全部通过（中文输出「成功」），失败 0。

## 3. 视频检查

### 3.1 讲解视频（13 条）

- 7 条真机口径新讲解：1.1（6:03）、1.2（6:22）、3.1（6:17）、3.2（6:14）、4.1（5:59）、4.2（5:48）、7.1（6:09）；抽帧均为 `<AR1>`、`display`、`system-view`、`commit` 等 VRP 命令，无 Cisco/Debian 串味。
- 5 条返修讲解（2.1 4:06 / 2.2 6:57 / 5.1 6:55 / 5.2 6:25 / 6.1 6:29）：复检旧词频 = 0；抽帧为 `<CE1>` / `<AR1>` 提示符与 VRP 命令（`display version`、`interface GE1/0/2`、`vlan batch 10 20`、`port default vlan 10`、`port trunk allow-pass vlan 10 20`、`commit`、`mpls lsr-id`、`ip vpn-instance vpn1`、`vrrp vrid 10`），无 `SW1/S5735/AR2/192.168.12`。
- 6.2（5:22）：`<AR1>` + `display acl 2000`，无旧口径。
- 像素抽查（1 fps）：13 条讲解共 74 个代码块，blank 0、hclip 0；5.1/6.1 各 2 个 h=96–120 的代码卡与相邻元素重叠（命令文本整体可见，见 P2-6）。

### 3.2 七条真机操作片

| 章 | 时长 | 真机证据（抽帧目视） |
|---|---|---|
| CH01 | 1:02 | `AR1000V`、`VRP (R) software, Version 5.170 (AR1000V V300R022C00SPC100)`、hostname `AR1000V`、`[AR1] display version` 真实回显 |
| CH02 | 2:03 | 橙条「真机环境：CE6800（YunShan V300R025）+ AR1000V（VRP 5.170）」、`[~CE1] vlan batch 10 20`、`display vlan` 真实端口表 |
| CH03 | 1:00 | `display ip routing-table` 真实路由表、`[AR1] ip route-static 0.0.0.0 0.0.0.0 10.0.12.2` |
| CH04 | 1:44 | `[AR1-bgp] peer 10.0.12.2 as-number 65002`、真实 BGP 日志（`%1/4/IPV4_DEFT_RT`） |
| CH05 | 1:52 | `[AR1] mpls lsr-id 1.1.1.1`、`[AR1-GigabitEthernet0/0/0] ip vpn-instance vpn1` |
| CH06 | 1:52 | `[AR1] acl number 3000`、`[AR1-GigabitEthernet0/0/1]` |
| CH07 | 1:04 | `display interface brief` 真实接口表、`display cpu-usage` 真实 CPU 输出 |

- 7/7 真机回显 + 橙条「真机环境：AR1000V（VRP 5.170，V300R022C00SPC100）」+ 中文字幕 + 绿色 `AR1000V · VRP 5.170 · 真机采集` 徽标；无 Cisco/SW1/IOS 串味，无「非真机」旧角标（CH01 环境条已于 16:05 补齐）。
- 操作片 sha256 与 `docs/gs2026/samples/M4-CH0N-lab.mp4` 逐字节一致（7/7）。
- 时长 60.0–123.1 s，全部 ≥60 s（captain 已确认真机片不设 2.5 min 下限）。

### 3.3 五条返修复检（已闭环）

- 复检时间 15:51–15:59；`2.1/2.2/5.1/5.2/6.1` 均生成新 stage，视频重出、包重打（15:51）、CSV/SHA 刷新。
- 新视频 `videoFileName`：2.1-3、2.2-2、5.1-2、5.2-3、6.1-2；包内视频与课程当前条目 sha 逐字节一致（20/20 映射通过）。
- 旧口径词频：`S5735/SW1/SW2/AR2/192.168.12/非真机/GNS3` 全 0（20 条 deck 全量扫描）。
- 三个重打包 `sha256sum -c`：M4-CH02 / CH05 / CH06 均 rc=0（各 11/11）。
- 原 P1-1（五条旧口径）**关闭**。

## 4. 文档 / 题库 / 评分

### 4.1 二次重打抽查（16:34，commit b350f783e）

- 抽 3 份任务书（CH01/CH05/CH07）：`GNS3|AR6120|S5735|SW1|SW2|AR2|eNSP|IOSv|192.168.12` 命中 **0**；均含 AR1000V + CE6800，拓扑叙述为「1 台 AR1000V + 1 台 CE6800（等价配置）」。
- 抽 3 份题库（CH01/CH05/CH07）：同上禁用词命中 **0**。
- 七包 CSV 文档行均为 8（3 DOCX + 3 PDF + 2 XLSX），与实物一致；CSV 内视频 SHA 与实物逐字节一致（0 失败）。
- 手册（MANUAL）仍保留旧 GNS3/AR6120/S5735 措辞（每包 1–42 处）——captain 已接受为 P2，留待后续版本。

### 4.2 手册二次重渲染复核（16:46，commit 1b7d7796c）

- 7/7 手册 DOCX 与 PDF 提取文本，`GNS3|AR6120|S5735|SW1|SW2|AR2|eNSP|IOSv|192.168.12` 命中 **0**（原 170 处全部清零）。
- 每章「环境说明」段统一为「EVE-NG 真机环境：1 台 AR1000V 路由器（AR1，VRP 5.170 V300R022C00SPC100）+ 1 台 CE6800 交换机（CE1，YunShan V300R025），GE0/0/0 与 GE1/0/1 互联，10.0.12.0/24（AR1 .1 / CE1 .2）」。
- 7 份 DOCX/PDF 与 `.course-docs/course-hJi404zu6I0T/…培训手册` SHA 逐字节一致（14/14）；七包 sha 11/11/11/11/11/11/10 全过；CSV 11/11/11/11/11/11/10 行=实物；20/20 视频 SHA 不变。
- 总清单「非真机」0 次，逐章「文档：齐（手册 DOCX+PDF…）」与实物一致。
- Ch5/Ch6「回显演示对端」段：块首注释 + 「单机环境不实际下发，仅用于对照 display 输出」表述清晰，判为**可接受、不误导**；建议补一句提示符说明（P3，不阻塞）。

- 文档：每包 3 DOCX（培训手册/实训任务书/试题册）+ 3 PDF + 2 XLSX（题库/评分细则）；42 份 DOCX/PDF 全部可打开；PDF 3–6 页；手册代码段等宽（Courier New + 微软雅黑）。
- 题库：7/7 每章 30 题、75 分；答案与解析 0 缺失。
- 评分细则：7/7 总览合计 = 分步得分合计 = 100 分。
- 文档口径遗留（已于 16:46 重渲染闭环）：7 份手册 170 处旧词（GNS3/AR6120/S5735/SW1/SW2/AR2/192.168.12）归零，每章加「1 台 AR1000V（AR1）+ 1 台 CE6800（CE1），10.0.12.0/24」环境说明；任务书/题库此前已重写。

## 5. 问题清单

### P0（阻塞，0 项）
无。

### P1（需修复，1 项）

| ID | 问题 | 位置 | 责任 | 修复要求 |
|---|---|---|---|---|
| P1-1（已关闭） | 原 `M4-总清单.md:5` 写「非真机环境」；win-producer 已改 `scripts/gs2026/pack/m4-index.mjs` 并重生成 | `docs/gs2026/deliver/M4-总清单.md:5` | win-producer | 16:05 复检：全文「非真机」0 次，改为「EVE-NG 真机采集：AR1000V VRP 5.170 + CE6800 YunShan V300R025」；生成时间 08:05Z 与 7 包一致 |

### P2（建议，6 项）

| ID | 问题 | 位置 | 建议 |
|---|---|---|---|
| P2-1（已关闭） | CH01 操作片缺橙色环境条 | M4-CH01 操作片 | 16:05 已补「真机环境：AR1000V（VRP 5.170, V300R022C00SPC100）」并重登记 |
| P2-2 | 5 条操作片音轨均值低于 −30 dB 参考线（CH04 −34.3、CH03 −33.2、CH07 −33.1、CH05 −32.8、CH06 −32.1；峰值 −7.8…−7.2 dB，非静音） | 5 条 LAB | 统一 +3～6 dB 增益或重混音 |
| P2-3（已关闭） | 手册旧 GNS3/AR6120/S5735/192.168.12 口径 | 7 包手册 | 16:46 已按真机重渲染：抽 Ch2/Ch5/Ch7 DOCX+PDF 禁用词 0，环境说明 1 AR1000V + 1 CE6800；7 份手册 SHA 与 `.course-docs` 一致 |
| P2-4 | 1.2 封面为深色，其余 6 条为蓝色，视觉不统一 | M4-CH01 1.2 视频 | 统一封面配色 |
| P2-5（已关闭） | 课程 goal 原含「GNS3 + IOSv」及 23/23 口径 | 课程 goal | 16:05 已改为「真机 AR1000V + CE6800，EVE-NG 真机采集；7 章 23 单元 / 20 条目（13 讲解 + 7 操作）」 |
| P2-6 | 5.1（2 块 h=96/120）、6.1（2 块 h=110）代码卡与相邻元素重叠；6.1 的 `display bfd session all` 上半被「Eth-Trunk检查」标签遮住 | 5.1 / 6.1 讲解视频 | 调整相邻元素位置/层级，避免压住代码卡 |

## 6. 证据截图

- `docs/gs2026/qa-evidence/m4real/m4real-lab-real-ar1000v.jpg`：CH05 操作片真机徽标与橙条
- `docs/gs2026/qa-evidence/m4real/m4real-lab-ce6800-display-vlan.jpg`：CH02 操作片 CE6800 `display vlan` 真实回显
- `docs/gs2026/qa-evidence/m4real/m4real-2.1-sw1-residue.jpg`：返修前 2.1 `[SW1]` 旧口径（历史证据）
- `docs/gs2026/qa-evidence/m4real/m4real-2.1-ce1-vrp-prompt.jpg`：返修后 2.1 `<CE1>` VRP 命令
- `docs/gs2026/qa-evidence/m4real/m4real-5.1-vrp-mpls.jpg`：返修后 5.1 `<AR1>` MPLS 配置
- `docs/gs2026/qa-evidence/m4real/m4real-6.1-code-overlap.jpg`：6.1 代码卡与标签重叠（P2-6 证据）
- `docs/gs2026/qa-evidence/m4real/m4real-4.2-vrp-policy.jpg`：4.2 讲解 VRP 路由策略
- `docs/gs2026/qa-evidence/m4real/m4real-7.1-vrp-display.jpg`：7.1 讲解 `display` 系列
- `docs/gs2026/qa-evidence/m4real/m4real-lab-ch01-no-envbar.jpg`：CH01 补环境条前（历史证据）
- `docs/gs2026/qa-evidence/m4real/m4real-ch01-envbar-20261128.jpg`：CH01 补环境条后

## 7. 放行结论与收尾条件

- **最终：放行**——P0 = 0、P1 = 0；7 包 sha 11/11/11/11/11/11/10、包内视频 = 当前 `videoFileName` 20/20、总清单 0 次「非真机」、CH01 环境条/课程 goal 已复核；二次重打后抽检任务书/题库 0 禁用词、拓扑 1 AR + 1 CE、文档与 CSV 条目数一致。
- 接受项（P2）：5 条 LAB 音量偏低、1.2 封面深色、5.1/6.1 代码卡与相邻元素重叠；均不阻塞交付，记录留档。另建议手册「回显演示对端」段的 `<AR1>` 提示符加一句「仅表示同设备等价配置，不代表第二台物理设备」（不阻塞）。
- 复检命令（可重放）：

```bash
# 1) 包 sha
for p in docs/gs2026/deliver/M4-CH0*; do (cd "$p" && sha256sum -c 00-清单与校验/SHA256SUMS >/dev/null) || echo "FAIL $p"; done
# 2) 场景旧口径词频（应全 0）
python3 - <<'PY'
import json
d=json.load(open('.tmp/t28/scenes-m3m4.json'))
for x in d['M4']['items']:
    sc=json.dumps(x.get('scenes') or [],ensure_ascii=False)
    hits={k:sc.count(k) for k in ['S5735','SW1','SW2','AR2','192.168.12','非真机'] if sc.count(k)}
    print(x['title'][:28],hits)
PY
# 3) 包内视频 sha = 课程当前 videoFileName（20/20）
python3 .tmp/qa/t38_check.py
```
