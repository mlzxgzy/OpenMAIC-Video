#!/usr/bin/env bash
# /usr/local/sbin/lab-reset.sh —— 把 15048 的 Linux 实验环境恢复到课程基线
#
# 什么时候用：每章录像 / 实训任务开始前，或学员练完需要重来一遍。
# 幂等、可重复执行；只动 /srv/app 与课程账号的“练习痕迹”，不删系统包。
#
#   sudo lab-reset.sh            # 恢复到基线
#   sudo lab-reset.sh --dry-run  # 只看会做什么
#
# 基线内容与 scripts/gs2026/linux/lab-setup-15048.sh 一致。
set -uo pipefail

LAB_PASSWORD="${LAB_PASSWORD:-Lab#2026Pwd}"
DRY=0
[[ "${1:-}" == "--dry-run" ]] && DRY=1
LOG=/var/log/gs2026-lab-reset.log

log() { printf '%s %s\n' "$(date '+%F %T')" "$*" | tee -a "$LOG"; }
run() { if (( DRY )); then echo "[dry-run] $*"; else "$@"; fi; }
die() { log "ERROR: $*"; exit 1; }

[[ $EUID -eq 0 ]] || die "请用 root/sudo 运行"

log "== 开始恢复基线 (dry-run=$DRY)"

log "-- 1. 解锁账号、清空登录失败记录"
for u in trainee lisi; do
  if id "$u" >/dev/null 2>&1; then
    run faillock --user "$u" --reset
    run passwd -u "$u" >/dev/null 2>&1 || true      # 本来没锁时 passwd -u 会报错，忽略
    run chage -d "$(date +%Y-%m-%d)" "$u"           # 不强制下次改密
    if [[ -n "$LAB_PASSWORD" ]]; then
      if (( DRY )); then echo "[dry-run] 重置 $u 密码"; else echo "$u:${LAB_PASSWORD}" | chpasswd; fi
    fi
    log "   $u 已恢复（faillock 清零、密码重置、解锁）"
  else
    log "   跳过不存在的账号 $u"
  fi
done

log "-- 1.5 删除第2章练习账号（alice / bob / carol，保留基线账号 trainee、lisi）"
for u in alice bob carol; do
  if id "$u" >/dev/null 2>&1; then
    run userdel -r "$u" >/dev/null 2>&1 || run userdel "$u" >/dev/null 2>&1 || true
    log "   已删除练习账号 $u"
  fi
done

log "-- 2. 摘掉 /srv/app 下所有 immutable / append-only 标记"
if [[ -d /srv/app ]]; then
  while IFS= read -r f; do
    run chattr -i -a "$f" 2>/dev/null || true
  done < <(find /srv/app -xdev \( -type f -o -type d \) -print 2>/dev/null)
fi

log "-- 3. 清空练习产物（保留基线文件）"
run mkdir -p /srv/app/docs /srv/app/logs /srv/app/shared
for d in /srv/app/docs /srv/app/logs /srv/app/shared; do
  run find "$d" -mindepth 1 -maxdepth 1 ! -name readme.txt ! -name finance.txt -exec rm -rf {} + 2>/dev/null || true
done
# /srv/app 顶层只留 docs/logs/shared 三个目录（练习产物 report.txt、app.conf、acl-by-* 等）
run find /srv/app -mindepth 1 -maxdepth 1 ! -name docs ! -name logs ! -name shared -exec rm -rf {} + 2>/dev/null || true

log "-- 3.5 清掉各章实操残留（脚本 / systemd 单元 / 站点 / DNS 区 / 防火墙规则）"
run rm -f /etc/sudoers.d/devops
run rm -f /usr/local/bin/check.sh /usr/local/bin/health.sh /usr/local/bin/disk.sh
run rm -f /etc/systemd/system/check.service
run rm -f /etc/cron.d/lab-check /etc/cron.d/health
run rm -f /etc/nginx/conf.d/lab.conf /etc/nginx/sites-enabled/lab.conf
run rm -f /root/app.sql /var/log/health.log
run rm -f /etc/bind/db.example.lab /etc/bind/db.10.0.0 /etc/bind/db.10.0.0.in-addr.arpa
if (( ! DRY )); then
  if [[ -f /etc/bind/named.conf.local ]]; then
    : > /etc/bind/named.conf.local
    chown root:bind /etc/bind/named.conf.local
  fi
  systemctl daemon-reload 2>/dev/null || true
  systemctl reset-failed check.service named 2>/dev/null || true
  nft delete table inet filter 2>/dev/null || true
  systemctl disable --now nftables 2>/dev/null || true
  systemctl restart named 2>/dev/null || true
fi

log "-- 4. 重建基线文件"
run install -d -o root -g devops -m 2775 /srv/app /srv/app/docs /srv/app/logs /srv/app/shared
if [[ ! -f /srv/app/docs/readme.txt ]]; then
  if (( DRY )); then echo "[dry-run] 写 docs/readme.txt"; else
    cat > /srv/app/docs/readme.txt <<'EOF'
GS2026 网管集训 Linux 实验目录
- docs/    课程文档（root:devops 2775）
- logs/    日志与练习输出
- shared/  共享区（含 ACL 示例）
重置基线：sudo lab-reset.sh
EOF
  fi
fi
if [[ ! -f /srv/app/shared/finance.txt ]]; then
  if (( DRY )); then echo "[dry-run] 写 shared/finance.txt"; else
    printf '2026 年预算表（仅 root 与 lisi 可读写，演示 ACL）\n' > /srv/app/shared/finance.txt
  fi
fi

log "-- 5. 重置属主 / 权限 / ACL"
run chown root:devops /srv/app /srv/app/docs /srv/app/logs /srv/app/shared
run chmod 2775 /srv/app /srv/app/docs /srv/app/shared
run chmod 2775 /srv/app/logs
run chown root:root /srv/app/shared/finance.txt
run chmod 660 /srv/app/shared/finance.txt
# 先清 ACL 再按基线重设，避免历史 ACL 残留
for p in /srv/app /srv/app/docs /srv/app/shared /srv/app/shared/finance.txt; do
  run setfacl -b "$p" 2>/dev/null || true
done
run setfacl -m u:lisi:rw /srv/app/shared/finance.txt
run setfacl -d -m g:devops:rwx /srv/app /srv/app/docs /srv/app/logs /srv/app/shared

log "-- 6. 清掉上课时启动的临时服务/进程（可选，仅常见项）"
for unit in nginx apache2 vsftpd; do
  if systemctl is-active --quiet "$unit" 2>/dev/null; then
    run systemctl stop "$unit"
    log "   已停止 $unit"
  fi
done

log "-- 7. 结果"
if (( DRY )); then
  log "dry-run 结束（未改动）"
else
  log "完成。当前状态："
  { getfacl -cp /srv/app/shared/finance.txt; lsattr -d /srv/app 2>/dev/null; faillock --user trainee 2>/dev/null | tail -3; } | tee -a "$LOG"
fi
