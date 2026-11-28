# ch06 采集说明（华为 VRP 真机）

- 采集时间：2026-11-28 14:40:56
- 设备 / console：AR1、CE1（EVE-NG 192.168.122.105，lab `gs2026-hw.unl`，CE1:32897 / AR1:32899）
- 步数（`# ` 步骤数）：22
- 命令报错数（Unrecognized/Wrong parameter/Incomplete/Invalid）：2
- failures.json 记录：2 条
- 采集工具：`scripts/gs2026/huawei-real/collect.py`（命令表 `chapters-v2.json`；单客户端 flock，避免与 captain 的 capture.py 抢占 console）

## 已知异常

已知异常 2 处：`acl number 3000` 前混入上一块 `system-view` 残字（`ystem-view`），以及 CE1 `display interface Eth-Trunk 1` 报 `Wrong parameter`（CE 用 `display eth-trunk 1` 才正确，transcript 前一条已成功）。

## 重采命令

```bash
python3 scripts/gs2026/huawei-real/collect.py --chapter 6 --out docs/gs2026/huawei-real
```
