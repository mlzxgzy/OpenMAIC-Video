# ch02 采集说明（华为 VRP 真机）

- 采集时间：2026-11-28 14:34:26
- 设备 / console：CE1、AR1（EVE-NG 192.168.122.105，lab `gs2026-hw.unl`，CE1:32897 / AR1:32899）
- 步数（`# ` 步骤数）：30
- 命令报错数（Unrecognized/Wrong parameter/Incomplete/Invalid）：0
- failures.json 记录：0 条
- 采集工具：`scripts/gs2026/huawei-real/collect.py`（命令表 `chapters-v2.json`；单客户端 flock，避免与 captain 的 capture.py 抢占 console）

## 已知异常

CE1 段末尾的 `commit`/`return` 会触发 YunShan 提交确认与 console 重新登录，transcript 中保留了这段真实回显；`display mac-address` 前混入上一块 `display vlan` 的重复回显，属 console 回灌，不影响命令结果。

## 重采命令

```bash
python3 scripts/gs2026/huawei-real/collect.py --chapter 2 --out docs/gs2026/huawei-real
```
