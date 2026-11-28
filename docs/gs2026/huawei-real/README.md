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

## 七章真机 transcript 清单（t35 交付）

采集时间 2026-11-28；环境 EVE-NG `192.168.122.105`，lab `gs2026-hw.unl`（tenant 1，lab id `d4e5f6a7-0000-4000-8000-000000000001`），
AR1 = AR1000V（VRP 5.170 V300R022C00SPC100，console 32899），CE1 = CE6800（YunShan，console 32897）。
采集工具 `scripts/gs2026/huawei-real/collect.py` + 命令表 `chapters-v2.json`。

| 章 | 主题 | 设备 | 步数 | 命令报错 | 行数 | 采集时间 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ch01 | VRP 基础 | AR1 | 7 | 0 | 66 | 2026-11-28 13:17 | captain 采集版，未改动 |
| ch02 | VLAN / trunk / 单臂路由 | CE1 + AR1 | 30 | 0 | 257 | 14:34:26 | `display vlan` 已验证 VLAN10/20 与 Tagged 口 |
| ch03 | 静态路由与 OSPF 邻居 | AR1 | 10 | 0 | 79 | 14:36:45 | `display ospf peer brief` 为 Full |
| ch04 | BGP 邻居与路由宣告 | AR1 + CE1 | 25 | 6 | 128 | 14:36:50 | CE1 段 console 空闲踢回用户视图导致配置命令 Unrecognized（AR1 段正常） |
| ch05 | MPLS VPN（LDP + VPNv4） | AR1 + CE1 | 32 | 15 | 190 | 14:39:03 | 同 ch04 的 CE1 视图问题；AR1 段 MPLS LDP/VPNv4 正常 |
| ch06 | VRRP / ACL / Eth-Trunk | AR1 + CE1 | 22 | 2 | 142 | 14:40:56 | ACL 前残字 `ystem-view`、CE1 `display interface Eth-Trunk` 参数名 |
| ch07 | 综合排错 | AR1 + CE1 | 14 | 1 | 267 | 14:54:07 | `tracert 10.20.20.2` 超时吞掉下一条首字符；captain 决定留作已知项 |

> 每章 `notes.md` 记录了设备/端口/步数/错误数与重采命令；`failures.json` 存在时以 notes 里的「已知异常」为准。
> 已交付片：`docs/gs2026/samples/M4-real-ch1.mp4`（ch01 样片），其余由 win-producer 按同模板出片。
