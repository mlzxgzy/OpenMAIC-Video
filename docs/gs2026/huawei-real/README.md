# 华为 VRP 真机采集（EVE-NG AR1000V / CE 交换机）

采集脚本：`scripts/gs2026/huawei-real/capture.py`，命令表：`scripts/gs2026/huawei-real/chapters.json`（每章按设备列 [[命令, 中文目的], …]）。
采集环境：EVE-NG `http://192.168.122.105`（实验室 `gs2026-min`），AR1 = AR1000V（VRP V300R022C00SPC100），CE1 = 二层交换机；账号见 infra 记录，**采集只读/写测试配置，不动交付内容**。

## 目录约定

```
docs/gs2026/huawei-real/chNN/
  transcript.txt   必填，真机 console 原始回放（保留提示符与真实回显）
  meta.json        可选，标题/标签/角标/底部条/最短步长，如
                   {"title":"M4 · 第1章 …","label":"AR1","badge":"AR1000V · VRP V300R022 · 真机","barText":"真机 transcript · 按提示符回放","minSeconds":7}
  narration.txt    可选，一行一步的中文旁白（`#` 开头为注释）；缺省用 chapters.json 的命令目的兜底
  failures.json    采集失败记录；**出现该文件时 transcript 可能被截断，先检查步数再渲染**
```

## 渲染

```bash
node scripts/gs2026/terminal-video/render.mjs \
  --transcript-dir docs/gs2026/huawei-real/ch01 \
  --out docs/gs2026/samples/M4-real-ch1.mp4
```

- 1920×1080 / 30fps / h264 + aac；每步按 `max(minSeconds, 旁白时长)` 停留。
- 中文字幕烧录：每步旁白按标点切 ≤20 字 cue（英文命令整词保留），白字黑边、底部居中，底部预留 150px 字幕带，与终端输出不重叠；`--subs off` 可关闭。
- 解析规则：提示符 `<AR1>` / `[AR1]` / `[AR1-GigabitEthernet0/0/0]` 可单独一行也可紧贴命令（`[AR1]save`）；`#` 注释与 `=====` 分节线跳过；`Jan 1 … %%01…` 设备异步日志并入上一步输出。

## 已出样片

| 章 | 采集时间 | 步数 | 时长 | 文件 |
| --- | --- | --- | --- | --- |
| ch01 正式版 | 2026-11-28 13:17 | 7 | **约 62 秒**（62.5s，minSeconds 7） | `docs/gs2026/samples/M4-real-ch1.mp4` |

> ch01 早期 12:53 快照版（8 步、40.6s）已被正式版覆盖；正式版含 `<AR1>display version`、`system-view`、接口地址配置、`display ip interface brief` 全量回显与 `save`（`Configuration file had been saved successfully`）。
