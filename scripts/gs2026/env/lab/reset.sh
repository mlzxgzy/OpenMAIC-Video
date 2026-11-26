#!/bin/sh
# 把实验环境恢复到出厂状态：停掉学员服务、删残留账号与目录、恢复基线配置。
set -u
echo "[lab-reset] 清理学员账号与目录"
for u in $(awk -F: '$3>=1000 && $3<65534 {print $1}' /etc/passwd); do
  [ "$u" = trainee ] && continue
  userdel -r "$u" 2>/dev/null || true
done
rm -rf /srv/app /srv/shared /srv/samba /backup /etc/sudoers.d/devops /etc/systemd/system/check.service /etc/systemd/system/check.timer 2>/dev/null || true
chattr -i /srv/app/readme.txt 2>/dev/null || true
echo "[lab-reset] 恢复服务"
systemctl restart nginx 2>/dev/null || true
systemctl restart mariadb 2>/dev/null || true
rm -f /etc/nginx/conf.d/*.conf
nginx -t >/dev/null 2>&1 && systemctl reload nginx 2>/dev/null || true
echo "[lab-reset] 完成"
