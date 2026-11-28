# ch07 采集说明（华为 VRP 真机）

- 采集时间：2026-11-28 14:54:07
- 设备 / console：AR1、CE1（EVE-NG 192.168.122.105，lab `gs2026-hw.unl`，CE1:32897 / AR1:32899）
- 步数（`# ` 步骤数）：14
- 命令报错数（Unrecognized/Wrong parameter/Incomplete/Invalid）：1
- failures.json 记录：1 条
- 采集工具：`scripts/gs2026/huawei-real/collect.py`（命令表 `chapters-v2.json`；单客户端 flock，避免与 captain 的 capture.py 抢占 console）

## 已知异常

已知异常 1 处：AR1 `tracert 10.20.20.2` 因 trace 超时吞掉下一条命令首字符，导致 `ping -c 4 10.0.12.2` 显示为 `ing …` 并报 Unrecognized；captain 决定保留为已知项（渲染跳过），或用 `ping -c 4 10.20.20.2` 重采。

## 重采命令

```bash
python3 scripts/gs2026/huawei-real/collect.py --chapter 7 --out docs/gs2026/huawei-real
```
