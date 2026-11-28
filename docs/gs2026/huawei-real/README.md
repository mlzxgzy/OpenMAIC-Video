# 华为 M4 真机采集状态

采集命令表：`scripts/gs2026/huawei-real/chapters-v2.json`（按课程实际 7 章对齐）。
脚本：`scripts/gs2026/huawei-real/capture.py`。
设备：AR1（32899，自动进 `[AR1]`，admin/admin@123，AR1000V V300R022C00SPC100）；CE1（32897，`Password:`→admin@123，`<CE1>`，CE6800 V300R025C10SPC500，改完要 `commit`）。

| 章 | 课程标题 | 采集状态 | transcript | 截图 | 备注 |
|---|---|---|---|---|---|
| ch1 | VRP 基础与设备管理 | 完成（captain 采） | `ch01/transcript.txt` 7 步 | 待从成片抽帧 | save 已含配置生效提示 |
| ch2 | 交换技术 | 待采 | — | — | CE1+AR1，ACL/Trunk |
| ch3 | 路由基础 | 待采 | — | — | 静态/默认路由，无 OSPF |
| ch4 | 高级路由（BGP） | 待采 | — | — | AR1 65001 / CE1 65002 |
| ch5 | MPLS VPN | 待采 | — | — | AR1 PE1 + CE1 CE |
| ch6 | 高可靠与安全 | 待采 | — | — | VRRP/Eth-Trunk/ACL，不用 USG |
| ch7 | 综合排错 | 待采 | — | — | AR1+CE1 |

字幕与成片：`scripts/gs2026/terminal-video/render.mjs --transcript-dir docs/gs2026/huawei-real/chNN`。
