#!/usr/bin/env node
// GS2026 网络实验环境 CLI 采集器（EVE-NG）
//
// 用法：
//   node scripts/gs2026/net/capture.mjs --spec scripts/gs2026/net/examples/cisco-ospf.json --out docs/gs2026/net-captures/cisco-ospf
//   node scripts/gs2026/net/capture.mjs --spec ... --no-start     # 拓扑已在跑
//   node scripts/gs2026/net/capture.mjs --lab gs2026-min --stop-only
//
// 关键点（均已实测）：
//   - EVE 控制台端口只监听在 EVE 本机，必须 ssh -N -L 转发到本地
//   - 控制台是 telnet：必须先做 IAC 协商（否则 FF FB .. 字节会喂给设备）
//   - 命令一律以 \r 发送，且每条命令「先等提示符空闲 → 发 → 再等提示符」，
//     否则命令会在初始配置对话/上一个输出未结束时被吞掉（表现为 % Invalid input）
//   - c3725 首启的初始配置对话只答一次 no，再等 Press RETURN → 回车 → Router>
//   - AR1K 首登三段提示（New Username / Password / Confirm password）必须逐段等提示再发
//
// 纯 Node 内置模块，无第三方依赖。

import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';

const DEFAULT_HOST = process.env.EVE_HOST || 'root@192.168.122.105';
const EVE_PASSWORD = process.env.EVE_PASSWORD || 'eve';
const LAB_DIR = '/opt/unetlab/labs';
const IAC = 255;
const DO = 253, DONT = 254, WILL = 251, WONT = 252, SB = 250, SE = 240;

const log = (...args) => console.log('[capture]', ...args);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
  const args = { out: 'docs/gs2026/net-captures', host: DEFAULT_HOST };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--spec') args.spec = argv[++i];
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--host') args.host = argv[++i];
    else if (a === '--lab') args.lab = argv[++i];
    else if (a === '--tenant') args.tenant = Number(argv[++i]);
    else if (a === '--no-start') args.noStart = true;
    else if (a === '--keep') args.keep = true;
    else if (a === '--stop-only') args.stopOnly = true;
    else if (a === '--verbose') args.verbose = true;
  }
  return args;
}

function ssh(host, command, { input, timeout = 600000 } = {}) {
  const out = execFileSync(
    'sshpass',
    ['-p', EVE_PASSWORD, 'ssh', '-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=/dev/null', '-o', 'LogLevel=ERROR', host, command],
    { input, timeout, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8' },
  );
  return out;
}

const labFile = (lab) => `${LAB_DIR}/${lab}.unl`;

function startLab(host, lab, tenant) {
  log(`start lab ${lab} (tenant ${tenant})`);
  return ssh(host, `/opt/unetlab/wrappers/unl_wrapper -a start -T ${tenant} -F ${labFile(lab)} 2>&1 | tail -5`);
}

function stopLab(host, lab, tenant) {
  log(`stop lab ${lab} (tenant ${tenant})`);
  ssh(host, `/opt/unetlab/wrappers/unl_wrapper -a stop -T ${tenant} -F ${labFile(lab)} >/dev/null 2>&1; echo stopped`);
}

// ---------- telnet 控制台 ----------

function stripTelnet(buf) {
  const out = [];
  let i = 0;
  while (i < buf.length) {
    const b = buf[i];
    if (b === IAC) {
      const c = buf[i + 1];
      if (c === SB) {
        const end = buf.indexOf(Buffer.from([IAC, SE]), i);
        i = end >= 0 ? end + 2 : buf.length;
        continue;
      }
      i += c === DO || c === DONT || c === WILL || c === WONT ? 3 : 2;
      continue;
    }
    if (b < 32 && b !== 10 && b !== 13) {
      i += 1;
      continue;
    }
    out.push(b);
    i += 1;
  }
  return Buffer.from(out).toString('utf8');
}

class TelnetConsole {
  constructor({ name, port }) {
    this.name = name;
    this.port = port;
    this.raw = Buffer.alloc(0);
    this.socket = null;
    this.promptRe = /[A-Za-z0-9_.-]+[>#]\s*$|[\])]\s*$/;
  }

  async connect(timeoutMs = 180000) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      try {
        await new Promise((resolve, reject) => {
          const s = net.createConnection({ host: '127.0.0.1', port: this.port });
          s.once('connect', () => {
            this.socket = s;
            s.on('data', (chunk) => {
              this.raw = Buffer.concat([this.raw, chunk]);
              this.negotiate(chunk);
            });
            resolve();
          });
          s.once('error', reject);
        });
        this.text = () => stripTelnet(this.raw);
        return this;
      } catch (err) {
        if (Date.now() > deadline) throw new Error(`${this.name}: console ${this.port} 连不上: ${err.message}`);
        await sleep(1000);
      }
    }
  }

  negotiate(chunk) {
    for (let i = 0; i < chunk.length - 1; i++) {
      if (chunk[i] !== IAC) continue;
      const c = chunk[i + 1];
      if ((c === DO || c === WILL) && i + 2 < chunk.length) {
        const reply = c === DO ? WONT : DONT;
        this.socket?.write(Buffer.from([IAC, reply, chunk[i + 2]]));
        i += 2;
      }
    }
  }

  screen(n = 3000) {
    return this.text().slice(-n);
  }

  async pump(ms = 500) {
    await sleep(ms);
    return this.screen();
  }

  async waitFor(re, timeoutMs = 60000, pollMs = 400) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (re.test(this.screen())) return true;
      await sleep(pollMs);
    }
    return false;
  }

  async idle(quietMs = 500, timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    let lastLen = -1;
    let quietSince = Date.now();
    while (Date.now() < deadline) {
      const len = this.raw.length;
      if (len !== lastLen) {
        lastLen = len;
        quietSince = Date.now();
      } else if (Date.now() - quietSince >= quietMs) {
        return true;
      }
      await sleep(100);
    }
    return false;
  }

  async waitPrompt(timeoutMs = 60000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const screen = this.screen(1200);
      const lines = screen.trimEnd().split(/\r?\n/);
      const last = (lines.at(-1) || '').trim();
      if (/[A-Za-z0-9_.-]+[>#]$/.test(last) || /^[\[<].+[\]>]$/.test(last) || /[>#]$/.test(last) && !/%/.test(last)) {
        return last;
      }
      await sleep(300);
    }
    return null;
  }

  // 发一条命令：先等提示符，发 \r，再等到提示符；遇到 Password: 依次盐入 enable 口令
  async command(line, { settleMs = 500, timeoutMs = 60000, passwords = [] } = {}) {
    await this.waitPrompt(30000);
    this.socket.write(`${line}\r`);
    await sleep(settleMs);
    let used = 0;
    const deadline = Date.now() + timeoutMs;
    let prompt = null;
    while (Date.now() < deadline) {
      const tail = this.screen(600);
      if (used < passwords.length && /Password:\s*$/m.test(tail)) {
        this.socket.write(`${passwords[used]}\r`);
        used += 1;
        await sleep(600);
        continue;
      }
      prompt = await this.waitPrompt(Math.min(5000, deadline - Date.now()));
      if (prompt) break;
    }
    const text = this.screen(4000);
    return { command: line, output: text, prompt };
  }

  async sendRaw(line) {
    this.socket.write(`${line}\r`);
  }

  close() {
    try {
      this.socket?.destroy();
    } catch {
      /* noop */
    }
  }
}

// ---------- 设备就绪 ----------

async function ensureCiscoPrompt(c, name) {
  let answeredNo = 0;
  let sentReturn = 0;
  for (let i = 0; i < 300; i++) {
    const screen = c.screen(600);
    if (/\[yes\/no\]:/.test(screen) && answeredNo < 1) {
      log(`${name}: 初始配置对话 → no`);
      await c.sendRaw('no');
      answeredNo += 1;
      await sleep(1500);
      continue;
    }
    if (/Press RETURN to get started/i.test(screen) && sentReturn < 1) {
      log(`${name}: Press RETURN → 回车`);
      await c.sendRaw('');
      sentReturn += 1;
      await sleep(1500);
      continue;
    }
    if (/[A-Za-z0-9_.-]+>\s*$/.test(screen)) {
      log(`${name}: 提示符就绪 Router>`);
      return true;
    }
    if (/[A-Za-z0-9_.-]+#\s*$/.test(screen)) return true;
    await sleep(500);
  }
  log(`${name}: 未等到提示符`);
  return false;
}

async function ensureHuaweiPrompt(c, name, credentials) {
  const { username = 'admin', password = 'Huawei@123' } = credentials || {};
  let lastAction = 0;
  const deadline = Date.now() + 240000;
  while (Date.now() < deadline) {
    const screen = c.screen(400);
    const now = Date.now();
    if (now - lastAction < 1200) {
      await sleep(300);
      continue;
    }
    if (/New Username:/.test(screen)) {
      await c.sendRaw(username);
      log(`${name}: New Username → ${username}`);
      lastAction = now;
      await sleep(1200);
      continue;
    }
    if (/Confirm password:/.test(screen)) {
      await c.sendRaw(password);
      log(`${name}: Confirm password`);
      lastAction = now;
      await sleep(1200);
      continue;
    }
    if (/^Password:\s*$/m.test(screen)) {
      await c.sendRaw(password);
      log(`${name}: Password`);
      lastAction = now;
      await sleep(1200);
      continue;
    }
    if (/Configuration console exit/i.test(screen)) {
      log(`${name}: 账号已建立，重连走登录`);
      c.close();
      await sleep(4000);
      await c.connect(60000);
      lastAction = Date.now();
      await sleep(2000);
      continue;
    }
    if (/Username:\s*$/i.test(screen)) {
      await c.sendRaw(username);
      log(`${name}: 登录用户名`);
      lastAction = now;
      await sleep(1200);
      continue;
    }
    if (/[>\]]\s*$/.test(screen) && /(<|\[)/.test(screen.slice(-120))) {
      log(`${name}: 已进入 VRP 视图`);
      return true;
    }
    if (/New passwords are different|password length must/i.test(screen)) {
      log(`${name}: 首登失败提示 → 需要重来`);
      return false;
    }
    await sleep(400);
  }
  return false;
}

// ---------- 端口转发 ----------

function openTunnel(host, ports) {
  const child = spawn(
    'sshpass',
    [
      '-p', EVE_PASSWORD,
      'ssh', '-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=/dev/null',
      '-o', 'LogLevel=ERROR', '-o', 'ExitOnForwardFailure=yes', '-N',
      ...ports.flatMap((p) => ['-L', `${p}:127.0.0.1:${p}`]),
      host,
    ],
    { stdio: 'ignore' },
  );
  return child;
}

function waitForPort(port, timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const s = net.createConnection({ host: '127.0.0.1', port });
      s.once('connect', () => {
        s.destroy();
        resolve();
      });
      s.once('error', () => {
        s.destroy();
        if (Date.now() > deadline) reject(new Error(`端口 ${port} 未就绪`));
        else setTimeout(attempt, 1000);
      });
    };
    attempt();
  });
}

// ---------- 主流程 ----------

async function runSpec(spec, args) {
  const outDir = path.resolve(args.out);
  fs.mkdirSync(outDir, { recursive: true });
  const tenant = spec.tenant ?? args.tenant ?? 0;
  if (!args.noStart) startLab(args.host, spec.lab, tenant);

  const ports = spec.nodes.map((n) => n.port);
  const tunnel = openTunnel(args.host, ports);
  const transcript = { lab: spec.lab, tenant, title: spec.title, startedAt: new Date().toISOString(), nodes: {}, steps: [], meta: {} };
  const consoles = new Map();
  const passwordsByNode = new Map(spec.nodes.map((n) => [n.name, n.passwords ?? spec.passwords ?? []]));

  try {
    for (const node of spec.nodes) {
      await waitForPort(node.port, node.readyTimeoutMs ?? 240000);
      const c = new TelnetConsole({ name: node.name, port: node.port });
      await c.connect(node.readyTimeoutMs ?? 240000);
      consoles.set(node.name, c);
      const ok = node.kind === 'huawei'
        ? await ensureHuaweiPrompt(c, node.name, node.login)
        : await ensureCiscoPrompt(c, node.name);
      transcript.nodes[node.name] = { kind: node.kind, port: node.port, ready: ok, model: node.model || null };
      if (!ok) log(`${node.name}: 未确认提示符，后续命令可能失败`);
      // 关分页：长输出（show logging / show tech-support）会触发 --More--，不关会把后续命令吞掉
      if (node.kind !== 'huawei') await c.command('terminal length 0', { settleMs: 300, timeoutMs: 15000 });
      else await c.command('screen-length 0 temporary', { settleMs: 300, timeoutMs: 15000 });
    }

    for (const step of spec.steps) {
      const c = consoles.get(step.node);
      if (!c) throw new Error(`未知节点: ${step.node}`);
      const results = [];
      for (const cmd of step.commands) {
        const nodePasswords = passwordsByNode.get(step.node) ?? [];
        const needPassword = /^enable\b/i.test(cmd.trim()) ? nodePasswords : [];
        const r = await c.command(cmd, { settleMs: step.settleMs ?? 500, timeoutMs: step.timeoutMs ?? 60000, passwords: needPassword });
        results.push(r);
        log(`${step.node}$ ${cmd} → ${r.prompt ?? 'no-prompt'}`);
      }
      transcript.steps.push({ node: step.node, caption: step.caption, results });
    }

    for (const node of spec.nodes) {
      const c = consoles.get(node.name);
      const cmd = node.versionCommand || (node.kind === 'huawei' ? 'display version' : 'show version | include IOS');
      const r = await c.command(cmd, { settleMs: 800, timeoutMs: 60000 });
      transcript.meta[node.name] = { versionCommand: cmd, raw: r.output.slice(-1500) };
    }
  } finally {
    for (const [name, c] of consoles) {
      transcript.consoleLogs = transcript.consoleLogs || {};
      transcript.consoleLogs[name] = stripTelnet(c.raw);
      c.close();
    }
    tunnel.kill('SIGTERM');
    // 先落盘再收 lab：收 lab（unl_wrapper）偶尔会挂住，若先 stop 会把已抓到的输出一起卡死丢掉
    transcript.finishedAt = new Date().toISOString();
    fs.writeFileSync(path.join(outDir, 'transcript.json'), JSON.stringify(transcript, null, 2));
    fs.writeFileSync(
      path.join(outDir, 'transcript.txt'),
      Object.entries(transcript.consoleLogs || {}).map(([n, b]) => `===== ${n} =====\n${b}`).join('\n\n'),
    );
    fs.writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify(transcript.meta, null, 2));
    log(`输出 ${outDir}/{transcript.json,transcript.txt,meta.json}`);
    if (!args.keep) {
      try {
        stopLab(args.host, spec.lab, tenant);
      } catch (err) {
        log(`stopLab 失败（输出已保存，可手工 stop）：${err.message}`);
      }
    }
  }
  return transcript;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.stopOnly) {
    if (!args.lab) throw new Error('--stop-only 需要 --lab');
    stopLab(args.host, args.lab, args.tenant ?? 0);
    return;
  }
  if (!args.spec) throw new Error('需要 --spec <spec.json>');
  const spec = JSON.parse(fs.readFileSync(path.resolve(args.spec), 'utf8'));
  const tenant = spec.tenant ?? 0;
  spec.nodes.forEach((n, idx) => {
    if (n.port == null) n.port = 32768 + 128 * tenant + (idx + 1);
  });
  await runSpec(spec, args);
}

main().catch((err) => {
  console.error('[capture] ERROR', err);
  process.exit(1);
});
