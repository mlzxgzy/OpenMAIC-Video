#!/usr/bin/env bash
# 15048（root@192.168.90.45，Debian 13 trixie，2c4g）网管课程 Linux 实验环境基线
#
# 幂等：可以重复执行。做任何“会改变机器状态”的事之前先打快照：
#   ssh root@192.168.90.101 'qm snapshot 15048 pre-xxx --description "..."'
#
# 交付内容：
#   - apt 源换阿里云（Debian 13 trixie / trixie-updates / trixie-security）
#   - 安装 acl libpam-pwquality sudo vim
#   - 账号：trainee（课程主账号，属 devops / sysops）、lisi（ACL 演示用第二账号）
#   - 目录：/srv/app/{docs,logs,shared}，root:devops 2775 + 默认 ACL
#   - 密码策略：pwquality（minlen=10，四类字符各至少 1，重复字符≤3）
#   - 登录失败锁定：pam_faillock（5 次失败锁 5 分钟），通过自建 pam-auth-update profile 启用
#   - sudo：/etc/sudoers.d/gs2026-lab（%devops 免密 systemctl / journalctl）
#   - 基线还原脚本：/usr/local/sbin/lab-reset.sh
#
# 用法（在能 ssh 到 15048 的机器上）：
#   scp scripts/gs2026/linux/lab-setup-15048.sh scripts/gs2026/linux/lab-reset.sh root@192.168.90.45:/root/
#   ssh root@192.168.90.45 'bash /root/lab-setup-15048.sh'
set -euo pipefail

LAB_PASSWORD="${LAB_PASSWORD:-Lab#2026Pwd}"   # 课程演示用统一初始密码（reset.sh 会恢复）
MIRROR=https://mirrors.aliyun.com/debian
SEC_MIRROR=https://mirrors.aliyun.com/debian-security

log() { printf '\n== %s\n' "$*"; }

log "1) apt 源 → 阿里云"
if ! grep -q "mirrors.aliyun.com/debian" /etc/apt/sources.list.d/debian.sources 2>/dev/null; then
  cp -a /etc/apt/sources.list.d/debian.sources "/root/debian.sources.bak.$(date +%Y%m%d-%H%M%S)" 2>/dev/null || true
  cat > /etc/apt/sources.list.d/debian.sources <<EOF
Types: deb
URIs: ${MIRROR}
Suites: trixie trixie-updates
Components: main contrib non-free non-free-firmware
Signed-By: /usr/share/keyrings/debian-archive-keyring.gpg

Types: deb
URIs: ${SEC_MIRROR}
Suites: trixie-security
Components: main contrib non-free non-free-firmware
Signed-By: /usr/share/keyrings/debian-archive-keyring.gpg
EOF
fi
apt-get update -qq

log "2) 安装 acl libpam-pwquality sudo vim"
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq acl libpam-pwquality sudo vim >/dev/null
echo "ok: $(dpkg-query -W -f='${Package} ${Version}\n' acl libpam-pwquality sudo vim | tr '\n' ' ')"

log "3) 密码策略 /etc/security/pwquality.conf"
if ! grep -q "GS2026-LAB" /etc/security/pwquality.conf; then
  cat >> /etc/security/pwquality.conf <<'EOF'

# ---- GS2026-LAB ----
minlen = 10
dcredit = -1
ucredit = -1
lcredit = -1
ocredit = -1
maxrepeat = 3
difok = 2
enforce_for_root
EOF
fi

log "4) 登录失败锁定（pam_faillock）"
cat > /etc/security/faillock.conf <<'EOF'
# GS2026-LAB：连续失败 5 次锁 5 分钟（root 不受影响，方便救火）
deny = 5
unlock_time = 300
fail_interval = 900
audit
silent
EOF
# 不通过 pam-auth-update：Debian 13 自带 profile 里没有 faillock，自建 profile 的
# Auth-Final 会被插到 pam_unix 之前（实测把 auth 栈排坏），所以直接维护 common-auth。
if ! grep -q "pam_faillock.so preauth" /etc/pam.d/common-auth; then
  cp -a /etc/pam.d/common-auth "/root/common-auth.bak.$(date +%Y%m%d-%H%M%S)"
  cat > /etc/pam.d/common-auth <<'EOF'
#
# /etc/pam.d/common-auth —— GS2026 集训实验机（Debian 13）
# 手工维护：pam_faillock（5 次失败锁 5 分钟）+ pam_unix。
# 注意：以后若执行 pam-auth-update，会按 /usr/share/pam-configs 重新生成本文件，
#      记得复查 pam_faillock 是否仍在（重跑本脚本即可恢复）。
#
auth	required			pam_faillock.so preauth
auth	[success=1 default=ignore]	pam_unix.so nullok try_first_pass
auth	[default=die]			pam_faillock.so authfail
auth	sufficient			pam_faillock.so authsucc
auth	requisite			pam_deny.so
auth	required			pam_permit.so
EOF
fi
if ! grep -q "pam_faillock" /etc/pam.d/common-account; then
  cp -a /etc/pam.d/common-account "/root/common-account.bak.$(date +%Y%m%d-%H%M%S)"
  sed -i '0,/^account.*pam_unix\.so/s//account	required			pam_faillock.so
&/' /etc/pam.d/common-account
fi
grep -q "pam_faillock.so preauth" /etc/pam.d/common-auth && echo "ok: common-auth 已挂 pam_faillock（preauth/authfail/authsucc）"
grep -q "pam_faillock" /etc/pam.d/common-account && echo "ok: common-account 已挂 pam_faillock"

log "5) 账号与组"
getent group devops >/dev/null || groupadd devops
getent group sysops >/dev/null || groupadd sysops
for u in trainee lisi; do
  if ! id "$u" >/dev/null 2>&1; then
    useradd -m -s /bin/bash -G devops,sysops -c "GS2026 网管集训" "$u"
  fi
  echo "$u:${LAB_PASSWORD}" | chpasswd
  # 首次登录不强制改密码（课程演示需要固定密码）
  chage -d "$(date +%Y-%m-%d)" "$u"
done
echo "ok: $(id trainee), $(id lisi)"

log "6) /srv/app 目录与基线文件"
install -d -o root -g devops -m 2775 /srv/app /srv/app/docs /srv/app/logs /srv/app/shared
if [ ! -f /srv/app/docs/readme.txt ]; then
  cat > /srv/app/docs/readme.txt <<'EOF'
GS2026 网管集训 Linux 实验目录
- docs/    课程文档（root:devops 2775）
- logs/    日志与练习输出
- shared/  共享区（含 ACL 示例）
重置基线：sudo lab-reset.sh
EOF
fi
if [ ! -f /srv/app/shared/finance.txt ]; then
  printf '2026 年预算表（仅 root 与 lisi 可读写，演示 ACL）\n' > /srv/app/shared/finance.txt
fi
chown root:root /srv/app/shared/finance.txt
chmod 660 /srv/app/shared/finance.txt
setfacl -m u:lisi:rw /srv/app/shared/finance.txt
# 目录默认 ACL：devops 组新文件自动带 rwx
setfacl -d -m g:devops:rwx /srv/app /srv/app/docs /srv/app/logs /srv/app/shared
chmod 2775 /srv/app /srv/app/docs /srv/app/shared
echo "ok: $(getfacl -cp /srv/app/shared/finance.txt | tr '\n' ' ')"

log "7) sudo 授权 /etc/sudoers.d/gs2026-lab"
cat > /etc/sudoers.d/gs2026-lab <<'EOF'
# GS2026 网管集训：devops 组免密执行常用排障命令
%devops ALL=(root) NOPASSWD: /usr/bin/systemctl status *, /usr/bin/systemctl restart *, /usr/bin/systemctl start *, /usr/bin/systemctl stop *, /usr/bin/journalctl, /usr/bin/journalctl *
# trainee 可以用 sudo -l 观察授权（课程“sudo 配置”章节演示）
trainee ALL=(root) NOPASSWD: /usr/bin/lab-reset.sh
EOF
chmod 440 /etc/sudoers.d/gs2026-lab
visudo -cf /etc/sudoers.d/gs2026-lab

log "8) 安装 lab-reset.sh"
install -o root -g root -m 755 "$(dirname "$0")/lab-reset.sh" /usr/local/sbin/lab-reset.sh
ln -sf /usr/local/sbin/lab-reset.sh /usr/local/bin/lab-reset.sh

log "9) 自检"
echo "--- setfacl";  getfacl -cp /srv/app/shared/finance.txt
echo "--- chattr";   touch /srv/app/logs/.chattr-probe && chattr +i /srv/app/logs/.chattr-probe && lsattr /srv/app/logs/.chattr-probe && chattr -i /srv/app/logs/.chattr-probe && rm -f /srv/app/logs/.chattr-probe && echo ok
echo "--- sudo";     sudo -l -U trainee | tail -4
echo "--- faillock"; grep -n pam_faillock /etc/pam.d/common-auth /etc/pam.d/common-account
echo "--- 完成"
