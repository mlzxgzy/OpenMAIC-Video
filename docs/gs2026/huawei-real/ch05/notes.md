# ch05 采集说明（华为 VRP 真机）

- 采集时间：2026-11-28 14:39:03
- 设备 / console：AR1、CE1（EVE-NG 192.168.122.105，lab `gs2026-hw.unl`，CE1:32897 / AR1:32899）
- 步数（`# ` 步骤数）：32
- 命令报错数（Unrecognized/Wrong parameter/Incomplete/Invalid）：15
- failures.json 记录：10 条
- 采集工具：`scripts/gs2026/huawei-real/collect.py`（命令表 `chapters-v2.json`；单客户端 flock，避免与 captain 的 capture.py 抢占 console）

## 已知异常

已知异常 15 处：同 ch04 的 CE1 视图被踢问题（`mpls`/`peer`/`ipv4-family`/`ip binding` 等），AR1 段 MPLS LDP、VPNv4 邻居、`display mpls ldp peer` 均正常。

## 重采命令

```bash
python3 scripts/gs2026/huawei-real/collect.py --chapter 5 --out docs/gs2026/huawei-real
```
