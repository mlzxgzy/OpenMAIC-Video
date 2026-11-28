#!/usr/bin/env python3
"""按 chapters-v2.json 采集华为真机（EVE-NG）console 输出，写每章 transcript.txt。

与同目录 captain 版 capture.py 的分工：
  - capture.py：单设备、单条命令、需要人工先登录；
  - collect.py：整章、多设备、自带登录状态机（CE1 密码 / AR1 免登录）、
    `[Y/N]`、`[Y/N/C]`、Auto-Config 自动应答、CE 两阶段提交（自动补 commit）。

用法：
  python3 scripts/gs2026/huawei-real/collect.py --chapters 2,3 --out docs/gs2026/huawei-real
  python3 scripts/gs2026/huawei-real/collect.py --chapter 5 --only AR1
"""
import argparse
import json
import os
import re
import socket
import sys
import time

IAC, DONT, DO, WONT, WILL, SB, SE = 255, 254, 253, 252, 251, 250, 240

HOST = "192.168.122.105"
TENANT = 1
PASSWORD = "admin@123"
PASSWORDS = {"CE1": "admin@123", "AR1": "Huawei@2026"}
# tenant 1 下节点 id → 控制台端口
PORT_BY_DEVICE = {"CE1": 32897, "AR1": 32899}

CONFIG_HEADS = {
    "vlan", "interface", "port", "bgp", "router-id", "peer", "network", "mpls", "ip",
    "ospf", "acl", "rule", "sysname", "user-interface", "undo", "dot1q", "arp",
    "vrrp", "eth-trunk", "commit", "route-distinguisher", "vpn-target", "ip-binding",
}

ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07|\x1b[()][A-Za-z0-9]")
# 提示符必须以字母开头，避免把日志里的 [12] 误判成提示符
PROMPT = re.compile(r"(?:^|\r?\n)(<[A-Za-z][A-Za-z0-9_.-]*>|\[~?[*]?[A-Za-z][A-Za-z0-9_.-]*(?:-[^\]\r\n]*)?\])\s*$")


class Console:
    def __init__(self, name, host=HOST, port=None, timeout=6.0):
        self.name = name
        self.host = host
        self.port = port or PORT_BY_DEVICE[name]
        self.s = socket.create_connection((host, self.port), timeout=timeout)
        self.s.settimeout(0.5)
        self.buf = ""
        self.prompt = None
        self._pump(0.4)

    # ---- 底层 ----
    def _strip(self, data: bytes) -> str:
        out = bytearray()
        i = 0
        while i < len(data):
            b = data[i]
            if b == IAC and i + 1 < len(data):
                c = data[i + 1]
                if c in (DO, DONT, WILL, WONT):
                    if c == DO:
                        self.s.sendall(bytes([IAC, WONT, data[i + 2]]) if i + 2 < len(data) else bytes([IAC, WONT, 1]))
                    i += 3
                    continue
                if c == SB:
                    j = data.find(bytes([IAC, SE]), i + 2)
                    i = (j + 2) if j >= 0 else len(data)
                    continue
                i += 2
                continue
            out.append(b)
            i += 1
        return ANSI.sub("", out.decode("utf-8", "replace"))

    def _pump(self, seconds):
        end = time.time() + seconds
        while time.time() < end:
            try:
                d = self.s.recv(65536)
                if not d:
                    return
                self.buf += self._strip(d)
            except socket.timeout:
                pass

    def read_until(self, patterns, timeout=20.0, settle=1.0, max_bytes=400_000, since=None):
        """读到「since 之后出现匹配 patterns」或「静默 settle 秒」为止；返回（完整缓冲 / since 后的切片）。"""
        regs = [p if hasattr(p, "search") else re.compile(p) for p in patterns]
        if since is None:
            since = len(self.buf)
        last = time.time()
        end = time.time() + timeout
        while time.time() < end:
            try:
                d = self.s.recv(65536)
                if d:
                    self.buf += self._strip(d)
                    last = time.time()
                    seg = self.buf[since:]
                    if any(r.search(seg) for r in regs) and not re.search(
                            r"(Username|Password|Confirm password|\[Y/N/C?\]|\[y/n\])\s*:?\s*$", seg):
                        return self.buf
            except socket.timeout:
                if time.time() - last >= settle and len(self.buf) > since:
                    return self.buf
        return self.buf

    def mark(self):
        return len(self.buf)

    def text_since(self, pos):
        return self.buf[pos:]

    def send(self, cmd, timeout=60.0, settle=1.2):
        pos = len(self.buf)
        self.s.sendall((cmd + "\r").encode())
        self.read_until([PROMPT], timeout=timeout, settle=settle, since=pos)
        out = self.buf[pos:]
        # 交互式确认
        for _ in range(4):
            tail = out.replace("\r\n", "\n")
            if re.search(r"\[Y/N/C\]\s*:?\s*$", tail):
                self.s.sendall(b"Y\r")
                out += self.read_until([PROMPT], timeout=timeout, settle=settle)
                continue
            if re.search(r"\[Y/N\]\s*:?\s*$", tail):
                self.s.sendall(b"Y\r")
                out += self.read_until([r"successfully", r"\[Y/N\]", PROMPT], timeout=180, settle=1.2)
                out += self.read_until([PROMPT], timeout=120, settle=1.2)
                continue
            break
        m = PROMPT.search(out)
        if m:
            self.prompt = m.group(1)
        return out

    # ---- 登录 ----
    def login(self, retries=4):
        """登录状态机：CE1 只要 Password；AR1 要 Username/Password；偶尔出现 Please Press ENTER。"""
        for attempt in range(retries):
            self.s.sendall(b"\r")
            self.read_until([PROMPT, r"Username:", r"Password:", r"Please Press ENTER"], timeout=12, settle=1.0)
            for _ in range(60):
                tail = self.buf[-4000:].replace("\r\n", "\n")
                m = PROMPT.search(tail)
                if m and not re.search(r"(Username|Password):\s*$", tail):
                    self.prompt = m.group(1)
                    self.read_until([PROMPT], timeout=4, settle=0.6)
                    return True
                if "Please Press ENTER" in tail:
                    self.s.sendall(b"\r")
                elif re.search(r"Username:\s*$", tail):
                    self.s.sendall(b"admin\r")
                elif re.search(r"Password:\s*$", tail):
                    self.s.sendall((PASSWORDS.get(self.name, PASSWORD) + "\r").encode())
                elif re.search(r"Please retry after (\d+) seconds", tail):
                    wait = int(re.search(r"Please retry after (\d+) seconds", tail).group(1)) + 3
                    print(f"[{self.name}] 被限速，等 {wait}s", file=sys.stderr)
                    time.sleep(wait)
                elif re.search(r"Error: The password is invalid|Logged Fail!", tail):
                    self.s.sendall(b"\r")
                    time.sleep(3)
                self.read_until([PROMPT, r"Username:", r"Password:", r"Please Press ENTER"], timeout=10, settle=1.0)
            try:
                self.s.close()
            except OSError:
                pass
            time.sleep(4)
            self.s = socket.create_connection((self.host, self.port), timeout=10)
            self.s.settimeout(0.5)
            self.buf = ""
            print(f"[{self.name}] 重连（{attempt + 1}/{retries}）", file=sys.stderr)
        raise RuntimeError(f"{self.name} 登录失败")

    def close(self):
        try:
            self.s.close()
        except OSError:
            pass


def clean(text: str) -> str:
    t = text.replace("\r\n", "\n").replace("\r", "\n")
    t = re.sub(r"\n{3,}", "\n\n", t)
    return t.strip("\n")


def prepare(con, dev):
    """归一化到用户视图，关日志/分页，统一设备名。"""
    if "Auto-Config? [y/n]" in con.buf[-4000:]:
        con.s.sendall(b"y\r")
        con.read_until([PROMPT], timeout=60, settle=1.5)
        con.read_until([PROMPT], timeout=30, settle=1.2)
    if con.prompt and con.prompt.startswith("["):
        con.send("return", timeout=30)
    con.send("system-view", timeout=30)
    con.send(f"sysname {dev}", timeout=30)
    if dev.upper().startswith("CE"):
        con.send("user-interface console 0", timeout=30)
        con.send("screen-length 0", timeout=30)
        con.send("quit", timeout=30)
        for _ in range(4):
            out = con.send("commit", timeout=120)
            if "busy" not in out:
                break
            time.sleep(8)
    else:
        con.send("undo terminal monitor", timeout=30)
        con.send("undo terminal debugging", timeout=30)
    con.send("return", timeout=30)


def run_chapter(chpath, chapter, outdir, only=None, host=HOST):
    data = json.load(open(chpath))
    ch = next(c for c in data["chapters"] if c["chapter"] == chapter)
    lines = [
        f"# M4 第{chapter}章 {ch['title']} — 真机采集（EVE-NG / Huawei VRP）",
        f"# 采集时间：{time.strftime('%Y-%m-%d %H:%M:%S')}",
        f"# 目标：{'；'.join(ch['goals'])}",
        "",
    ]
    failures = []
    for dev, cmds in ch["devices"].items():
        if only and dev not in only:
            continue
        print(f"== 连接 {dev} …", file=sys.stderr)
        con = Console(dev, host=host)
        try:
            con.login()
            prepare(con, dev)
            lines.append(f"===== {dev}（console {host}:{con.port}）=====")
            for cmd, note in cmds:
                if dev.upper().startswith("CE") and "GigabitEthernet1/0/" in cmd:
                    cmd = cmd.replace("GigabitEthernet1/0/", "GE1/0/")
                    note = note + "（CE 真机接口名为 GE1/0/x）"
                # CE 会话可能被 console 超时踢回用户视图；配置命令前先补 system-view（不写进 transcript）
                if con.prompt and con.prompt.startswith("<") and cmd.split()[0] in CONFIG_HEADS:
                    try:
                        con.send("system-view", timeout=40)
                    except Exception:
                        pass
                print(f"[{dev}] $ {cmd}", file=sys.stderr)
                raw = con.send(cmd, timeout=300 if cmd.split()[0] in ("tracert", "ping") else 120)
                body = clean(raw)
                # 去掉回显的首行命令
                body = re.sub(r"^.*?" + re.escape(cmd) + r"\s*\n", "", body, count=1)
                lines.append(f"# {note}")
                lines.append(cmd)
                lines.append(body)
                lines.append("")
                errbody = "\n".join(l for l in body.splitlines() if not re.match(r"^\s*[\^*()a-zA-Z]+down", l) and not l.startswith("(l):") and not l.startswith("(s):"))
                if re.search(r"% ?Error|Error: |Wrong parameter|Unrecognized command|Incomplete command|Invalid input|^\s*\^", errbody, re.M):
                    failures.append({"device": dev, "command": cmd, "error": "device reported error"})
            if con.prompt and con.prompt.startswith("[~"):
                raw = con.send("commit", timeout=120)
                time.sleep(5)
                # commit 有时被吞掉，退回用户视图时会提示「是否提交」，答 Y 即真正提交
                if con.prompt and con.prompt.startswith("[~"):
                    raw += con.send("return", timeout=120)
                    raw += con.read_until([PROMPT], timeout=90, settle=1.5)
                time.sleep(3)
                lines.append("# 提交配置（YunShan 两阶段提交：commit 后返回用户视图，若提示未提交则答 Y）")
                lines.append("commit")
                lines.append(clean(raw))
                lines.append("")
            lines.append(f"===== {dev} 结束 =====")
            lines.append("")
        finally:
            con.close()
    d = os.path.join(outdir, f"ch{chapter:02d}")
    os.makedirs(d, exist_ok=True)
    txt = "\n".join(lines).rstrip() + "\n"
    open(os.path.join(d, "transcript.txt"), "w").write(txt)
    if failures:
        json.dump(failures, open(os.path.join(d, "failures.json"), "w"), ensure_ascii=False, indent=2)
    elif os.path.exists(os.path.join(d, "failures.json")):
        os.remove(os.path.join(d, "failures.json"))
    print(f"[collect] 写出 {d}/transcript.txt（{len(txt.splitlines())} 行，失败 {len(failures)} 条）", file=sys.stderr)
    return failures


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--chapters", default="")
    ap.add_argument("--chapter", type=int, default=0)
    ap.add_argument("--chapters-file", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "chapters-v2.json"))
    ap.add_argument("--out", default="docs/gs2026/huawei-real")
    ap.add_argument("--only", default="")
    ap.add_argument("--host", default=HOST)
    a = ap.parse_args()
    chapters = [a.chapter] if a.chapter else [int(x) for x in a.chapters.split(",") if x.strip()]
    only = [x for x in a.only.split(",") if x] or None
    all_fail = {}
    for c in chapters:
        all_fail[c] = run_chapter(a.chapters_file, c, a.out, only, a.host)
    if any(all_fail.values()):
        print(json.dumps(all_fail, ensure_ascii=False, indent=2), file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
