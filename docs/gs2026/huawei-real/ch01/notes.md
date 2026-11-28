# ch01 采集说明（华为 VRP 真机）

- 采集时间：n/a
- 设备 / console：见 transcript 分节（EVE-NG 192.168.122.105，lab `gs2026-hw.unl`，CE1:32897 / AR1:32899）
- 步数（`# ` 步骤数）：0
- 命令报错数（Unrecognized/Wrong parameter/Incomplete/Invalid）：0
- failures.json 记录：0 条
- 采集工具：`scripts/gs2026/huawei-real/collect.py`（命令表 `chapters-v2.json`；单客户端 flock，避免与 captain 的 capture.py 抢占 console）

## 已知异常

本章 transcript 由 captain 采集，66 行，未改动。

## 重采命令

```bash
python3 scripts/gs2026/huawei-real/collect.py --chapter 1 --out docs/gs2026/huawei-real
```
