# ch03 采集说明（华为 VRP 真机）

- 采集时间：2026-11-28 14:36:45
- 设备 / console：AR1（EVE-NG 192.168.122.105，lab `gs2026-hw.unl`，CE1:32897 / AR1:32899）
- 步数（`# ` 步骤数）：10
- 命令报错数（Unrecognized/Wrong parameter/Incomplete/Invalid）：0
- failures.json 记录：0 条
- 采集工具：`scripts/gs2026/huawei-real/collect.py`（命令表 `chapters-v2.json`；单客户端 flock，避免与 captain 的 capture.py 抢占 console）

## 已知异常

无异常，OSPF 邻居与路由表均真实回显。

## 重采命令

```bash
python3 scripts/gs2026/huawei-real/collect.py --chapter 3 --out docs/gs2026/huawei-real
```
