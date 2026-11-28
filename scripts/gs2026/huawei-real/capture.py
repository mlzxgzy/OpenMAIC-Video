#!/usr/bin/env python3
"""Capture Huawei VRP console output into a transcript file.

Usage: capture.py --host 192.168.122.105 --port 32899 --prompt '<AR1>' \
  --out docs/gs2026/huawei-real/ch01/transcript.txt --command 'display version' ...

Reads the telnet console (strips IAC), sends each command, waits until the
console is quiet, then writes prompt/command/output blocks. Handles the
save [Y/N] confirmation by sending Y.
"""
import argparse, re, socket, sys, time

IAC, DONT, DO, WONT, WILL, SB, SE = 255, 254, 253, 252, 251, 250, 240

class Console:
    def __init__(self, host, port, timeout=6.0):
        self.s = socket.create_connection((host, port), timeout=timeout)
        self.s.settimeout(0.4)
        self.buf = ""
        self.send_negotiation = False
        self._pump(0.5)

    def _strip(self, data: bytes) -> str:
        out = bytearray(); i = 0
        while i < len(data):
            b = data[i]
            if b == IAC and i + 1 < len(data):
                c = data[i + 1]
                if c in (DO, DONT, WILL, WONT):
                    i += 3; continue
                if c == SB:
                    j = data.find(bytes([IAC, SE]), i + 2)
                    i = (j + 2) if j >= 0 else len(data); continue
                i += 2; continue
            out.append(b); i += 1
        return out.decode("utf-8", "replace")

    def _pump(self, seconds):
        end = time.time() + seconds
        while time.time() < end:
            try:
                d = self.s.recv(16384)
                if not d:
                    return
                self.buf += self._strip(d)
            except socket.timeout:
                pass

    def send(self, text, settle=1.2):
        self.buf = ""
        self.s.sendall((text + "\r\n").encode())
        self._pump(settle)
        # keep reading until quiet for 0.8s
        while True:
            before = len(self.buf)
            self._pump(0.8)
            if len(self.buf) == before:
                break
        return self.buf

    def wait_prompt(self, timeout=90.0, settle=1.0):
        """等到控制台出现提示符（<AR1> / [AR1] / <CE1>）再开始发命令，避免盲发被对话吞掉。"""
        deadline = time.time() + timeout
        while time.time() < deadline:
            self._pump(settle)
            for line in self.buf.replace("\r\n", "\n").split("\n"):
                if PROMPT_RE.match(line.strip()):
                    return line.strip()
        return None

    def handle_password_change(self, old_password, new_password, rounds=6):
        """首登/过期改密对话：Y → Old password → New password → Confirm password。"""
        for _ in range(rounds):
            text = self.buf.replace("\r\n", "\n")
            if re.search(r"needs to be changed.*\[Y/N\]\s*:?\s*$", text) or re.search(r"Change now\? \[Y/N\]\s*:?\s*$", text):
                self.send("Y", 1.2)
                continue
            if re.search(r"Old password:\s*$", text):
                self.send(old_password or "", 1.2)
                continue
            if re.search(r"(New password|Confirm password|Confirm):\s*$", text):
                self.send(new_password or old_password or "", 1.2)
                continue
            if re.search(r"(Username|Password):\s*$", text):
                return False
            if PROMPT_RE.search(text.strip().split("\n")[-1].strip()):
                return True
        return True

    def close(self):
        try:
            self.s.close()
        except OSError:
            pass

PROMPT_RE = re.compile(r"^(<[^>]+>|\[[^\]]+\])\s*$")

def detect_prompt(text: str, fallback: str) -> str:
    found = None
    for line in text.split("\n"):
        m = PROMPT_RE.match(line.strip())
        if m:
            found = m.group(1)
    return found or fallback

def dedupe_prompts(text: str) -> str:
    lines = text.split("\n")
    out = []
    for line in lines:
        if out and line.strip() and line == out[-1] and PROMPT_RE.match(line.strip()):
            continue
        out.append(line)
    return "\n".join(out)

def clean(out: str, command: str = "") -> str:
    out = re.sub(r"\x1b\][^\x07]*\x07", "", out)
    out = re.sub(r"\x1b\[[0-9;?]*[A-Za-z]", "", out)
    out = out.replace("\r\n", "\n").replace("\r", "\n")
    lines = [line.rstrip() for line in out.split("\n")]
    # drop the device echo of the command (first non-empty line equal to command)
    for i, line in enumerate(lines):
        if line.strip() == command:
            lines = lines[i+1:]
            break
    return dedupe_prompts("\n".join(lines).strip("\n"))

def acquire_lock(port):
    """同一 console 端口只允许一个采集进程，防止多个脚本互相打断污染 transcript。"""
    import fcntl, os
    path = f"/tmp/gs2026-capture-{port}.lock"
    fh = open(path, "w")
    try:
        fcntl.flock(fh, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        print(f"[capture] 端口 {port} 已被另一个采集进程占用（{path}），先确认没有别的脚本在跑", file=sys.stderr)
        raise SystemExit(3)
    fh.write(str(os.getpid()))
    fh.flush()
    return fh


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", required=True)
    ap.add_argument("--port", type=int, required=True)
    ap.add_argument("--prompt", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--command", action="append", required=True)
    ap.add_argument("--settle", type=float, default=1.6)
    ap.add_argument("--pre", action="append", default=[], help="commands sent first (not recorded)")
    ap.add_argument("--username", default=None, help="console username if a Username: prompt appears")
    ap.add_argument("--password", default=None, help="console password if a Password: prompt appears")
    ap.add_argument("--new-password", default=None, help="new password when the device asks to change an expired one")
    ap.add_argument("--no-lock", action="store_true", help="skip the per-port exclusive lock (not recommended)")
    ap.add_argument("--wait-prompt", type=float, default=90.0, help="seconds to wait for the console prompt before sending anything")
    a = ap.parse_args()

    lock = None if a.no_lock else acquire_lock(a.port)
    c = Console(a.host, a.port)
    if a.username or a.password:
        for _ in range(4):
            if "Username:" in c.buf and a.username:
                c.send(a.username, 1.5); c._pump(1.5)
            if "Password:" in c.buf and a.password:
                c.send(a.password, 1.5); c._pump(1.5)
            if "Username:" not in c.buf and "Password:" not in c.buf:
                break
            time.sleep(0.5)
    c.handle_password_change(a.password, a.new_password or a.password)
    seen = c.wait_prompt(a.wait_prompt)
    if not seen:
        print(f"[capture] 端口 {a.port} 等了 {a.wait_prompt:.0f}s 仍没有提示符，可能不是登录状态或被别的客户端打断", file=sys.stderr)
        raise SystemExit(2)
    prompt = seen or a.prompt
    for pre in a.pre:
        raw = c.send(pre)
        prompt = detect_prompt(clean(raw), prompt)
    blocks = []
    for cmd in a.command:
        raw = c.send(cmd, a.settle)
        echoes = len(re.findall(r"(?:^|\r\n)" + re.escape(cmd) + r"\s*(?:\r\n|$)", raw))
        if echoes > 1:
            print(f"[capture] 警告：命令回显出现 {echoes} 次，疑似有其他客户端同时连在 {a.port} 上", file=sys.stderr)
        out = clean(raw, cmd)
        if cmd.strip() == "save":
            c.send("y", 2.0)
            c._pump(8.0)
            for _ in range(6):
                before = len(c.buf)
                c._pump(0.8)
                if len(c.buf) == before:
                    break
            confirm = clean(c.buf)
            out = (out + "\n" + confirm).strip("\n")
        blocks.append(f"{prompt}{cmd}\n{out}".rstrip())
        prompt = detect_prompt(out, prompt)
    c.close()
    import os
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(a.out, "w") as fh:
        fh.write("\n\n".join(blocks) + "\n")
    print(f"wrote {a.out} ({sum(len(b) for b in blocks)} chars, {len(blocks)} steps)")

if __name__ == "__main__":
    main()
