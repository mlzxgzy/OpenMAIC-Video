# M3 网络构建（Cisco）QA 复核（2026-11-28）

- 课程：`course-wruUio6BhwTV`《网络构建（Cisco）》；12 条 explain，108 页，43 个代码块。
- 视频按 `course_desk_content.asset_id` 当前值取（同目录另有修复前旧版同名文件，未计入）。

## 1. 平台规则

| 检查 | 结果 |
|---|---|
| `net-check --selftest` | 8/8，exit 0 |
| `net-check --course course-wruUio6BhwTV` | **exit 0，blockers 0 / warnings 0**，12/12 已产出 |

## 2. 课件

| 检查 | 结果 |
|---|---|
| `check-deck --course …` | **12/12 合格**，每条 9 页，108 页，43 代码块，language 全 `cisco`，每页有 speech，五段式齐，无开场问候 |
| `code-rects.sh` 12 个 stage | **12/12 exit 0**（h≥96、底边≤555、窄块 h≥140 全过） |
| 版本字样扫描 | 无 `IOSv` / `IOL` / `CSR` / `IOS-XE` 实义命中（2.3/5.1/6.3 的命中在 element id / audioId 内，误报；3.2「必须是 IOS 15.2」与 vIOS-L2 一致） |

## 3. 视频

| 项 | 结果 |
|---|---|
| 12 条 ffprobe | 1920×1080、h264 High、~30 fps（7.1 为 30/1）、aac 48 kHz 双声道 |
| 时长 | 316.9–437.9 s；与平台 `durationSeconds` 全部一致（±1 s） |
| 抽帧 | 每条 5 s / 300 s / 片尾 3 帧共 36 帧，无黑屏（最暗均值 24.7，标准差 23.3，为深色封面非空帧） |
| 音量 | mean −24.7…−25.3 dB、max −1.8…−3.9 dB，有声无静音 |
| 代码块像素检查 | 43/43 块识别到；blank 0、hclip 0；vclip 1 为 5.1 `code_t4EeFxc1`（150 px/5 行，抽帧目视 5 行完整，**误报**） |
| 目视 | `SW1(config)#`、`SW1# show`、`Router# show access-lists` 等提示符与命令回显正常，代码完整 |

## 4. 问题清单

**P0：0**

**P1：0**

**P2（建议，不阻塞出片）**

1. `7.1 show/traceroute/debug 排错方法` 场景 3 的 `show version` 回显为 `C2960 Software … Version 15.0(2)SE7`，与本课「Cisco IOS 15.2 / GNS3 vIOS-L2」口径不一致（学员在 vIOS-L2 上会看到 15.2(2)T）。建议改为 vIOS-L2 15.2 回显，或明确声明本章使用 2960 镜像。
   证据：`docs/gs2026/qa-evidence/m3/m3-7.1-show-version.jpg`
2. 课程 goal 写「GNS3 + IOSv 演练」，与 net-check 允许的 c3725(12.4)/vIOS-L2(15.2) 口径不完全一致，建议统一为「GNS3 2.2 + vIOS-L2 15.2」（低优先）。

## 5. 最差 3 条（无缺陷，按风险排序）

| 排名 | 条目 | 原因 |
|---|---|---|
| 1 | 7.1 show/traceroute/debug 排错方法 | 唯一 P2：show version 机型/版本与全课口径不一致 |
| 2 | 5.1 HSRP 网关冗余 | 像素检查唯一 vclip 命中（目视 5 行完整，误报） |
| 3 | 6.2 ACL：标准、扩展与部署位置 | 代码块最多（8 块），渲染风险最高，实测 0 blank/0 clip |

## 6. 截图

- `docs/gs2026/qa-evidence/m3/m3-2.1-stp-commands.jpg`
- `docs/gs2026/qa-evidence/m3/m3-6.2-acl-show.jpg`
- `docs/gs2026/qa-evidence/m3/m3-7.1-show-version.jpg`

## 7. 结论

M3 12 条 explain **可交付**（P0/P1=0，2 条 P2 建议）。操作片（t24/t25）待环境后在 M3/M4 终检中一并复核。
