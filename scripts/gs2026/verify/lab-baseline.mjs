#!/usr/bin/env node
/**
 * lab-baseline.mjs —— 15048 Linux 实验环境基线校验（QA / 出片前自检）
 *
 * 一次 ssh 收集事实，按 docs/gs2026/09-基础设施.md §2.2 的基线表逐条断言，
 * 输出机器可读 JSON（默认 stdout；--out 同时落盘），人类摘要写 stderr。
 *
 *   node scripts/gs2026/verify/lab-baseline.mjs
 *   node scripts/gs2026/verify/lab-baseline.mjs --out /tmp/lab-baseline.json
 *   node scripts/gs2026/verify/lab-baseline.mjs --host root@10.0.0.21 --allow-fail
 *
 * 退出码：0 全部通过（或 --allow-fail）；1 有 required 项失败；2 ssh/参数错误。
 *
 * 只读：脚本不修改远端任何状态，reset 请用 /usr/local/sbin/lab-reset.sh。
 */
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const DEFAULTS = {
  host: 'root@192.168.90.45',
  out: '',
  allowFail: false,
  timeoutMs: 60_000,
  sshKey: '',
};

const USAGE = `用法: node scripts/gs2026/verify/lab-baseline.mjs [选项]

  --host <user@ip>   实验机，默认 ${DEFAULTS.host}
  --out <file>       额外把 JSON 写到文件
  --allow-fail       有失败项也返回退出码 0（QA 汇总时用）
  --timeout <ms>     单次 ssh 超时，默认 ${DEFAULTS.timeoutMs}
  -h, --help         显示本帮助`;

function parseArgs(argv) {
  const opts = { ...DEFAULTS };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => {
      const v = argv[i + 1];
      if (v === undefined) throw new Error(`参数 ${a} 缺少取值`);
      i += 1;
      return v;
    };
    if (a === '--host') opts.host = next();
    else if (a === '--out') opts.out = next();
    else if (a === '--timeout') opts.timeoutMs = Number(next());
    else if (a === '--allow-fail') opts.allowFail = true;
    else if (a === '-h' || a === '--help') {
      console.log(USAGE);
      process.exit(0);
    } else throw new Error(`未知参数 ${a}`);
  }
  if (!Number.isFinite(opts.timeoutMs) || opts.timeoutMs <= 0) throw new Error('--timeout 必须是正整数');
  return opts;
}

/* ------------------------------------------------------------------ *
 * 远端采集脚本：一次 ssh 跑完，用 @@SEC:<id>@@ 切段。
 * 全部只读命令；不存在的文件/服务由 `|| true` 兜住，留给断言判。
 * ------------------------------------------------------------------ */
const D = '$';
const REMOTE_SCRIPT = String.raw`
set +e
__s() { printf '\n@@SEC:%s@@\n' "$1"; }

__s os
. /etc/os-release 2>/dev/null
echo "PRETTY=${D}{PRETTY_NAME}"
echo "VERSION_ID=${D}{VERSION_ID}"
echo "KERNEL=$(uname -r)"
echo "HOSTNAME=$(hostname)"

__s apt_sources
grep -hE '^(Types|URIs|Suites|Components):' /etc/apt/sources.list.d/debian.sources 2>/dev/null
grep -hE '^(deb|URIs)' /etc/apt/sources.list 2>/dev/null

__s accounts
getent passwd trainee
getent passwd lisi
getent group devops
getent group sysops

__s tree
stat -c '%n|%U:%G|%a' /srv/app /srv/app/docs /srv/app/logs /srv/app/shared /srv/app/docs/readme.txt /srv/app/shared/finance.txt 2>&1
echo '---PATHS---'
find /srv/app -mindepth 1 2>/dev/null | sort

__s acl
getfacl -cp /srv/app 2>&1
echo '---DOCS---'
getfacl -cp /srv/app/docs 2>&1
echo '---LOGS---'
getfacl -cp /srv/app/logs 2>&1
echo '---SHARED---'
getfacl -cp /srv/app/shared 2>&1
echo '---FINANCE---'
getfacl -cp /srv/app/shared/finance.txt 2>&1

__s immutable
for p in /srv/app /srv/app/docs /srv/app/docs/readme.txt /srv/app/logs /srv/app/shared /srv/app/shared/finance.txt; do
  lsattr -d "$p" 2>&1
done

__s faillock
echo '---trainee---'
faillock --user trainee 2>&1
echo '---lisi---'
faillock --user lisi 2>&1

__s pwquality
grep -vE '^[[:space:]]*(#|$)' /etc/security/pwquality.conf 2>/dev/null
echo '---PAM---'
grep -E 'pam_pwquality' /etc/pam.d/common-password 2>/dev/null

__s faillock_conf
grep -vE '^[[:space:]]*(#|$)' /etc/security/faillock.conf 2>/dev/null

__s pam_auth
grep -vE '^[[:space:]]*(#|$)' /etc/pam.d/common-auth 2>/dev/null
echo '---ACCOUNT---'
grep -vE '^[[:space:]]*(#|$)' /etc/pam.d/common-account 2>/dev/null

__s sudoers
stat -c '%n|%a|%U:%G' /etc/sudoers.d/gs2026-lab 2>&1
grep -vE '^[[:space:]]*(#|$)' /etc/sudoers.d/gs2026-lab 2>/dev/null
echo '---DIR---'
ls -1 /etc/sudoers.d 2>/dev/null
echo '---VISUDO---'
visudo -c 2>&1 | tail -3

__s reset_script
ls -l /usr/local/sbin/lab-reset.sh /usr/local/bin/lab-reset.sh 2>&1
head -2 /usr/local/sbin/lab-reset.sh 2>/dev/null

__s packages
for p in acl libpam-pwquality sudo vim pamtester nginx logrotate vsftpd samba mariadb-server bind9 bind9-utils postfix dovecot-core dovecot-imapd nftables; do
  v=$(dpkg-query -W -f='${D}{Version}' "$p" 2>/dev/null)
  st=$(dpkg-query -W -f='${D}{Status}' "$p" 2>/dev/null)
  printf '%s|%s|%s\n' "$p" "$v" "$st"
done

__s services
for u in ssh nginx apache2 vsftpd nftables mariadb named postfix dovecot smbd; do
  printf '%s|%s|%s\n' "$u" "$(systemctl is-active "$u" 2>&1)" "$(systemctl is-enabled "$u" 2>&1)"
done

__s versions
nginx -v 2>&1
mariadb --version 2>&1
named -v 2>&1
postconf mail_version 2>&1
dig -v 2>&1 | head -1
nft --version 2>&1

__s firewall
nft list ruleset 2>&1

__s leftovers
for p in /etc/sudoers.d/devops /usr/local/bin/check.sh /usr/local/bin/health.sh /usr/local/bin/disk.sh \
         /etc/systemd/system/check.service /etc/cron.d/lab-check /etc/cron.d/health \
         /etc/nginx/conf.d/lab.conf /etc/nginx/sites-enabled/lab.conf /root/app.sql /var/log/health.log \
         /etc/bind/db.example.lab /etc/bind/db.10.0.0; do
  if [ -e "$p" ] || [ -L "$p" ]; then echo "PRESENT $p"; else echo "absent  $p"; fi
done
echo '---NAMED_LOCAL---'
grep -vE '^[[:space:]]*(//|#|$)' /etc/bind/named.conf.local 2>/dev/null | head -20
`;

/** @returns {Record<string,string>} */
function splitSections(text) {
  const out = {};
  const re = /\n@@SEC:([a-z_]+)@@\n([\s\S]*?)(?=\n@@SEC:|$)/g;
  for (const m of text.matchAll(re)) out[m[1]] = m[2].trim();
  return out;
}

const lines = (s) => (s ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
const hasLine = (s, v) => lines(s).includes(v);
const some = (arr, fn) => arr.some(fn);

/** 版本比较：允许期望值是实际值的前缀（发行版会加 +deb13uN 之类）。 */
function versionMatches(actual, expected) {
  if (!actual || !expected) return false;
  return actual === expected || actual.startsWith(expected) || actual.includes(expected);
}

function parseKv(s, sep = '|') {
  const map = new Map();
  for (const l of lines(s)) {
    const i = l.indexOf(sep);
    if (i <= 0) continue;
    map.set(l.slice(0, i), l.slice(i + 1));
  }
  return map;
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(String(err.message));
    console.error(USAGE);
    process.exit(2);
  }

  const sshArgs = [
    '-o', 'BatchMode=yes',
    '-o', 'ConnectTimeout=10',
    '-o', 'StrictHostKeyChecking=accept-new',
    '-o', 'LogLevel=ERROR',
    opts.host,
    'bash -s',
  ];
  const run = spawnSync('ssh', sshArgs, {
    input: REMOTE_SCRIPT,
    encoding: 'utf8',
    timeout: opts.timeoutMs,
  });
  if (run.error || run.status !== 0) {
    console.error(`ssh 采集失败（exit=${run.status ?? 'n/a'}）：${run.error?.message || run.stderr?.trim() || ''}`);
    process.exit(2);
  }

  const sec = splitSections(run.stdout);
  const missing = ['os', 'accounts', 'tree', 'acl', 'services', 'packages'].filter((k) => !sec[k]);
  if (missing.length) {
    console.error(`远端输出缺少分段：${missing.join(', ')}（脚本被中断？）`);
    process.exit(2);
  }

  /** @type {{id:string,group:string,severity:'required'|'info',desc:string,expected:string,actual:string,ok:boolean}[]} */
  const checks = [];
  const check = (id, group, severity, desc, ok, expected, actual) => {
    checks.push({
      id, group, severity, desc,
      ok: Boolean(ok),
      expected: typeof expected === 'string' ? expected : JSON.stringify(expected),
      actual: typeof actual === 'string' ? actual : JSON.stringify(actual),
    });
  };

  /* ---------------- host ---------------- */
  const os = parseKv(sec.os, '=');
  const osPretty = os.get('PRETTY') ?? '';
  const versionId = os.get('VERSION_ID') ?? '';
  const kernel = os.get('KERNEL') ?? '';
  check('host.debian13', 'host', 'required', '操作系统是 Debian 13 (trixie)', /Debian GNU\/Linux 13/.test(osPretty) && versionId === '13', 'Debian GNU/Linux 13 / VERSION_ID=13', `${osPretty} / VERSION_ID=${versionId}`);
  check('host.kernel', 'host', 'info', '内核 6.12 系列', /^6\.12\./.test(kernel), '6.12.*', kernel);

  const sources = sec.apt_sources ?? '';
  const srcLines = lines(sources);
  check('apt.aliyun_main', 'host', 'required', 'apt 主源指向 aliyun debian（§2.2）', some(srcLines, (l) => /^URIs:.*mirrors\.aliyun\.com\/debian\/?$/.test(l)), 'URIs: https://mirrors.aliyun.com/debian', srcLines.filter((l) => l.startsWith('URIs')).join(' ; ') || '(空)');
  check('apt.aliyun_security', 'host', 'required', 'apt 安全源指向 aliyun debian-security', some(srcLines, (l) => /^URIs:.*mirrors\.aliyun\.com\/debian-security\/?$/.test(l)), 'URIs: https://mirrors.aliyun.com/debian-security', srcLines.filter((l) => l.startsWith('URIs')).join(' ; ') || '(空)');
  check('apt.no_ubuntu', 'host', 'required', '没有 archive.ubuntu.com 之类的坏源残留', !/ubuntu\.com/.test(sources), '不含 ubuntu.com', some(srcLines, (l) => /ubuntu\.com/.test(l)) ? '含 ubuntu.com' : '不含');

  /* ---------------- accounts ---------------- */
  const acctLines = lines(sec.accounts);
  const trainee = acctLines.find((l) => l.startsWith('trainee:')) ?? '';
  const lisi = acctLines.find((l) => l.startsWith('lisi:')) ?? '';
  const devops = acctLines.find((l) => l.startsWith('devops:')) ?? '';
  const sysops = acctLines.find((l) => l.startsWith('sysops:')) ?? '';
  const traineeFields = trainee.split(':');
  const lisiFields = lisi.split(':');
  check('acct.trainee', 'accounts', 'required', 'trainee uid=1000 gid=1002 且登录 shell 为 bash', traineeFields[2] === '1000' && traineeFields[3] === '1002' && traineeFields[6] === '/bin/bash', 'trainee:x:1000:1002:…:/bin/bash', trainee || '(不存在)');
  check('acct.trainee.gecos', 'accounts', 'info', 'trainee 备注含「GS2026 网管集训」', /GS2026/.test(traineeFields[4] ?? ''), 'GS2026 网管集训', traineeFields[4] ?? '');
  check('acct.lisi', 'accounts', 'required', 'lisi uid=1001 gid=1003 且登录 shell 为 bash', lisiFields[2] === '1001' && lisiFields[3] === '1003' && lisiFields[6] === '/bin/bash', 'lisi:x:1001:1003:…:/bin/bash', lisi || '(不存在)');
  const devopsMembers = (devops.split(':')[3] ?? '').split(',').filter(Boolean);
  const sysopsMembers = (sysops.split(':')[3] ?? '').split(',').filter(Boolean);
  check('grp.devops', 'accounts', 'required', '组 devops(1000) 含 trainee 与 lisi', devops !== '' && devopsMembers.includes('trainee') && devopsMembers.includes('lisi'), 'devops:x:1000:trainee,lisi,…', devops || '(不存在)');
  check('grp.sysops', 'accounts', 'required', '组 sysops(1001) 含 trainee 与 lisi', sysops !== '' && sysopsMembers.includes('trainee') && sysopsMembers.includes('lisi'), 'sysops:x:1001:trainee,lisi', sysops || '(不存在)');
  const extraMembers = [...new Set([...devopsMembers, ...sysopsMembers].filter((m) => !['trainee', 'lisi'].includes(m)))];
  check('grp.devops.extra', 'accounts', 'info', 'devops/sysops 里的额外成员（练习残留 alice/bob 可接受）', extraMembers.length === 0, '(无额外成员)', extraMembers.join(',') || '(无)');

  /* ---------------- /srv/app tree ---------------- */
  const treeLines = lines(sec.tree);
  const sepIdx = treeLines.indexOf('---PATHS---');
  const statLines = (sepIdx >= 0 ? treeLines.slice(0, sepIdx) : treeLines).filter((l) => l.includes('|'));
  const statMap = new Map(statLines.map((l) => { const [n, og, m] = l.split('|'); return [n, { og, mode: m }]; }));
  const stat = (p) => statMap.get(p) ?? { og: '(缺)', mode: '(缺)' };
  for (const p of ['/srv/app', '/srv/app/docs', '/srv/app/logs', '/srv/app/shared']) {
    const st = stat(p);
    check(`tree.${p.replace('/srv/app', 'app').replaceAll('/', '.')}`, 'tree', 'required', `${p} 为 root:devops 2775`, st.og === 'root:devops' && st.mode === '2775', 'root:devops 2775', `${st.og} ${st.mode}`);
  }
  check('tree.readme', 'tree', 'required', 'docs/readme.txt 为 root:devops 644', stat('/srv/app/docs/readme.txt').og === 'root:devops' && stat('/srv/app/docs/readme.txt').mode === '644', 'root:devops 644', `${stat('/srv/app/docs/readme.txt').og} ${stat('/srv/app/docs/readme.txt').mode}`);
  check('tree.finance', 'tree', 'required', 'shared/finance.txt 为 root:root 660', stat('/srv/app/shared/finance.txt').og === 'root:root' && stat('/srv/app/shared/finance.txt').mode === '660', 'root:root 660', `${stat('/srv/app/shared/finance.txt').og} ${stat('/srv/app/shared/finance.txt').mode}`);

  const aclBlocks = Object.fromEntries(
    ['acl', 'DOCS', 'LOGS', 'SHARED', 'FINANCE'].map((k) => {
      const key = k === 'acl' ? 'app' : k.toLowerCase();
      const parts = (sec.acl ?? '').split(/^---[A-Z]+---$/m);
      const i = k === 'acl' ? 0 : 1 + ['DOCS', 'LOGS', 'SHARED', 'FINANCE'].indexOf(k);
      return [key, (parts[i] ?? '').trim()];
    }),
  );
  for (const [key, label] of [['app', '/srv/app'], ['docs', 'docs'], ['logs', 'logs'], ['shared', 'shared']]) {
    check(`acl.default.${key}`, 'tree', 'required', `${label} 默认 ACL 含 default:group:devops:rwx`, /^default:group:devops:rwx$/m.test(aclBlocks[key] ?? ''), 'default:group:devops:rwx', (aclBlocks[key] ?? '').split('\n').filter((l) => l.startsWith('default:group')) .join(' ; ') || '(无)');
  }
  check('acl.finance.lisi', 'tree', 'required', 'finance.txt 访问 ACL 为 u:lisi:rw', /^user:lisi:rw-$/m.test(aclBlocks.finance ?? ''), 'user:lisi:rw-', (aclBlocks.finance ?? '').split('\n').filter((l) => l.startsWith('user:lisi')).join(' ; ') || '(无)');

  const paths = treeLines.slice(sepIdx + 1).filter(Boolean);
  const expectedPaths = ['/srv/app', '/srv/app/docs', '/srv/app/docs/readme.txt', '/srv/app/logs', '/srv/app/shared', '/srv/app/shared/finance.txt'];
  const extraPaths = paths.filter((p) => !expectedPaths.includes(p));
  check('tree.clean', 'tree', 'required', '/srv/app 只剩基线文件（docs/readme.txt、shared/finance.txt、logs/）', extraPaths.length === 0, `仅 ${expectedPaths.length} 个基线路径`, extraPaths.length ? `多出 ${extraPaths.join(', ')}` : '(干净)');

  /* ---------------- 安全基线 ---------------- */
  const immLines = lines(sec.immutable).filter((l) => l.includes(' /srv/app') || l.includes('/srv/app/docs') || l.includes('/srv/app/shared') || l.includes('/srv/app/logs'));
  const immutableHits = immLines.filter((l) => /^[^ ]*i/.test(l));
  check('sec.immutable.none', 'security', 'required', '/srv/app 下没有 immutable/append-only 标记', immutableHits.length === 0, '(无 i 标记)', immutableHits.join(' ; ') || '(无)');

  const failBlocks = (sec.faillock ?? '').split(/^---[a-z]+---$/m);
  const failsTrainee = lines(failBlocks[0] ?? '').filter((l) => /^\d{4}-\d\d-\d\d/.test(l) || /\d+$/.test(l)).filter((l) => !/^When\b/.test(l));
  const failsLisi = lines(failBlocks[1] ?? '').filter((l) => /^\d{4}-\d\d-\d\d/.test(l) || /\d+$/.test(l)).filter((l) => !/^When\b/.test(l));
  check('sec.faillock.trainee', 'security', 'required', 'trainee 没有登录失败记录（faillock 已清）', failsTrainee.length === 0, '(空表)', failsTrainee.join(' ; ') || '(空表)');
  check('sec.faillock.lisi', 'security', 'required', 'lisi 没有登录失败记录（faillock 已清）', failsLisi.length === 0, '(空表)', failsLisi.join(' ; ') || '(空表)');

  const pwq = lines(sec.pwquality).filter((l) => !l.startsWith('---'));
  const pwqMap = new Map();
  for (const l of pwq) {
    const m = /^([a-z_]+)\s*=\s*(.+)$/.exec(l);
    if (m) pwqMap.set(m[1], m[2].trim());
    else if (/^[a-z_]+$/.test(l)) pwqMap.set(l, '1'); // 裸开关：enforce_for_root（不写值即启用）
  }
  const pwqExpect = { minlen: '10', maxrepeat: '3', difok: '2', enforce_for_root: '1', dcredit: '-1', ucredit: '-1', lcredit: '-1', ocredit: '-1' };
  for (const [k, v] of Object.entries(pwqExpect)) {
    check(`pwq.${k}`, 'security', 'required', `pwquality ${k}=${v}（§2.2）`, pwqMap.get(k) === v, v, pwqMap.get(k) ?? '(未设置)');
  }
  check('pwq.pam', 'security', 'required', 'common-password 里有 pam_pwquality.so', /pam_pwquality\.so/.test(sec.pwquality ?? ''), 'pam_pwquality.so', lines(sec.pwquality ?? '').filter((l) => l.includes('pam_pwquality')).join(' ; ') || '(缺)');

  const fc = new Map();
  for (const l of lines(sec.faillock_conf)) {
    const m = /^([a-z_]+)\s*=\s*(.+)$/.exec(l);
    if (m) fc.set(m[1], m[2].trim());
    else if (/^[a-z_]+$/.test(l)) fc.set(l, '1');
  }
  for (const [k, v] of Object.entries({ deny: '5', unlock_time: '300', fail_interval: '900' })) {
    check(`faillock_conf.${k}`, 'security', 'required', `faillock.conf ${k}=${v}（§2.2）`, fc.get(k) === v, v, fc.get(k) ?? '(未设置)');
  }

  const authText = sec.pam_auth ?? '';
  for (const [id, desc, re] of [
    ['preauth', 'common-auth 顶部有 pam_faillock preauth', /^auth\s+required\s+pam_faillock\.so\s+preauth\s*$/m],
    ['authfail', 'common-auth 有 pam_faillock authfail 分支', /^auth\s+\[default=die\]\s+pam_faillock\.so\s+authfail\s*$/m],
    ['authsucc', 'common-auth 有 pam_faillock authsucc 分支', /^auth\s+sufficient\s+pam_faillock\.so\s+authsucc\s*$/m],
  ]) check(`pam.${id}`, 'security', 'required', desc, re.test(authText), re.source, lines(authText).filter((l) => l.includes('faillock')).join(' ; ') || '(缺)');
  check('pam.account', 'security', 'required', 'common-account 引 pam_faillock', /^account(\s+\[[^\]]*\])?\s+required\s+pam_faillock\.so\s*$/m.test(authText), 'account required pam_faillock.so', lines(authText).filter((l) => l.startsWith('account') && l.includes('faillock')).join(' ; ') || '(缺)');
  check('pam.rootok_untouched', 'security', 'info', 'common-auth 仍保留 pam_unix', /pam_unix\.so/.test(authText), 'pam_unix.so', lines(authText).filter((l) => l.includes('pam_unix')).join(' ; ') || '(缺)');

  const sudoTxt = sec.sudoers ?? '';
  const sudoStat = (lines(sec.sudoers).find((l) => l.startsWith('/etc/sudoers.d/gs2026-lab|')) ?? '').split('|');
  check('sudo.mode', 'security', 'required', '/etc/sudoers.d/gs2026-lab 权限 440', sudoStat[1] === '440', '440', sudoStat[1] ?? '(缺文件)');
  check('sudo.devops_rule', 'security', 'required', '%devops 免密 sudo 规则存在', /^%devops\s+ALL=\(root\)\s+NOPASSWD:/m.test(sudoTxt), '%devops ALL=(root) NOPASSWD: …', lines(sudoTxt).find((l) => l.startsWith('%devops')) ?? '(缺)');
  check('sudo.trainee_reset', 'security', 'required', 'trainee 可免密执行 lab-reset.sh', /^trainee\s+ALL=\(root\)\s+NOPASSWD:\s*\/usr\/bin\/lab-reset\.sh$/m.test(sudoTxt), 'trainee ALL=(root) NOPASSWD: /usr/bin/lab-reset.sh', lines(sudoTxt).find((l) => l.startsWith('trainee')) ?? '(缺)');
  check('sudo.visudo', 'security', 'required', 'sudoers 语法检查通过', /parsed OK/.test(sudoTxt), 'parsed OK', lines(sudoTxt).filter((l) => /parsed OK|parse error|syntax error/i.test(l)).join(' ; ') || '(无输出)');
  const sudoDir = lines(sudoTxt).slice(lines(sudoTxt).indexOf('---DIR---') + 1);
  const sudoDirEntries = sudoDir.slice(0, sudoDir.indexOf('---VISUDO---') >= 0 ? sudoDir.indexOf('---VISUDO---') : undefined);
  check('sudo.no_practice_file', 'security', 'required', '没有练习残留的 /etc/sudoers.d/devops', !sudoDirEntries.includes('devops'), '(无 devops)', sudoDirEntries.join(',') || '(空)');

  const resetTxt = sec.reset_script ?? '';
  const sbin = (lines(resetTxt).find((l) => /^-rwx/.test(l) && l.endsWith('/usr/local/sbin/lab-reset.sh')) ?? '');
  check('reset.sbin', 'security', 'required', '/usr/local/sbin/lab-reset.sh 存在且可执行（root:root 755）', /^-rwxr-xr-x\s+1 root root/.test(sbin), '-rwxr-xr-x 1 root root … /usr/local/sbin/lab-reset.sh', sbin || '(缺)');
  check('reset.symlink', 'security', 'required', '/usr/local/bin/lab-reset.sh 软链到 sbin（方便 sudo 免密路径匹配）', /lab-reset\.sh -> \/usr\/local\/sbin\/lab-reset\.sh/.test(resetTxt), 'lab-reset.sh -> /usr/local/sbin/lab-reset.sh', lines(resetTxt).find((l) => l.includes('/usr/local/bin/lab-reset.sh')) ?? '(缺)');

  /* ---------------- 包与版本 ---------------- */
  const pkgs = parseKv(sec.packages);
  const pkgStatus = new Map();
  for (const l of lines(sec.packages)) {
    const [name, version, status] = l.split('|');
    pkgStatus.set(name, { version: version ?? '', status: status ?? '' });
  }
  const pkgExpect = {
    acl: '2.3.2-2+b1', 'libpam-pwquality': '1.4.5-5', sudo: '1.9.16p2-3+deb13u5', vim: '2:9.1.1230-2+deb13u2', pamtester: '0.1.2-4',
    nginx: '1.26.3-3+deb13u11', logrotate: '3.22.0-1', vsftpd: '3.0.5-0.2', samba: '2:4.22.11+dfsg-0+deb13u1',
    'mariadb-server': '1:11.8.9+ds-0+deb13u1', bind9: '1:9.20.30-1~deb13u1', 'bind9-utils': '1:9.20.30-1~deb13u1',
    postfix: '3.10.13-0+deb13u1', 'dovecot-core': '1:2.4.1+dfsg1-6+deb13u7', 'dovecot-imapd': '1:2.4.1+dfsg1-6+deb13u7', nftables: '1.1.3-1',
  };
  for (const [name, want] of Object.entries(pkgExpect)) {
    const got = pkgStatus.get(name) ?? { version: '', status: '' };
    const ok = got.status.includes('installed') && versionMatches(got.version, want);
    check(`pkg.${name}`, 'packages', 'required', `${name} 已安装（≥ ${want}）`, ok, want, `${got.version || '(未装)'} ${got.status}`.trim());
  }
  check('pkg.dpkg_ok', 'packages', 'info', 'dpkg 包数据库可读（包数量可数）', pkgs.size >= 10, '≥10 个包', `解析到 ${pkgStatus.size} 个包`);

  /* ---------------- 服务（按章准备状态，与 09 文档一致） ---------------- */
  const svc = parseKv(sec.services);
  const state = (u) => (svc.get(u) ?? '').split('|')[0] ?? '(缺)';
  const enabled = (u) => (svc.get(u) ?? '').split('|')[1] ?? '(缺)';
  const activeExpect = {
    ssh: '第1章：SSH 服务在跑',
    mariadb: '第4章：mariadb 服务需 running（step7 直接调客户端）',
    named: '第5章：named 服务需 running',
    postfix: '第5章：postfix 服务需 running',
    dovecot: '第5章：dovecot 服务需 running',
  };
  for (const [u, desc] of Object.entries(activeExpect)) {
    check(`svc.${u}.active`, 'services', 'required', desc, state(u) === 'active', 'active', state(u));
  }
  for (const [u, desc] of Object.entries({ nginx: '第3/4章练习服务，考试前应停', apache2: '未用，应保持停用', vsftpd: '第4章练习服务，reset 后应停', nftables: '第6章练习服务，reset 后应停' })) {
    check(`svc.${u}.inactive`, 'services', 'required', `${u}：${desc}`, state(u) === 'inactive', 'inactive', state(u));
  }
  check('svc.smbd.info', 'services', 'info', 'smbd（第4章练习，第6章不依赖）', true, '任意', `${state('smbd')} / ${enabled('smbd')}`);
  check('svc.ssh.enabled', 'services', 'required', 'sshd 开机自启（中断后能回来）', ['enabled', 'enabled-runtime'].includes(enabled('ssh')), 'enabled', enabled('ssh'));

  /* ---------------- 文档版本一致性 ---------------- */
  const ver = sec.versions ?? '';
  for (const [id, desc, re, want] of [
    ['nginx', 'nginx 版本与 §2.2/§4.2 一致', /nginx\/1\.26\.3/, 'nginx/1.26.3'],
    ['mariadb', 'MariaDB 版本与文档一致', /11\.8\.9-MariaDB/, '11.8.9-MariaDB'],
    ['bind', 'BIND 版本与文档一致', /BIND 9\.20\.30/, 'BIND 9.20.30'],
    ['postfix', 'Postfix 版本与文档一致', /mail_version = 3\.10\.13/, 'mail_version = 3.10.13'],
  ]) check(`ver.${id}`, 'versions', 'required', desc, re.test(ver), want, lines(ver).find((l) => re.test(l)) ?? lines(ver).find((l) => l.toLowerCase().includes(id)) ?? '(未匹配)');
  check('ver.dig', 'versions', 'info', 'dig 可用（dnsutils 未装 ⇒ 由 bind9-dnsutils 提供）', /DiG|dig/i.test(ver), 'dig present', lines(ver).find((l) => /DiG|dig/i.test(l)) ?? '(无)');

  /* ---------------- 防火墙与残留 ---------------- */
  const ruleset = lines(sec.firewall ?? '').join('\n');
  check('fw.empty', 'security', 'required', 'reset 后 nftables 规则集为空（无 inet filter 表）', ruleset === '', '(空)', ruleset || '(空)');

  const leftoverLines = lines(sec.leftovers ?? '').filter((l) => l.startsWith('PRESENT') || l.startsWith('absent'));
  const present = leftoverLines.filter((l) => l.startsWith('PRESENT')).map((l) => l.split(/\s+/)[1]);
  check('leftover.none', 'leftovers', 'required', '各章实操残留（脚本/单元/站点/DNS 区/nftables 配置）已清', present.length === 0, '(全部 absent)', present.length ? present.join(', ') : '(全部 absent)');
  const namedLocal = lines(sec.leftovers ?? '').slice(lines(sec.leftovers ?? '').indexOf('---NAMED_LOCAL---') + 1).filter(Boolean);
  check('leftover.named_conf_local', 'leftovers', 'required', 'named.conf.local 已清空（无 zone 声明）', namedLocal.length === 0, '(空)', namedLocal.join(' ; ') || '(空)');

  /* ---------------- 汇总 ---------------- */
  const required = checks.filter((c) => c.severity === 'required');
  const failed = required.filter((c) => !c.ok);
  const info = checks.filter((c) => c.severity === 'info');
  const groups = {};
  for (const c of checks) {
    groups[c.group] ??= { total: 0, passed: 0, failed: 0 };
    groups[c.group].total += 1;
    if (c.ok) groups[c.group].passed += 1;
    else if (c.severity === 'required') groups[c.group].failed += 1;
  }

  const report = {
    tool: 'gs2026-lab-baseline',
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    host: opts.host,
    docReference: 'docs/gs2026/09-基础设施.md §2.2 基线表 / §4.2 六条视频',
    summary: {
      total: checks.length,
      passed: checks.filter((c) => c.ok).length,
      failed: failed.length,
      info: info.length,
      verdict: failed.length === 0 ? 'pass' : 'fail',
    },
    groups,
    checks,
    facts: {
      os: { pretty: osPretty, versionId, kernel, hostname: os.get('HOSTNAME') ?? '' },
      aptSources: srcLines,
      accounts: { trainee, lisi, devops, sysops },
      tree: statLines,
      paths,
      packages: Object.fromEntries(pkgStatus),
      services: Object.fromEntries([...svc].map(([k, v]) => { const [a, e] = v.split('|'); return [k, { active: a, enabled: e }]; })),
      versions: lines(ver),
    },
  };

  const json = `${JSON.stringify(report, null, 2)}\n`;
  process.stdout.write(json);
  if (opts.out) {
    writeFileSync(resolve(opts.out), json, 'utf8');
    console.error(`已写入 ${resolve(opts.out)}`);
  }

  const bar = '─'.repeat(56);
  console.error(bar);
  console.error(`实验室基线校验  ${opts.host}`);
  console.error(`  ${report.summary.total} 项：通过 ${report.summary.passed} / 失败 ${report.summary.failed} / 参考 ${report.summary.info}`);
  for (const [g, s] of Object.entries(groups)) console.error(`  ${g.padEnd(10)} ${String(s.passed).padStart(3)}/${s.total}${s.failed ? `  ✗${s.failed}` : ''}`);
  if (failed.length) {
    console.error(bar);
    for (const c of failed) console.error(`  ✗ ${c.id}  ${c.desc}\n      期望 ${c.expected} / 实际 ${c.actual}`);
  }
  console.error(bar);
  console.error(report.summary.verdict === 'pass' ? '结论：基线一致 ✅' : '结论：基线不一致 ❌');

  process.exit(failed.length === 0 || opts.allowFail ? 0 : 1);
}

main();
