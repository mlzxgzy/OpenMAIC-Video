# ch04 采集说明（华为 VRP 真机）

- 采集时间：2026-11-28 14:36:50
- 设备 / console：AR1、CE1（EVE-NG 192.168.122.105，lab `gs2026-hw.unl`，CE1:32897 / AR1:32899）
- 步数（`# ` 步骤数）：25
- 命令报错数（Unrecognized/Wrong parameter/Incomplete/Invalid）：6
- failures.json 记录：7 条
- 采集工具：`scripts/gs2026/huawei-real/collect.py`（命令表 `chapters-v2.json`；单客户端 flock，避免与 captain 的 capture.py 抢占 console）

## 已知异常

已知异常 6 处：CE1 段被 console 空闲超时踢回用户视图后，`bgp`/`peer`/`router-id`/`ip address`/`network` 报 `Error: Unrecognized command found at '^' position.`（AR1 段全部正常）。`collect.py` 已加视图护栏（配置命令前自动补 `system-view`），下次重采可清零。

## 重采命令

```bash
python3 scripts/gs2026/huawei-real/collect.py --chapter 4 --out docs/gs2026/huawei-real
```
