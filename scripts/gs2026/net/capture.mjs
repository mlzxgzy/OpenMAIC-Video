#!/usr/bin/env node
// GS2026 网络实验环境 CLI 采集器
//
// 用法：
//   node scripts/gs2026/net/capture.mjs --spec scripts/gs2026/net/examples/min-mixed.json --out docs/gs2026/net-captures
//   node scripts/gs2026/net/capture.mjs --spec ... --no-start   # 拓扑已在运行时跳过启动
//   node scripts/gs2026/net/capture.mjs --stop-only --lab gs2026-min
//
// 设计：
//   1. 通过 SSH 调 EVE-NG 的 unl_wrapper 启动/停止 lab（-T tenant -F labfile）
//   2. 对每个节点用 telnet 连 EVE 控制台端口（32768 + 128*tenant + nodeId）
//   3. 按 spec 的 steps 逐条发命令、抓输出，容错处理 Cisco 初始配置对话 / 华为首次设账号
//   4. 输出 transcript.json（给操作片/课件复用）+ transcript.txt（人读）+ meta.json（版本口径）
//
// 纯 Node 内置模块，无第三方依赖。

import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';

const DEFAULT_HOST = process.env.EVE_HOST || 'root@192.168.122.105';
const DEFAULT_EVE_PASSWORD = process.env.EVE_PASSWORD || 'eve';
const LAB_DIR = '/opt/unetlab/labs';

function log(...args) {
  console.log('[capture]', ...args);
}

function parseArgs(argv) {
  const args = { out: 'docs/gs2026/net-captures', host: DEFAULT_HOST };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--spec') args.spec = argv[++i];
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--host') args.host = argv[++i];
    else if (a === '--lab') args.lab = argv[++i];
    else if (a === '--no-start') args.noStart = true;
    else if (a === '--keep') args.keep = true;
    else if (a === '--stop-only') args.stopOnly = true;
    else if (a === '--verbose') args.verbose = true;
  }
  return args;
}

function ssh(host, command, { input, timeout = 600000 } = {}) {
  const sshArgs = [
    '-o', 'StrictHostKeyChecking=no',
    '-o', 'UserKnownHostsFile=/dev/null',
    '-o', 'LogLevel=ERROR',
    host,
    command,
  ];
  const out = execFileSync('sshpass', ['-p', DEFAULT_EVE_PASSWORD, 'ssh', ...sshArgs], {
    input,
    timeout,
    maxBuffer: 32 * 1024 * 1024,
    encoding: 'utf8',
  });
  return out;
}

function labFileFor(lab) {
  return `${LAB_DIR}/${lab}.unl`;
}

function startLab(host, lab, tenant) {
  log(`starting lab ${lab} (tenant ${tenant})`);
  const out = ssh(host, `/opt/unetlab/wrappers/unl_wrapper -a start -T ${tenant} -F ${labFileFor(lab)} 2>&1 | tail -20`);
  return out;
}

function stopLab(host, lab, tenant) {
  log(`stopping lab ${lab} (tenant ${tenant})`);
  // -a stop 幂等：不存在也返回 0
  return ssh(host, `/opt/unetlab/wrappers/unl_wrapper -a stop -T ${tenant} -F ${labFileFor(lab)} >/dev/null 2>&1; echo stopped`);
}

function stripAnsi(text) {
  return text
    .replace(/\x1b\][^\x07]*\x07/g, '')
    .replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '')
    .replace(/[\x00-\x08\x0b-\x1f]/g, '');
}

class Console {
  constructor({ node, port, host }) {
    this.node = node;
    this.port = port;
    this.host = host;
    this.raw = '';
    this.pos = 0;
    this.socket = null;
  }

  async connect(timeoutMs = 120000) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      try {
        await new Promise((resolve, reject) => {
          const s = net.createConnection({ host: '127.0.0.1', port: this.port });
          s.once('connect', () => {
            this.socket = s;
            s.on('data', (chunk) => this.onData(chunk));
            resolve();
          });
          s.once('error', reject);
          s.setTimeout(0);
        });
        return this;
      } catch (err) {
        if (Date.now() > deadline) throw new Error(`${this.node}: console ${this.port} 无法连接: ${err.message}`);
        await sleep(1000);
      }
    }
  }

  onData(chunk) {
    this.raw += chunk.toString('utf8');
  }

  pump(ms = 800) {
    const start = Date.now();
    while (Date.now() - start < ms) {
      // busy-wait 让 socket data 事件进来
      // （Node 单线程 + 事件循环，用 await sleep 更合适；见 pumpAsync）
      const now = Date.now();
      if (now - start > ms) break;
      break;
    }
    return this.consumeNew();
  }

  async pumpAsync(ms = 800) {
    await sleep(ms);
    return this.consumeNew();
  }

  consumeNew() {
    const cleaned = stripAnsi(this.raw);
    const fresh = cleaned.slice(this.pos);
    this.pos = cleaned.length;
    return fresh;
  }

  async send(line, waitMs = 800) {
    this.socket.write(`${line}\r\n`);
    return this.pumpAsync(waitMs);
  }

  async waitFor(pattern, timeoutMs = 90000) {
    const re = pattern instanceof RegExp ? pattern : new RegExp(pattern);
    const deadline = Date.now() + timeoutMs;
    let acc = '';
    while (Date.now() < deadline) {
      acc = (acc + (await this.pumpAsync(500))).slice(-8000);
      if (re.test(acc)) return true;
    }
    return false;
  }

  lastScreen(n = 600) {
    return stripAnsi(this.raw).slice(-n);
  }

  close() {
    try {
      this.socket?.destroy();
    } catch {
      /* noop */
    }
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// Cisco 节点：处理初始配置对话，进 enable
async function ensureCiscoPrompt(console, node) {
  let answeredNo = 0;
  let lastSentAt = 0;
  let sentReturn = 0;
  for (let i = 0; i < 60; i++) {
    await console.pumpAsync(1200);
    const screen = console.lastScreen(400);
    if (/initial configuration dialog/i.test(screen) && answeredNo < 6 && Date.now() - lastSentAt > 2500) {
      log(`${node}: 初始配置对话 → 回答 no`);
      await console.send('no', 2500);
      answeredNo += 1;
      lastSentAt = Date.now();
      continue;
    }
    if (/Press RETURN to get started/i.test(screen) && sentReturn < 6 && Date.now() - lastSentAt > 2500) {
      log(`${node}: Press RETURN → 回车`);
      await console.send('', 2500);
      sentReturn += 1;
      lastSentAt = Date.now();
      continue;
    }
    if (/[A-Za-z0-9_.-]+[>#]\s*$/.test(screen)) {
      log(`${node}: prompt ready`);
      return;
    }
    if (Date.now() - lastSentAt > 4000) {
      await console.send('', 700);
      lastSentAt = Date.now();
    }
  }
  log(`${node}: prompt 未在预期时间内出现，继续执行（结果可能失败）`);
}

async function ensureHuaweiPrompt(console, node, credentials) {
  const { username = 'admin', password = 'Huawei@123' } = credentials || {};
  let phase = 'init';
  let lastSentAt = 0;
  const deadline = Date.now() + 300000;
  while (Date.now() < deadline) {
    await console.pumpAsync(1500);
    const screen = console.lastScreen(260);
    if (Date.now() - lastSentAt < 2500) continue;
    if (/New Username:/i.test(screen)) {
      await console.send(username, 1500);
      lastSentAt = Date.now();
      continue;
    }
    if (/Confirm password:/i.test(screen)) {
      await console.send(password, 1500);
      lastSentAt = Date.now();
      continue;
    }
    if (/Password:\s*$/m.test(screen) && phase === 'init') {
      await console.send(password, 1500);
      lastSentAt = Date.now();
      continue;
    }
    if (/Configuration console exit/i.test(screen)) {
      log(`${node}: 账号已建立，重连控制台`);
      console.close();
      await sleep(3000);
      await console.connect(60000);
      phase = 'login';
      lastSentAt = Date.now();
      continue;
    }
    if (phase === 'login' && /Username:\s*$/i.test(screen)) {
      await console.send(username, 1500);
      lastSentAt = Date.now();
      continue;
    }
    if (phase === 'login' && /Password:\s*$/i.test(screen)) {
      await console.send(password, 2000);
      lastSentAt = Date.now();
      continue;
    }
    if (/[<[]\S+[>\]]\s*$/.test(screen)) {
      log(`${node}: 已进入 VRP 视图`);
      return;
    }
  }
  log(`${node}: 未确认 VRP 提示符，继续执行`);
}

// 建立本地→EVE-NG 的端口转发（EVE 的控制台端口只监听在本机）
function openTunnel(host, port, extraPorts = []) {
  const args = [
    '-o', 'StrictHostKeyChecking=no',
    '-o', 'UserKnownHostsFile=/dev/null',
    '-o', 'LogLevel=ERROR',
    '-o', 'ExitOnForwardFailure=yes',
    '-N',
    ...(port ? ['-L', `${port}:127.0.0.1:${port}`] : []),
    ...extraPorts.flatMap((p) => ['-L', `${p}:127.0.0.1:${p}`]),
    host,
  ];
  const child = spawn('sshpass', ['-p', DEFAULT_EVE_PASSWORD, 'ssh', ...args], {
    stdio: 'ignore',
    detached: false,
  });
  return child;
}

function waitForPort(host, port, timeoutMs = 120000) {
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

async function runSpec(spec, args) {
  const outDir = path.resolve(args.out);
  fs.mkdirSync(outDir, { recursive: true });

  const tenant = spec.tenant ?? 0;
  if (!args.noStart) {
    const startOut = startLab(args.host, spec.lab, tenant);
    if (args.verbose) console.log(startOut);
  }

  const consoles = new Map();
  const transcript = { lab: spec.lab, tenant, startedAt: new Date().toISOString(), nodes: {}, steps: [], meta: {} };

  const ports = spec.nodes.map((n) => n.port);
  const tunnel = ports.length ? openTunnel(args.host, ports[0], ports.slice(1)) : null;
  const tunnelExit = new Promise((resolve) => tunnel?.once('exit', resolve));

  try {
    // 等节点控制台端口就绪（经端口转发）
    for (const node of spec.nodes) {
      if (tunnel) await waitForPort('127.0.0.1', node.port, node.readyTimeoutMs ?? 180000);
      const c = new Console({ node: node.name, port: node.port, host: args.host });
      await c.connect(node.readyTimeoutMs ?? 180000);
      consoles.set(node.name, c);
      if (node.kind === 'huawei') await ensureHuaweiPrompt(c, node.name, node.login);
      else await ensureCiscoPrompt(c, node.name);
    }

    for (const step of spec.steps) {
      const c = consoles.get(step.node);
      if (!c) throw new Error(`step 引用了未知节点: ${step.node}`);
      const output = [];
      for (const cmd of step.commands) {
        await c.send(cmd, step.waitMs ?? 800);
        if (step.collect !== false) {
          const capture = await c.pumpAsync(step.settleMs ?? 2500);
          output.push({ command: cmd, output: capture });
        }
      }
      transcript.steps.push({ node: step.node, caption: step.caption, output });
      log(`step: ${step.node} · ${step.caption || step.commands[0]}`);
    }

    // 版本元数据（课件口径）
    for (const node of spec.nodes) {
      const c = consoles.get(node.name);
      const cmd = node.versionCommand || (node.kind === 'huawei' ? 'display version' : 'show version | include IOS');
      const out = await c.send(cmd, 5000);
      transcript.meta[node.name] = { versionCommand: cmd, version: stripAnsi(out).trim().slice(0, 2000) };
      transcript.nodes[node.name] = { kind: node.kind, port: node.port, model: node.model || null };
    }

    // 每节点完整 console 记录
    for (const [name, c] of consoles) {
      transcript.consoleLogs = transcript.consoleLogs || {};
      transcript.consoleLogs[name] = stripAnsi(c.raw);
    }
  } finally {
    for (const c of consoles.values()) c.close();
    if (tunnel) tunnel.kill('SIGTERM');
    await Promise.race([tunnelExit, sleep(2000)]);
    if (!args.keep) await stopLab(args.host, spec.lab, tenant);
    transcript.finishedAt = new Date().toISOString();
    fs.writeFileSync(path.join(outDir, 'transcript.json'), JSON.stringify(transcript, null, 2));
    const txt = Object.entries(transcript.consoleLogs || {})
      .map(([name, body]) => `===== ${name} =====\n${body}`)
      .join('\n\n');
    fs.writeFileSync(path.join(outDir, 'transcript.txt'), txt);
    fs.writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify(transcript.meta, null, 2));
    log(`输出: ${outDir}/{transcript.json,transcript.txt,meta.json}`);
  }
  return transcript;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.stopOnly) {
    if (!args.lab) throw new Error('--stop-only 需要 --lab');
    stopLab(args.host, args.lab, 0);
    return;
  }
  if (!args.spec) throw new Error('需要 --spec <spec.json>');
  const spec = JSON.parse(fs.readFileSync(path.resolve(args.spec), 'utf8'));
  spec.nodes.forEach((n, idx) => {
    if (n.port == null) n.port = 32768 + 128 * (spec.tenant ?? 0) + (idx + 1);
  });
  await runSpec(spec, args);
}

main().catch((err) => {
  console.error('[capture] ERROR', err);
  process.exit(1);
});
