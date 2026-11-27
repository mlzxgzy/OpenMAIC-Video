# 校验脚本（QA / 出片前自检）

| 脚本 | 作用 | 退出码 |
| --- | --- | --- |
| `net-check.mjs` | Cisco IOS / 华为 VRP 讲解课件的**平台一致性**（跨厂商命令、提示符、版本口径、代码块语言、Linux/Windows 痕迹） | 0 通过 / 1 有 blocker / 2 用法或取数错误 |
| `lab-baseline.mjs` | 15048 Linux 实验环境基线（ssh 一次采集 + 逐条断言） | 0 通过 / 1 有 required 项失败 / 2 ssh 或参数错误 |
| `deck-baseline.sh` / `code-rects.sh` | 课件二进制的基线快照与截图核对 | 见脚本内注释 |

`net-check.mjs` 与 `scripts/gs2026/batch/check-deck.mjs` 分工：check-deck 管「一条课件合不合格」（封面、五段式、旁白、代码块有无），net-check 管「一门网络设备课有没有串平台」，后者更严、更适合当出片前的硬闸。

## net-check.mjs

只读课程台公开接口：`GET /api/courses/:id` 取课程与条目，再 `GET /api/stages/:stageId` 取每条讲解课件的页面；扫描**代码块文本 + 正文 + 旁白**（未产出的条目只扫 brief，并记一条 warning）。

```bash
export COURSE_DESK_COOKIE="anonymous_id=…"      # 必须与该课程 owner 一致，否则接口一律 404

node scripts/gs2026/verify/net-check.mjs --course course-wruUio6BhwTV            # M3 Cisco
node scripts/gs2026/verify/net-check.mjs --course course-hJi404zu6I0T            # M4 华为 VRP
node scripts/gs2026/verify/net-check.mjs --course course-… --json /tmp/net.json  # 明细落盘
node scripts/gs2026/verify/net-check.mjs --course course-… --chapter 第2章        # 只查一章
node scripts/gs2026/verify/net-check.mjs --course course-… --strict              # CI：warning 也算失败
node scripts/gs2026/verify/net-check.mjs --course course-… --allow-fail          # QA 汇总：有 blocker 也返回 0
node scripts/gs2026/verify/net-check.mjs --selftest                              # 不连课程台，自测规则表（8 例）
```

| 参数 | 说明 |
| --- | --- |
| `--course <id>` | 必填，`course-…` |
| `--platform auto\|cisco\|huawei` | 默认 `auto`：只看**课程标题与目标**判平台（brief 里常写着「不要出现 Cisco 的 …」这类反例，不能拿来判），判不出报错退出 2 |
| `--chapter <关键字>` | 按条目 `groupLabel` 子串过滤 |
| `--cookie` / `COURSE_DESK_COOKIE` | `anonymous_id=…`，缺了退出 2 |
| `--base` / `COURSE_DESK_BASE` | 课程台地址，默认 `http://127.0.0.1:3000` |
| `--json <file>` | 额外把报告写到文件 |
| `--strict` | warning 也算失败（CI 用） |
| `--allow-fail` | 有 blocker 也返回 0（QA 汇总用） |
| `--selftest` | 离线自测规则表：内置 Cisco 12.4（dynamips c3725 `Version 12.4(15)T14`）、Cisco 15.2（vIOS-L2）、IOS-XE/IOL/CSR 误用、华为 V300R022、混平台、否定句豁免共 8 例；JSON 走 stdout、逐例结果走 stderr，失败退出 1 |

输出：**JSON 到 stdout**（机器读），**人类摘要到 stderr**（每条视频一行，逐条列 blocker / warning，末尾是课程级结论）。JSON 结构：

```json
{
  "tool": "gs2026-net-check",
  "schemaVersion": 1,
  "courseId": "course-…", "courseTitle": "…",
  "platform": "huawei", "platformLabel": "华为 VRP", "platformSource": "auto",
  "standard": { "version": "华为 VRP V300R022", "language": "vrp", "prompts": ["<AR1>", "[AR1]", "[AR1-GigabitEthernet0/0/0]"], "commands": ["system-view", "display current-configuration", "save", "quit"], "forbidden": ["configure terminal", "…"] },
  "summary": { "items": 20, "produced": 1, "skipped": 19, "pages": 9, "blockers": 0, "warnings": 29, "verdict": "pass" },
  "courseFindings": [ { "id": "version.missing", "severity": "warning", "message": "…" } ],
  "items": [ { "title": "…", "group": "第1章 …", "status": "ready", "stageId": "stage-…", "produced": true, "pageCount": 9, "codeBlocks": 4, "languages": ["vrp"], "prompts": ["<AR1>", "[AR1]"], "commands": ["system-view", "save"], "devices": ["AR1", "R1"], "blockers": [], "warnings": [] } ]
}
```

### 严重度口径

**blocker（退出码 1，必须改）**

- 别家厂商痕迹：cisco 课出现 `system-view`、`display current-configuration`、`sysname`、`undo shutdown/vlan`、`port link-type`、`华为/Huawei`、`<AR1>`/`[AR1]`；huawei 课出现 `configure terminal`、`write memory`、`show running-config`、`switchport`、`no shutdown`、`hostname`、`Cisco/IOS`、`SW1#`/`SW1(config)#`/`R1>` 这类提示符。
- Cisco 实验环境写错镜像：出现 `IOL`、`CSR`/`CSR1000v`、`IOS-XE`（本项目 Cisco 只用 GNS3 2.2 的 dynamips c3725 12.4 与 vIOS-L2 15.2）。同一行带否定词（不用/不要/禁止/避免/替代…）时豁免——提示词里「IOL、CSR、IOS-XE 一律不用」这类禁止句不算污染。
- Linux / Windows 痕迹：`Debian|Ubuntu|CentOS|Rocky|bookworm|trixie|root@`、`PowerShell|Windows Server|PS C:\`。
- 代码块语言不符：cisco 课应为 `cisco`（`ios` 也认），huawei 课应为 `vrp`；`bash` / `powershell` / `cmd` / `shell` 一律 blocker。主机提示符、回显这类非命令块用 `text`，只记 warning。
- 整门课一条本家提示符都没有；或某条已产出视频的命令块里没有任何本家提示符。
- 整门课没有进入配置/系统视图的命令（cisco `configure terminal`、huawei `system-view`）。

**warning（默认不阻断，`--strict` 时阻断）**

- 版本口径没出现：Cisco 接受 `dynamips c3725` 的 `IOS 12.4`（含 `show version` 里的 `Version 12.4(15)T14`）、`vIOS-L2` 的 `15.2`、`IOSv 15.2` 任一；华为只认 `VRP V300R022`。版本通常写在条目 brief 与课件规则里，幻灯片本身未必带，故只记 warning，不阻断，但**建议在 brief 里写明**。
- 关键命令不全（cisco 缺 `enable` / `show running-config` / `write memory`；huawei 缺 `display current-configuration` / `save` / `quit`）。
- 提示符只覆盖一部分（如只有 `<AR1>`/`[AR1]`，没有接口视图 `[AR1-GigabitEthernet0/0/0]`）。
- 提示符设备名不在本课约定内（brief 写 AR1/AR2/SW1/SW2，课件里却用 `<R1>`）。
- 环境口径提到 `eNSP` / `EVE-NG` / `Packet Tracer`（本项目统一 GNS3 2.2），或整门课没提 GNS3 2.2。
- 条目尚未产出；代码块没标语言，或用 `text` 兜底。

### 设计取舍

- **brief 只做辅助扫描**：条目 brief 里明确写着「不要出现 Cisco 的 show running-config、configure terminal…」这类反例，拿 brief 判跨厂商会全是误报。因此污染判定只扫已产出的课件（代码块 + 正文 + 旁白），brief 只用来判「未产出」状态、模拟器口径与版本口径。
- **平台自动判定只看标题与目标**：`auto` 命中 `华为|VRP|Huawei` 优先判 huawei，再判 `Cisco|IOS`；判不出直接退出 2，要求显式 `--platform`，不给错误答案。
- **提示符按形状判**：`SW1>`/`R1#`/`Router(config)#`、`<AR1>`/`[R1]`/`[R1-GigabitEthernet0/0/0]` 都算本家提示符（设备名另记 warning），避免「模型把设备名写成 R1 就整门课挂掉」的误杀。
- 脚本自包含（不 import 仓库内其它模块），方便 QA 单独拷走；与 `lab-baseline.mjs` 的约定一致：JSON 走 stdout，人读摘要走 stderr。
