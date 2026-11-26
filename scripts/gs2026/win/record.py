#!/usr/bin/env python3
"""按 spec 驱动 15047 的 QMP 键鼠并抓帧（Windows M1 操作片采集器）。

    python3 scripts/gs2026/win/record.py \
        --spec scripts/gs2026/win/chapter1-lab.json \
        --work .tmp/winvids/ch1

spec 结构：

    {
      "chapter": 1,
      "title": "第1章 系统部署与基础环境",
      "steps": [
        {
          "caption": "打开服务器管理器",
          "narration": "……",
          "actions": [
            {"type": "key", "key": "win-r"},
            {"type": "type", "text": "servermanager"},
            {"type": "key", "key": "ret"},
            {"type": "sleep", "seconds": 2.5},
            {"type": "shot"}
          ]
        }
      ]
    }

动作类型：key / type / click / move / sleep / shot / log。
每次 shot 落一张 PNG（`<work>/frames/ch<NN>-s<KK>-<n>.png`），并写入 `<work>/frames.json`。

整个录制期间只用一条 QMP 连接（比逐次 spawn qmp.py 快一个数量级）。
跑之前确认 15047 处于预期界面；录制中途不要动它。
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "scripts/gs2026/win"))
import qmp  # noqa: E402


def parse_args(argv: list[str]) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="15047 Windows 操作片采集器")
    p.add_argument("--spec", required=True, help="章节 spec JSON")
    p.add_argument("--work", required=True, help="工作目录（帧与 frames.json 落这里）")
    p.add_argument("--host", default=qmp.DEFAULT_HOST)
    p.add_argument("--vmid", type=int, default=qmp.DEFAULT_VMID)
    p.add_argument("--socket", default=None, help="直连 QMP socket（在 PVE 上跑时用）")
    p.add_argument("--width", type=int, default=1280)
    p.add_argument("--height", type=int, default=800)
    p.add_argument("--only", default="", help="只录指定步骤，如 3 或 3,5（调试用）")
    p.add_argument("--keep", action="store_true", help="保留已有帧（默认清空 work）")
    return p.parse_args(argv)


def main(argv: list[str]) -> int:
    args = parse_args(argv)
    spec = json.loads(Path(args.spec).read_text(encoding="utf-8"))
    chapter = spec.get("chapter")
    steps = spec.get("steps") or []
    if not steps:
        print("spec 里没有 steps", file=sys.stderr)
        return 2

    only = {int(x) for x in args.only.replace(" ", "").split(",") if x} if args.only else None

    work = Path(args.work)
    frames_dir = work / "frames"
    if not args.keep:
        for old in frames_dir.glob("*.png"):
            old.unlink()
    frames_dir.mkdir(parents=True, exist_ok=True)

    size = (args.width, args.height)
    conn = qmp.Qmp(args.host if not args.socket else None, args.vmid, args.socket)
    manifest = {
        "chapter": chapter,
        "title": spec.get("title", ""),
        "badge": spec.get("badge", "GS2026 · Windows Server 2016"),
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "steps": [],
    }
    ok = True
    try:
        for act in spec.get("reset") or []:
            print(f"= 复位 {act.get('type')} {act.get('text') or act.get('key') or ''}", file=sys.stderr)
            run_action(conn, act, None, args, size)
        for idx, step in enumerate(steps, start=1):
            if only and idx not in only:
                # 跳过时仍要执行动作，保证界面状态连续
                for act in step.get("actions", []):
                    run_action(conn, act, None, args, size)
                continue
            print(f"== 步骤 {idx}/{len(steps)}  {step.get('caption', '')}", file=sys.stderr)
            frames: list[str] = []
            step_start = time.time()
            for act in step.get("actions", []):
                try:
                    run_action(conn, act, frames, args, size, frames_dir=frames_dir, chapter=chapter, step=idx)
                except Exception as exc:  # noqa: BLE001
                    print(f"   动作失败 {act}: {exc}", file=sys.stderr)
                    ok = False
            manifest["steps"].append(
                {
                    "index": idx,
                    "caption": step.get("caption", ""),
                    "narration": step.get("narration", ""),
                    "frames": frames,
                    "seconds": round(time.time() - step_start, 2),
                }
            )
            print(f"   {len(frames)} 帧，用时 {time.time() - step_start:.1f}s", file=sys.stderr)
    finally:
        conn.close()

    (work / "frames.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    total = sum(len(s["frames"]) for s in manifest["steps"])
    print(f"完成：{len(manifest['steps'])} 步 / {total} 帧 → {work / 'frames.json'}", file=sys.stderr)
    return 0 if ok else 1


def run_action(conn, act, frames, args, size, frames_dir=None, chapter=0, step=0):
    kind = act.get("type")
    if kind == "key":
        qmp.send_key(conn, act["key"], int(act.get("repeat", 1)), float(act.get("delay", 0.12)))
    elif kind == "type":
        qmp.type_text(conn, act["text"], float(act.get("delay", 0.02)))
    elif kind == "click":
        qmp.click(conn, int(act["x"]), int(act["y"]), size, act.get("button", "left"), bool(act.get("double")))
    elif kind == "move":
        qmp.move(conn, int(act["x"]), int(act["y"]), size)
    elif kind == "sleep":
        time.sleep(float(act.get("seconds", 1.0)))
    elif kind == "wait":
        time.sleep(float(act.get("seconds", 1.0)))
    elif kind == "run":
        # Win+R 执行一条命令（用于复位状态，例如删除旧账号/目录）
        qmp.send_key(conn, "win-r")
        time.sleep(0.8)
        qmp.type_text(conn, act["text"], 0.02)
        time.sleep(0.2)
        qmp.send_key(conn, "ret")
        time.sleep(float(act.get("seconds", 1.2)))
    elif kind == "shot":
        if frames is None:
            return
        n = len(frames) + 1
        out = Path(frames_dir) / f"ch{chapter:02d}-s{step:02d}-{n}.png"
        qmp.do_shot(conn, args.host if not args.socket else None, args.vmid, str(out), wake=True)
        frames.append(str(out))
    elif kind == "log":
        print(f"   · {act.get('text', '')}", file=sys.stderr)
    else:
        raise SystemExit(f"未知动作 {kind}")


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
