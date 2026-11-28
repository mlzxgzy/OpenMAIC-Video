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

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", required=True)
    ap.add_argument("--port", type=int, required=True)
    ap.add_argument("--prompt", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--command", action="append", required=True)
    ap.add_argument("--settle", type=float, default=1.6)
    ap.add_argument("--pre", action="append", default=[], help="commands sent first (not recorded)")
    a = ap.parse_args()

    c = Console(a.host, a.port)
    prompt = a.prompt
    for pre in a.pre:
        raw = c.send(pre)
        prompt = detect_prompt(clean(raw), prompt)
    blocks = []
    for cmd in a.command:
        out = clean(c.send(cmd, a.settle), cmd)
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
