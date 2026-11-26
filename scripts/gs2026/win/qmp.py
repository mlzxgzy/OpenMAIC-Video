#!/usr/bin/env python3
"""15047（Windows Server 2016）的 QMP 截图 / 键盘 / 鼠标驱动。

VM 信息（2026-11-26 实测）：
  - VMID 15047，PVE 主机 root@192.168.90.101（pve01），屏幕 1280x800
  - **没有网卡**（qm config 无 net0，QMP `info network` 为空）→ 没有 IP，RDP/445 都不可用，
    所有界面理解与操作截图必须走 QMP
  - 没有 guest agent（qm agent ping 无响应）；`ostype: win10`，WinSrv2016，界面为中文
  - 有 QEMU HID Tablet（绝对坐标）→ 可以按屏幕像素点击

设计：任何机器上运行本脚本都可以，默认通过 ssh 连到 pve01，用一段 python 桥把本进程的
stdin/stdout 接到 /var/run/qemu-server/<vmid>.qmp（QMP 是行分隔 JSON，桥即可）；
--socket 模式则直接在 PVE 上跑（不经过 ssh）。

用法（在仓库根目录执行）：

  # 截图（全黑时自动唤醒：轻微移动鼠标，必要时敲 ctrl；不要用 shift，它会切换中/英输入法）
  python3 scripts/gs2026/win/qmp.py shot /tmp/win.png

  # 键盘：组合键、文本
  python3 scripts/gs2026/win/qmp.py key esc
  python3 scripts/gs2026/win/qmp.py key win-r          # 打开“运行”
  python3 scripts/gs2026/win/qmp.py type notepad
  python3 scripts/gs2026/win/qmp.py key enter
  python3 scripts/gs2026/win/qmp.py type "Abc 123 !@#"

  # 鼠标：绝对坐标点击（必须先 shot 看清界面再点，别猜）
  python3 scripts/gs2026/win/qmp.py click 20 780        # 开始菜单
  python3 scripts/gs2026/win/qmp.py click 400 300 --double

  # 换机器 / 本机直连
  python3 scripts/gs2026/win/qmp.py --vmid 15047 --host root@192.168.90.101 shot /tmp/w.png
  ssh root@192.168.90.101 'python3 /root/bin/qmp.py --socket /var/run/qemu-server/15047.qmp shot /tmp/w.png'

安全约定：15047 只允许 QMP 截图/键鼠注入；做任何会改配置的操作前先 `qm snapshot 15047 <name>`。
"""

from __future__ import annotations

import argparse
import json
import os
import shlex
import socket
import struct
import subprocess
import sys
import time
import zlib

DEFAULT_HOST = os.environ.get("GS2026_PVE_HOST", "root@192.168.90.101")
DEFAULT_VMID = int(os.environ.get("GS2026_WIN_VMID", "15047"))
SOCKET_TMPL = "/var/run/qemu-server/{vmid}.qmp"
DEFAULT_SIZE = (1280, 800)  # 15047 实测；换 VM 用 --size 覆盖

# 在 PVE 上跑的小桥：stdin/stdout <-> QMP unix socket
BRIDGE = r"""
import socket, sys, threading
path = sys.argv[1]
s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
s.connect(path)

def pump():
    try:
        while True:
            data = s.recv(65536)
            if not data:
                break
            sys.stdout.buffer.write(data)
            sys.stdout.buffer.flush()
    except Exception:
        pass
    finally:
        sys.stdout.flush()
        os._exit(0)

import os
threading.Thread(target=pump, daemon=True).start()
try:
    for line in sys.stdin.buffer:
        s.sendall(line)
except Exception:
    pass
finally:
    try:
        s.shutdown(socket.SHUT_RDWR)
    except Exception:
        pass
    os._exit(0)
"""

# ---------------------------------------------------------------- QMP 客户端


class QmpError(RuntimeError):
    pass


class Qmp:
    def __init__(self, host: str | None, vmid: int, socket_path: str | None):
        self._id = 0
        self._proc = None
        self._hr = None
        self._hw = None
        if socket_path:
            sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            sock.connect(socket_path)
            self._reader = sock.makefile("rb")
            self._writer = sock.makefile("wb")
        else:
            sock_path = SOCKET_TMPL.format(vmid=vmid)
            # ssh 会把远端命令交给 shell，必须整体 quote，否则 -c 后面的脚本被拆散
            remote_cmd = f"python3 -u -c {shlex.quote(BRIDGE)} {shlex.quote(sock_path)}"
            self._proc = subprocess.Popen(
                [
                    "ssh",
                    "-o",
                    "BatchMode=yes",
                    "-o",
                    "StrictHostKeyChecking=no",
                    "-o",
                    "ConnectTimeout=8",
                    host or DEFAULT_HOST,
                    remote_cmd,
                ],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
            )
            self._reader = self._proc.stdout
            self._writer = self._proc.stdin
        greeting = self._read_json()
        if "QMP" not in greeting:
            raise QmpError(f"unexpected QMP greeting: {greeting!r}")
        self.cmd("qmp_capabilities")

    # -- 基础协议 ---------------------------------------------------------
    def _read_json(self) -> dict:
        assert self._reader is not None
        line = self._reader.readline()
        if not line:
            err = b""
            if self._proc is not None and self._proc.stderr is not None:
                try:
                    err = self._proc.stderr.read() or b""
                except Exception:
                    err = b""
            raise QmpError(f"QMP connection closed{(': ' + err.decode('utf-8', 'replace')) if err else ''}")
        return json.loads(line)

    def cmd(self, execute: str, arguments: dict | None = None, timeout: float = 20.0):
        self._id += 1
        my_id = self._id
        payload: dict = {"execute": execute, "id": my_id}
        if arguments:
            payload["arguments"] = arguments
        assert self._writer is not None
        self._writer.write((json.dumps(payload) + "\n").encode())
        self._writer.flush()
        deadline = time.time() + timeout
        while True:
            if time.time() > deadline:
                raise QmpError(f"timeout waiting for {execute}")
            obj = self._read_json()
            if obj.get("id") != my_id:
                continue  # 事件（如 RESET）或别的响应
            if "error" in obj:
                raise QmpError(f"{execute}: {obj['error']}")
            return obj.get("return")

    def hmp(self, command_line: str) -> str:
        out = self.cmd(
            "human-monitor-command",
            {"command-line": command_line},
        )
        text = out if isinstance(out, str) else ""
        if text.strip().lower().startswith("error") or "unknown command" in text.lower():
            raise QmpError(f"HMP failed: {command_line} -> {text!r}")
        return text

    # -- 截图 -------------------------------------------------------------
    def screendump(self, remote_path: str) -> None:
        self.hmp(f"screendump {remote_path}")

    def close(self) -> None:
        try:
            if self._writer:
                self._writer.close()
        except Exception:
            pass
        if self._proc is not None:
            try:
                self._proc.terminate()
                self._proc.wait(timeout=5)
            except Exception:
                self._proc.kill()


# ---------------------------------------------------------------- 远程文件


def _ssh(host: str | None, *args: str, binary: bool = False) -> bytes:
    proc = subprocess.run(
        [
            "ssh",
            "-o",
            "BatchMode=yes",
            "-o",
            "StrictHostKeyChecking=no",
            "-o",
            "ConnectTimeout=8",
            host or DEFAULT_HOST,
            *args,
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    if proc.returncode != 0:
        raise QmpError(f"ssh {' '.join(args)} failed: {proc.stderr.decode('utf-8', 'replace')[:400]}")
    return proc.stdout


def fetch_file(host: str | None, path: str) -> bytes:
    if host is None:
        with open(path, "rb") as fh:
            return fh.read()
    return _ssh(host, "cat", path, binary=True)


def remove_remote(host: str | None, path: str) -> None:
    try:
        if host is None:
            os.unlink(path)
        else:
            _ssh(host, "rm", "-f", path)
    except Exception:
        pass


# ---------------------------------------------------------------- PPM → PNG


def ppm_to_png(data: bytes) -> tuple[int, int, bytes]:
    if not data.startswith(b"P6"):
        raise QmpError("not a P6 PPM")
    idx = 0

    def token() -> bytes:
        nonlocal idx
        while idx < len(data) and data[idx : idx + 1].isspace():
            idx += 1
        start = idx
        while idx < len(data) and not data[idx : idx + 1].isspace():
            idx += 1
        return data[start:idx]

    magic = token()
    if magic != b"P6":
        raise QmpError(f"unsupported PPM magic {magic!r}")
    width = int(token())
    height = int(token())
    maxv = int(token())
    if maxv > 255:
        raise QmpError("16-bit PPM not supported")
    idx += 1  # 单个空白
    raw = data[idx : idx + width * height * 3]
    if len(raw) != width * height * 3:
        raise QmpError(f"truncated PPM: got {len(raw)} bytes")

    def chunk(tag: bytes, body: bytes) -> bytes:
        return (
            struct.pack(">I", len(body))
            + tag
            + body
            + struct.pack(">I", zlib.crc32(tag + body) & 0xFFFFFFFF)
        )

    rows = b"".join(b"\x00" + raw[y * width * 3 : (y + 1) * width * 3] for y in range(height))
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(rows, 6))
        + chunk(b"IEND", b"")
    )
    return width, height, png


# ---------------------------------------------------------------- 键盘映射

LETTERS = {chr(c): chr(c) for c in range(ord("a"), ord("z") + 1)}
DIGITS = {chr(c): chr(c) for c in range(ord("0"), ord("9") + 1)}
PUNCT = {
    "`": "grave_accent",
    "-": "minus",
    "=": "equal",
    "[": "bracket_left",
    "]": "bracket_right",
    "\\": "backslash",
    ";": "semicolon",
    "'": "apostrophe",
    ",": "comma",
    ".": "dot",
    "/": "slash",
    " ": "spc",
}
SHIFTED = {
    "!": "1",
    "@": "2",
    "#": "3",
    "$": "4",
    "%": "5",
    "^": "6",
    "&": "7",
    "*": "8",
    "(": "9",
    ")": "0",
    "_": "minus",
    "+": "equal",
    "{": "bracket_left",
    "}": "bracket_right",
    "|": "backslash",
    ":": "semicolon",
    '"': "apostrophe",
    "<": "comma",
    ">": "dot",
    "?": "slash",
    "~": "grave_accent",
}
NAMED_KEYS = {
    "enter": "ret",
    "return": "ret",
    "ret": "ret",
    "esc": "esc",
    "escape": "esc",
    "tab": "tab",
    "space": "spc",
    "spc": "spc",
    "backspace": "backspace",
    "delete": "delete",
    "del": "delete",
    "insert": "insert",
    "ins": "insert",
    "home": "home",
    "end": "end",
    "pageup": "pgup",
    "pgdn": "pgdn",
    "pagedown": "pgdn",
    "up": "up",
    "down": "down",
    "left": "left",
    "right": "right",
    "menu": "menu",
    "printscreen": "print",
    "pause": "pause",
    "capslock": "caps_lock",
    "numlock": "num_lock",
    "scrolllock": "scroll_lock",
    "win": "meta_l",
    "meta": "meta_l",
}
for _i in range(1, 13):
    NAMED_KEYS[f"f{_i}"] = f"f{_i}"
MODIFIER_ALIASES = {
    "ctrl": "ctrl",
    "control": "ctrl",
    "shift": "shift",
    "alt": "alt",
    "win": "meta_l",
    "meta": "meta_l",
}


def _qcode_for_char(ch: str) -> tuple[str, bool]:
    """返回 (qcode, 是否需要 shift)。中文等非 ASCII 字符无法用键盘注入。"""
    if ch in LETTERS:
        return LETTERS[ch], False
    if ch in DIGITS:
        return DIGITS[ch], False
    if ch in PUNCT:
        return PUNCT[ch], False
    if ch in SHIFTED:
        base = SHIFTED[ch]
        return (base if base in ("minus", "equal", "bracket_left", "bracket_right", "backslash", "semicolon", "apostrophe", "comma", "dot", "slash", "grave_accent") else base), True
    if ch.isupper() and ch.lower() in LETTERS:
        return ch.lower(), True
    raise QmpError(f"字符 {ch!r} 无法用 QEMU 键盘注入（只支持 ASCII）")


def _key_event(qcode: str, down: bool) -> dict:
    return {"type": "key", "data": {"down": down, "key": {"type": "qcode", "data": qcode}}}


def _release_mods(qmp: Qmp) -> None:
    """把可能卡住的修饰键全部抬起（input-send-event 与 HMP 混用时尤其需要）。"""
    events = [_key_event(m, False) for m in ("ctrl", "shift", "alt", "meta_l", "meta_r")]
    try:
        qmp.cmd("input-send-event", {"events": events}, timeout=10)
    except QmpError:
        pass


def _parse_combo(combo: str) -> tuple[list[str], str]:
    raw = (combo or "").strip()
    if not raw:
        raise QmpError("empty key combo")
    tokens = [raw] if len(raw) == 1 else [t for t in raw.split("-") if t]
    mods: list[str] = []
    base = None
    for tok in tokens:
        low = tok.lower()
        if low in MODIFIER_ALIASES:
            if tok is not tokens[-1]:
                mods.append(MODIFIER_ALIASES[low])
                continue
            # 裸修饰键（key shift / key ctrl）：当成一次轻敲
            base = MODIFIER_ALIASES[low]
            continue
        if low in NAMED_KEYS:
            base = NAMED_KEYS[low]
        elif tok in LETTERS or tok in DIGITS:
            base = tok
        elif len(tok) > 1 and tok.upper().startswith("F") and tok[1:].isdigit() and 1 <= int(tok[1:]) <= 12:
            base = f"f{int(tok[1:])}"
        else:
            raise QmpError(f"未知按键名 {tok!r}（用 --list-keys 看支持的名字）")
    if base is None:
        raise QmpError(f"无法解析组合键 {combo!r}")
    return mods, base


def send_key(qmp: Qmp, combo: str, repeat: int = 1, delay: float = 0.12) -> None:
    """按键/组合键。走 HMP `sendkey`：QEMU 自己保证按下-抬起的原子性，不会留下卡住的修饰键。

    HMP 的键名与 QKeyCode 同名（ret/esc/spc/tab/meta_l/minus/...），所以直接拼。
    """
    mods, base = _parse_combo(combo)
    spec = "-".join(mods + [base])
    for _ in range(max(1, repeat)):
        qmp.hmp(f"sendkey {spec}")
        if repeat > 1:
            time.sleep(delay)


def type_text(qmp: Qmp, text: str, delay: float = 0.02) -> None:
    """逐字符注入 ASCII 文本。

    一次 input-send-event 塞几十个字符会被 guest 丢掉一部分（实测 49 字符只进去 7 个），
    所以按字符发、字符之间留一点间隔——也顺便更像真人打字。
    """
    if not text:
        return
    unsupported = sorted({ch for ch in text if not ch.isascii()})
    if unsupported:
        raise QmpError(
            "只支持 ASCII 直接键入，这些字符无法注入: " + " ".join(repr(c) for c in unsupported)
        )
    _release_mods(qmp)
    for i, ch in enumerate(text):
        qcode, shift = _qcode_for_char(ch)
        if shift:
            events = [
                _key_event("shift", True),
                _key_event(qcode, True),
                _key_event(qcode, False),
                _key_event("shift", False),
            ]
        else:
            events = [_key_event(qcode, True), _key_event(qcode, False)]
        qmp.cmd("input-send-event", {"events": events}, timeout=30)
        if delay and i + 1 < len(text):
            time.sleep(delay)


def _abs_events(x: int, y: int, width: int, height: int) -> list[dict]:
    ax = max(0, min(32767, round(x * 32767 / max(1, width))))
    ay = max(0, min(32767, round(y * 32767 / max(1, height))))
    return [
        {"type": "abs", "data": {"axis": "x", "value": ax}},
        {"type": "abs", "data": {"axis": "y", "value": ay}},
    ]


def click(qmp: Qmp, x: int, y: int, size: tuple[int, int], button: str = "left", double: bool = False) -> None:
    _release_mods(qmp)
    qmp.cmd("input-send-event", {"events": _abs_events(x, y, size[0], size[1])})
    time.sleep(0.15)
    for i in range(2 if double else 1):
        if i:
            time.sleep(0.08)
        qmp.cmd(
            "input-send-event",
            {"events": [{"type": "btn", "data": {"down": True, "button": button}}]},
        )
        qmp.cmd(
            "input-send-event",
            {"events": [{"type": "btn", "data": {"down": False, "button": button}}]},
        )
    time.sleep(0.1)


def move(qmp: Qmp, x: int, y: int, size: tuple[int, int]) -> None:
    qmp.cmd("input-send-event", {"events": _abs_events(x, y, size[0], size[1])})


# ---------------------------------------------------------------- 子命令实现


def _looks_blank(ppm: bytes) -> bool:
    """Windows 息屏时 screendump 全黑；抽样 3 字节像素判断是否几乎全黑。"""
    head = ppm[:32]
    if b"255" not in head:
        return False
    body = ppm[-min(len(ppm) - 32, 3 * 4096 * 64) :]
    if not body:
        return False
    sample = body[::997]
    return sum(1 for b in sample if b > 8) / max(1, len(sample)) < 0.01


def do_shot(qmp: Qmp, host: str | None, vmid: int, out: str, wake: bool) -> tuple[int, int]:
    """截图。

    息屏时 screendump 全黑（实测 0% 非黑像素）。唤醒优先用鼠标轻微移动（不会点到任何东西、
    也不碰输入法），再退化为敲一次 ctrl。15047 上已经用 `powercfg /change monitor-timeout-ac 0`
    关掉息屏，正常情况下第一枪就是亮的。
    """
    remote = f"/tmp/qmp-shot-{vmid}-{os.getpid()}.ppm"
    ppm = b""
    for attempt in range(4 if wake else 1):
        if wake and attempt > 0:
            try:
                move(qmp, DEFAULT_SIZE[0] - 2, DEFAULT_SIZE[1] - 2, DEFAULT_SIZE)
                time.sleep(0.15)
                move(qmp, DEFAULT_SIZE[0] // 2, DEFAULT_SIZE[1] - 2, DEFAULT_SIZE)
            except QmpError:
                pass
            if attempt >= 2:  # 还黑就敲键（ctrl 不碰输入法、不触发菜单）
                try:
                    send_key(qmp, "ctrl")
                except QmpError:
                    pass
            time.sleep(0.8)
        qmp.screendump(remote)
        time.sleep(0.2)
        ppm = fetch_file(host, remote)
        if not wake or not _looks_blank(ppm):
            break
        print(f"qmp.py: 屏幕全黑（第 {attempt + 1} 次），再唤醒一次", file=sys.stderr)
    remove_remote(host, remote)
    width, height, png = ppm_to_png(ppm)
    with open(out, "wb") as fh:
        fh.write(png)
    return width, height


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="15047 Windows QMP 截图/键鼠驱动")
    parser.add_argument("--host", default=DEFAULT_HOST, help=f"PVE 主机（默认 {DEFAULT_HOST}）")
    parser.add_argument("--vmid", type=int, default=DEFAULT_VMID, help=f"VMID（默认 {DEFAULT_VMID}）")
    parser.add_argument("--socket", default=None, help="直接连 QMP socket（在 PVE 本机时用）")
    parser.add_argument("--size", default=f"{DEFAULT_SIZE[0]}x{DEFAULT_SIZE[1]}", help="屏幕像素 WxH，给 click 换算绝对坐标")
    sub = parser.add_subparsers(dest="command", required=True)

    p_shot = sub.add_parser("shot", help="screendump 截图为 PNG")
    p_shot.add_argument("out", help="本地输出 PNG 路径")
    p_shot.add_argument("--no-wake", action="store_true", help="不先敲 ctrl 唤醒息屏")
    p_shot.add_argument("--quiet", action="store_true")

    p_key = sub.add_parser("key", help="按组合键，如 esc / win-r / ctrl-alt-delete / f5")
    p_key.add_argument("combo")
    p_key.add_argument("--repeat", type=int, default=1)
    p_key.add_argument("--delay", type=float, default=0.12)

    p_type = sub.add_parser("type", help="键入 ASCII 文本")
    p_type.add_argument("text")
    p_type.add_argument("--delay", type=float, default=0.02, help="字符间隔秒（默认 0.02）")

    p_click = sub.add_parser("click", help="绝对坐标点击（像素，基于 shot 的截图）")
    p_click.add_argument("x", type=int)
    p_click.add_argument("y", type=int)
    p_click.add_argument("--button", default="left", choices=["left", "right", "middle"])
    p_click.add_argument("--double", action="store_true")

    p_move = sub.add_parser("move", help="移动鼠标到绝对坐标")
    p_move.add_argument("x", type=int)
    p_move.add_argument("y", type=int)

    sub.add_parser("list-keys", help="列出支持的按键名")

    args = parser.parse_args(argv)
    host = None if args.socket else args.host
    width, height = (int(v) for v in args.size.lower().split("x"))

    if args.command == "list-keys":
        names = sorted(set(NAMED_KEYS) | {"ctrl", "shift", "alt", "win"} | set(LETTERS) | set(DIGITS))
        print(" ".join(names))
        print("组合键写法：ctrl-alt-delete / win-r / alt-f4 / shift-f10")
        print("文本：type 只支持 ASCII（中文请用界面里的中文输入，或先复制到剪贴板再 ctrl-v）")
        return 0

    qmp = Qmp(host if not args.socket else None, args.vmid, args.socket)
    try:
        if args.command == "shot":
            w, h = do_shot(qmp, host, args.vmid, args.out, not args.no_wake)
            if not args.quiet:
                print(f"shot {args.out} {w}x{h}")
        elif args.command == "key":
            send_key(qmp, args.combo, repeat=args.repeat, delay=args.delay)
            print(f"key {args.combo}" + (f" x{args.repeat}" if args.repeat > 1 else ""))
        elif args.command == "type":
            type_text(qmp, args.text, delay=args.delay)
            print(f"type {len(args.text)} chars")
        elif args.command == "click":
            click(qmp, args.x, args.y, (width, height), button=args.button, double=args.double)
            print(f"click {args.x},{args.y} {args.button}{' double' if args.double else ''}")
        elif args.command == "move":
            move(qmp, args.x, args.y, (width, height))
            print(f"move {args.x},{args.y}")
        return 0
    finally:
        qmp.close()


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except QmpError as exc:
        print(f"qmp.py: {exc}", file=sys.stderr)
        sys.exit(2)
