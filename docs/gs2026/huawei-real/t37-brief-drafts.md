# t37 讲解重做：真机口径 brief 草稿（待 captain 确认，未 PATCH）

生成时间：2026-11-28 14:3x　作者：win-producer　用途：t37 讲解重做 5 条（3.1/3.2/4.1/4.2/7.1）+ 1.1/1.2 抽检记录

---

## 0. 真机环境事实（本轮所有草稿共用，2026-11-28 实测）

| 项 | 事实 |
| --- | --- |
| AR1 | Huawei **AR1000V**，**VRP 5.170 (V300R022C00SPC100)**；提示符 `<AR1>` / `[AR1]` / `[AR1-GigabitEthernet0/0/0]` |
| CE1 | Huawei **CE6800（YunShan V300R025）**；提示符 `[~CE1]`（候选配置）/`[*CE1]`（已改未提交）/`[CE1]`；改完 **`commit`** 提交，再 **`save`** 落盘；接口名 `GigabitEthernet1/0/1`（缩写 GE1/0/1） |
| 互联 | **10.0.12.0/24**：AR1 GE0/0/0 = 10.0.12.1/24，CE1 GE1/0/1 = 10.0.12.2/24 |
| 管理 | 192.168.10.0/24（PC/终端侧） |
| BGP | AS **65001**（AR1）↔ AS **65002**（CE1），EBGP |
| 禁用口径 | 192.168.12.0/24、AR6120、S5735、AR2、SW1/SW2、GNS3 2.2、Cisco/IOS、eNSP、EVE-NG |

`display version` 首行必须逐字为：
```
VRP (R) software, Version 5.170 (AR1000V V300R022C00SPC100)
```
`display ip interface brief` 才含 IP 列；`display interface brief` 只有 PHY/Protocol/InUti/OutUti/inErrors/outErrors。

---

## 1. 抽检记录（captain 已重做的 1.1 / 1.2）

### 1.1 设备登录与 VRP 命令行基础 — `stage-ps7mYxIdYEmi`，成片 `1.1 …-2.mp4` 363s

✅ 已带真机口径：p4 代码块 `VRP (R) software, Version 5.170 (AR1000V V300R022C00SPC100)`；旁白「Version 5.170 对应 AR1000V V300R022」；提示符 `<AR1>`/`[AR1]`/`[AR1-GigabitEthernet0/0/0]`；无 Cisco/IOS/GNS3/eNSP/Linux 字样。

发现（建议记 P2，不必现在返工）：
1. p7 `display interface brief` 的示例回显是编造的：`GE0/0/0  up  up  10.0.12.1/24` —— 真机该命令不显示 IP，IP 只在 `display ip interface brief`；建议下一轮 PATCH 时把这行改成 `display ip interface brief` 的回显或删掉 IP 列。
2. p6 掩码写 `255.255.255.0`，真机 transcript 用 `24`（两者等价，仅与素材不一致）。
3. p5 `sysname AR1_New` 后提示符变 `<AR1_New>`，而其余页用 `<AR1>`；教学可接受，但若统一成不设备名会更贴真机。

### 1.2 配置文件管理与 FTP/TFTP 备份恢复 — `stage-lpBSbP4KEKC9`，成片 `1.2 …-2.mp4` 409s

⚠️ **未带真机口径（P2，建议返工一条）**：
- 全文 **AR1000V 0 次、5.170 0 次**（只有 V300R022 6 次）。
- p8 任务自评正文与旁白仍写「VRP V300R022 版本及 **AR6120/S5735** 设备环境」「在 VRP V300R022 和 AR6120 或 S5735 环境下完成」——与本轮真机口径（AR1000V + CE6800）冲突，属旧口径残留。
- 无 Cisco/IOS/GNS3/eNSP/Linux 字样（这点合格）。

建议：PATCH 该 brief 已含真机段（captain 已加），重做后模型应改写 p8；若不想重跑，可就地 PUT 把 p8 两处 `AR6120/S5735` → `AR1000V`，但旁白音频会与文字不一致，故更稳妥是 redo + force 出片（约 5 + 4 分钟）。

---

## 2. 待重做 5 条：拟 PATCH 的 brief 文本（草稿，等确认）

对每条：**替换**现有「实验环境…版本口径…设备名固定用…」那一段（旧口径 AR1/AR2+SW1/SW2、192.168.12.0/24、GNS3 2.2、AR6120/S5735），**追加**「真机口径」一段；目标/覆盖/关键命令的其余部分保持不变（只在命令示例上换地址与设备名）。以下给出「替换段」+「真机段」+「命令示例」。

### 2.1 3.1 IP 编址与直连路由 — `item-x625mdy2XTyk`（现 brief 983 字）

替换段：
> 实验环境（真机）：AR1 为华为 AR1000V（VRP 5.170，V300R022C00SPC100），CE1 为华为 CE6800（YunShan V300R025，配置后用 commit 提交、save 保存）；两台设备通过 10.0.12.0/24 互联（AR1 GigabitEthernet0/0/0 = 10.0.12.1，CE1 GigabitEthernet1/0/1 = 10.0.12.2），管理网段 192.168.10.0/24。设备名固定用 AR1/CE1，不要改成 R1/SW1 之类的名字；不要出现 192.168.12.0/24、AR6120、S5735、GNS3。

真机段：
> 真机口径（2026-11-28 实测）：提示符写 <AR1>/[AR1]/[AR1-GigabitEthernet0/0/0]，CE1 写 [CE1]/[CE1-GigabitEthernet1/0/1]（CE 视图前带 * 或 ~ 表示未提交/候选配置，执行 commit 后变 [CE1]）；接口地址示例用 10.0.12.1/24 与 10.0.12.2/24；display ip interface brief 的回显要含 Interface/PHY/Protocol/IP Address 列，display ip routing-table 的直连路由 Protocol 为 Direct、Preference 0。

命令示例（课件代码块按此写）：
```
<AR1> system-view
[AR1] interface GigabitEthernet0/0/0
[AR1-GigabitEthernet0/0/0] ip address 10.0.12.1 24
[AR1-GigabitEthernet0/0/0] quit
[AR1] interface GigabitEthernet1/0/1        # 演示 CE1 侧三层口
[CE1] interface GigabitEthernet1/0/1
[CE1-GigabitEthernet1/0/1] undo portswitch
[CE1-GigabitEthernet1/0/1] ip address 10.0.12.2 24
[CE1-GigabitEthernet1/0/1] commit
<AR1> display ip interface brief
<AR1> display ip routing-table
<AR1> display arp
<AR1> ping -c 4 10.0.12.2
```

### 2.2 3.2 静态路由与默认路由 — `item-eG7O3TNKcGl4`（现 brief 1061 字）

替换段/真机段同 2.1（设备与提示符一致，去掉「CE1 三层口」说明）。

命令示例：
```
[AR1] ip route-static 10.20.20.0 24 10.0.12.2
[AR1] ip route-static 0.0.0.0 0 10.0.12.2
[AR1] ip route-static 10.20.20.0 24 10.0.12.2 preference 70
<AR1> display ip routing-table
<AR1> display ip routing-table protocol static
<AR1> tracert 10.20.20.2
```

### 2.3 4.1 BGP 邻居建立与路由宣告 — `item-V-elIyPgLR2V`（现 brief 1280 字）

替换段：同 2.1，另加「BGP 用 AS65001（AR1）与 AS65002（CE1）建立 EBGP 邻居」。

命令示例：
```
[AR1] bgp 65001
[AR1-bgp] router-id 10.0.12.1
[AR1-bgp] peer 10.0.12.2 as-number 65002
[AR1-bgp] ipv4-family unicast
[AR1-bgp-af-ipv4] network 10.1.1.0 24
[AR1-bgp-af-ipv4] peer 10.0.12.2 next-hop-local
[CE1] bgp 65002
[CE1-bgp] peer 10.0.12.1 as-number 65001
[CE1-bgp] ipv4-family unicast
[CE1-bgp-af-ipv4] network 10.20.20.0 24
[CE1-bgp-af-ipv4] commit
<AR1> display bgp peer
<AR1> display bgp routing-table
```
判断点：`display bgp peer` 的 `State` 为 `Established`、`Up/Down` 有计时；`display bgp routing-table` 的 `Status` `*>` 表示有效最优。

### 2.4 4.2 路由策略：ACL、ip-prefix 与 route-policy — `item-Wp5vIXq_H-Gz`（现 brief 1308 字）

替换段/真机段同 2.1 + BGP AS 口径。

命令示例：
```
[AR1] acl number 2000
[AR1-acl-basic-2000] rule 5 permit source 10.20.20.0 0.0.0.255
[AR1-acl-basic-2000] quit
[AR1] ip ip-prefix p1 permit 10.20.20.0 24
[AR1] route-policy rp1 permit node 10
[AR1-route-policy] if-match ip-prefix p1
[AR1-route-policy] apply cost 200
[AR1-route-policy] quit
[AR1] bgp 65001
[AR1-bgp] ipv4-family unicast
[AR1-bgp-af-ipv4] peer 10.0.12.2 route-policy rp1 export
<AR1> display ip ip-prefix
<AR1> display route-policy
<AR1> display bgp routing-table
```

### 2.5 7.1 display 系列排错命令 — `item-EJ-4nQL5VyBX`（现 brief 1231 字）

替换段：同 2.1，并注明「排错对象是 AR1（AR1000V）与 CE1（CE6800）互联链路」。

命令示例：
```
<AR1> display interface GigabitEthernet0/0/0
<AR1> display ip interface brief
<AR1> display arp
[CE1] display mac-address
<AR1> display ip routing-table
<AR1> display logbuffer
<AR1> display cpu-usage
<AR1> display memory-usage
[CE1] display alarm
```
判断点：接口计数 `inErrors/outErrors/crc` 是否增长；`display arp` 是否学到对端 10.0.12.2；`display logbuffer` 里是否有链路 down 记录。

---

## 3. 执行顺序（确认后）

1. PATCH 5 条 brief（保留原目标/覆盖段，仅换环境/版本段 + 追加真机段）；
2. 逐条 `POST /api/courses/course-hJi404zu6I0T/items/{id}/redo`（共享槽 FIFO，一次最多 2 条在跑）；
3. 等 producing → ready 后跑 `check-deck --chapter` 与 `code-rects.sh`，确认提示符/语言/几何；
4. force 出片 5 条（`.tmp/t14-export.mjs` 模式），登记 videoFileName/durationSeconds；
5. 报 captain：新 stageId、片长、sha256、抽帧 3 张/章。
